-- LayerPitch — plafond de stockage TOTAL par compte (audit « coûts et abus » du 9/12, point C1 ; cinq décisions de
-- Jules-Antoine le 9/12).
--
-- Avant : seules la vidéo et les fichiers de Projets avaient un total par compte. Audio, images et polices n'avaient
-- qu'une limite par fichier : un compte gratuit pouvait remplir le stockage sans fin.
--
-- Décisions : un seul total par compte, tout compris. Compositeur 1 / 20 / 100 Go (étudiant 10), studio SoloDev 1,
-- Indie 20, AA 100, AAA sans limite (contrat) ; 5 Go pour tout le monde tant que dure la bêta ; admins sans limite.
-- Plafond atteint = les NOUVEAUX envois sont refusés ; rien n'est supprimé ni bloqué.
--
-- CHANGER UNE VALEUR (aucune migration) :
--   update public.plan_entitlements set amount = 2 where feature = 'storage_total_gb' and plan = 'free' and variant = '';
--   update public.beta_program set storage_cap_gb = 10;                      -- plafond pendant la bêta (NULL = aucun)
--   Un seul compte : insert into public.account_entitlement_overrides (profile_id, feature, allowed, amount)
--                    values ('<profil>', 'storage_total_gb', true, 50);
-- ACTIVER LE REFUS (tant que c'est faux, tout est compté mais rien n'est refusé, et seul l'admin voit la jauge) :
--   update public.feature_flags set released = true, released_at = now() where key = 'storage_cap';
--
-- NON APPLIQUÉE : à passer avec l'accord de Jules-Antoine, AVANT le déploiement des fonctions create-media-signed-url
-- et copy-track-files.

-- ============================================================================
-- 1. Réglages
-- ============================================================================

insert into public.feature_flags (key, description) values
  ('storage_cap', 'Plafond de stockage total par compte : jauge, page « Place utilisée » et refus des nouveaux envois (9/12). À ouvrir une fois testé et vu.');

-- Pas de flag_key sur ces deux fonctions : entitlement() mettrait le plafond à 0 tant que le feu vert est fermé.
insert into public.features (key, kind, value_type, description) values
  ('storage_total_gb',        'composer', 'quota', 'Stockage total du compte, tout compris (Go)'),
  ('studio_storage_total_gb', 'studio',   'quota', 'Stockage total du studio, tout compris (Go)');

insert into public.plan_entitlements (plan, feature, variant, allowed, amount) values
  ('free',    'storage_total_gb',        '',        true, 1),
  ('starter', 'storage_total_gb',        '',        true, 20),
  ('starter', 'storage_total_gb',        'student', true, 10),
  ('pro',     'storage_total_gb',        '',        true, 100),
  ('solodev', 'studio_storage_total_gb', '',        true, 1),
  ('indie',   'studio_storage_total_gb', '',        true, 20),
  ('aa',      'studio_storage_total_gb', '',        true, 100),
  ('aaa',     'studio_storage_total_gb', '',        true, null);

alter table public.beta_program add column storage_cap_gb numeric default 5 check (storage_cap_gb is null or storage_cap_gb >= 0);
comment on column public.beta_program.storage_cap_gb is 'Plafond de stockage total par compte tant que full_access est vrai, en Go (NULL = aucun). Admins : jamais de plafond.';

-- ============================================================================
-- 2. Registre des fichiers audio, images et polices
-- ============================================================================
-- Vidéos (composer_videos) et fichiers de Projets (project_files) ont déjà leur taille en base : ils n'entrent PAS ici
-- (la contrainte sur path empêche de les compter deux fois). Rempli par les Edge Functions (rôle service) et par la
-- reprise de l'existant (scripts/backfill-media-files.js).

create table public.media_files (
  path text primary key check (path ~ '^(audio|images|fonts)/'),
  owner_composer_id uuid references public.composer_profiles(id) on delete cascade,
  owner_studio_id uuid references public.studio_profiles(id) on delete cascade,
  size_bytes bigint not null check (size_bytes >= 0),
  reserved_at timestamptz not null default now(),     -- dernière autorisation d'envoi (l'URL signée vit 5 minutes)
  delete_requested_at timestamptz,                    -- effacé pendant que l'URL d'envoi vivait encore : à revérifier
  verified_at timestamptz,                            -- fichier vu sur R2 (NULL = envoi pas encore confirmé)
  check ((owner_composer_id is null) <> (owner_studio_id is null))
);
create index media_files_composer_idx on public.media_files (owner_composer_id) where owner_composer_id is not null;
create index media_files_studio_idx on public.media_files (owner_studio_id) where owner_studio_id is not null;
alter table public.media_files enable row level security;
-- Aucune politique : tout passe par les fonctions ci-dessous.
revoke all on public.media_files from anon, authenticated;
grant select, insert, update, delete on public.media_files to service_role;

-- Fichiers effacés par la suppression d'un compte : ils sortent du registre en même temps qu'ils entrent dans la file
-- d'effacement (la suppression de compte est « douce », les cascades ne se déclenchent pas).
create or replace function public.media_files_forget_deleted_account()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.media_files m
   where left(m.path, length(new.prefix)) = new.prefix and not (m.path = any(new.keep_keys));
  return new;
end;
$$;
create trigger media_files_forget_deleted_account after insert on public.account_deletion_files
  for each row execute function public.media_files_forget_deleted_account();

-- ============================================================================
-- 3. Total utilisé, plafond, refus
-- ============================================================================
-- p_owner : même convention que owner_storage_used (compositeur = id du PROFIL ; studio = id du studio).

create or replace function public.storage_total_used(p_kind text, p_owner uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select (public.owner_storage_used(p_kind, p_owner)
    + coalesce((select sum(m.size_bytes) from public.media_files m join public.composer_profiles cp on cp.id = m.owner_composer_id
                where p_kind = 'composer' and cp.profile_id = p_owner), 0)
    + coalesce((select sum(m.size_bytes) from public.media_files m where p_kind = 'studio' and m.owner_studio_id = p_owner), 0))::bigint;
$$;

-- Plafond en octets ; NULL = aucun. p_profile : le compte (pour un studio, son propriétaire).
create or replace function public.storage_limit_bytes(p_profile uuid, p_kind text, p_with_preview boolean default false)
returns bigint language plpgsql stable security definer set search_path = public as $$
declare
  v_source text;
  v_feature text := case p_kind when 'studio' then 'studio_storage_total_gb' else 'storage_total_gb' end;
  v_gb numeric;
  r record;
begin
  select pp.source into v_source from public.profile_plan(p_profile, p_kind, p_with_preview) pp;
  if v_source is null or v_source = 'admin' then return null; end if;
  -- Exception saisie pour ce compte : elle passe avant tout, bêta comprise.
  if v_source <> 'preview' then
    select o.allowed, o.amount into r from public.account_entitlement_overrides o where o.profile_id = p_profile and o.feature = v_feature;
    if found then
      if not r.allowed then return 0; end if;
      return (r.amount * 1073741824)::bigint;
    end if;
  end if;
  if v_source = 'beta' then
    select b.storage_cap_gb into v_gb from public.beta_program b where b.id;
    return (v_gb * 1073741824)::bigint;
  end if;
  select e.allowed, e.amount into r from public.entitlement(p_profile, v_feature, p_with_preview) e;
  if not found then return null; end if;
  if not r.allowed then return 0; end if;
  return (r.amount * 1073741824)::bigint;
end;
$$;

create or replace function public.storage_size_label(p_bytes bigint)
returns text language sql immutable as $$
  select case when p_bytes >= 1073741824 then replace(trim(to_char(p_bytes / 1073741824.0, 'FM999990.0')), '.', ',') || ' Go'
              else ceil(p_bytes / 1048576.0)::bigint || ' Mo' end;
$$;

-- NULL = l'ajout de p_extra octets est autorisé ; sinon le message. Le marqueur [storage_full|utilisé|plafond] en fin
-- de message est lu par les pages pour afficher le texte dans la langue du visiteur (api/auth.js).
create or replace function public.storage_refusal(p_kind text, p_owner uuid, p_profile uuid, p_extra bigint)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_limit bigint;
  v_used bigint;
begin
  if p_extra is null or p_extra <= 0 then return null; end if;
  if not coalesce((select f.released from public.feature_flags f where f.key = 'storage_cap'), false) then return null; end if;
  v_limit := public.storage_limit_bytes(p_profile, p_kind, false);
  if v_limit is null then return null; end if;
  v_used := public.storage_total_used(p_kind, p_owner);
  if v_used + p_extra <= v_limit then return null; end if;
  return format('Plus assez de place : %s utilisés sur %s. Ouvre « Mon compte → Place utilisée » pour libérer de la place. [storage_full|%s|%s]',
    public.storage_size_label(v_used), public.storage_size_label(v_limit), v_used, v_limit);
end;
$$;

-- ============================================================================
-- 4. Réservation et libération (audio, images, polices) — rôle service seulement
-- ============================================================================

-- p_files : [{"path": "...", "size": 123}, ...]. NULL = autorisé ET inscrit au registre ; sinon le message, rien d'inscrit.
create or replace function public.reserve_media_files(p_composer_id uuid, p_studio_id uuid, p_files jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_kind text;
  v_owner uuid;
  v_profile uuid;
  v_extra bigint;
  v_refusal text;
begin
  if (p_composer_id is null) = (p_studio_id is null) then return 'Non autorisé.'; end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' then return 'Liste de fichiers invalide.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_files) f(path text, size bigint)
             where f.path is null or f.path !~ '^(audio|images|fonts)/' or f.size is null or f.size < 0) then
    return 'Fichier invalide.';
  end if;
  if p_composer_id is not null then
    v_kind := 'composer';
    select profile_id into v_profile from public.composer_profiles where id = p_composer_id;
    v_owner := v_profile;
  else
    v_kind := 'studio'; v_owner := p_studio_id;
    select profile_id into v_profile from public.studio_profiles where id = p_studio_id;
  end if;
  if v_profile is null then return 'Non autorisé.'; end if;
  -- Même verrou que la vidéo et les Projets : deux envois simultanés ne passent pas chacun sous le plafond.
  perform pg_advisory_xact_lock(hashtext('storage-quota:' || v_kind || ':' || v_owner::text));

  -- Ne compte que ce qui s'AJOUTE : renvoyer un fichier au même nom, même taille ou plus petit, passe toujours.
  select coalesce(sum(f.size - coalesce(m.size_bytes, 0)), 0) into v_extra
    from jsonb_to_recordset(p_files) f(path text, size bigint)
    left join public.media_files m on m.path = f.path
      and m.owner_composer_id is not distinct from p_composer_id and m.owner_studio_id is not distinct from p_studio_id;
  v_refusal := public.storage_refusal(v_kind, v_owner, v_profile, v_extra);
  if v_refusal is not null then return v_refusal; end if;

  -- Même nom, même compte : on garde la PLUS GRANDE taille. Sinon redemander l'envoi « d'un octet » sans jamais s'en
  -- servir ferait oublier le gros fichier déjà en place. La vraie taille est relue sur R2 ensuite (settle_media_file).
  insert into public.media_files as m (path, owner_composer_id, owner_studio_id, size_bytes)
  select f.path, p_composer_id, p_studio_id, f.size from jsonb_to_recordset(p_files) f(path text, size bigint)
  on conflict (path) do update set
    size_bytes = case when m.owner_composer_id is not distinct from excluded.owner_composer_id
                       and m.owner_studio_id is not distinct from excluded.owner_studio_id
                      then greatest(m.size_bytes, excluded.size_bytes) else excluded.size_bytes end,
    owner_composer_id = excluded.owner_composer_id, owner_studio_id = excluded.owner_studio_id,
    reserved_at = now(), delete_requested_at = null, verified_at = null;
  return null;
end;
$$;

-- Après un effacement FAIT PAR LE SERVEUR. Tant que l'URL d'envoi peut encore servir (5 min + marge), la ligne reste
-- comptée : sinon « réserver, effacer, puis envoyer » déposerait un fichier que personne ne compte.
create or replace function public.release_media_file(p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.media_files where path = p_path and reserved_at < now() - interval '6 minutes';
  update public.media_files set delete_requested_at = now() where path = p_path;
end;
$$;

-- Lignes à vérifier sur R2 : effacées « trop tôt » (URL d'envoi expirée depuis), ou réservées il y a plus d'une heure et
-- jamais vues (envoi raté : sans cela il resterait compté pour toujours).
create or replace function public.media_files_to_recheck(p_composer_id uuid, p_studio_id uuid)
returns setof text language sql stable security definer set search_path = public as $$
  select path from public.media_files
  where owner_composer_id is not distinct from p_composer_id and owner_studio_id is not distinct from p_studio_id
    and ((delete_requested_at is not null and reserved_at < now() - interval '6 minutes')
      or (verified_at is null and reserved_at < now() - interval '1 hour'))
  order by reserved_at
  limit 20;
$$;

-- p_size : taille réelle lue sur R2 ; NULL = le fichier n'y est pas. Sans effet sur une réservation encore fraîche.
create or replace function public.settle_media_file(p_path text, p_size bigint)
returns void language sql security definer set search_path = public as $$
  delete from public.media_files where path = p_path and p_size is null and reserved_at < now() - interval '6 minutes';
  update public.media_files set size_bytes = p_size, verified_at = now(), delete_requested_at = null
   where path = p_path and p_size is not null and reserved_at < now() - interval '6 minutes';
$$;

-- ============================================================================
-- 5. Vidéos et fichiers de Projets : le même total, vérifié à l'écriture de la ligne
-- ============================================================================
-- Déclencheurs plutôt que réécriture des trois fonctions de réservation (reserve_video_upload, …_studio,
-- reserve_project_file) : leurs quotas actuels restent inchangés, le total s'ajoute par-dessus.

create or replace function public.composer_videos_storage_cap()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_kind text; v_owner uuid; v_profile uuid; v_old bigint; v_msg text;
begin
  -- Une taille déjà comptée ne redescend pas (même contournement que pour le registre : réserver « un octet » par-dessus).
  if tg_op = 'UPDATE' and new.size_bytes < old.size_bytes then new.size_bytes := old.size_bytes; end if;
  -- Aussi pour un « insert … on conflict » sur une vidéo existante : on ne compte que la différence.
  if tg_op = 'UPDATE' then v_old := old.size_bytes;
  else select size_bytes into v_old from public.composer_videos where id = new.id;
  end if;
  if coalesce(new.size_bytes, 0) <= coalesce(v_old, 0) then return new; end if;
  if new.owner_studio_id is not null then
    v_kind := 'studio'; v_owner := new.owner_studio_id;
    select profile_id into v_profile from public.studio_profiles where id = new.owner_studio_id;
  else
    v_kind := 'composer';
    select profile_id into v_profile from public.composer_profiles where id = new.owner_id;
    v_owner := v_profile;
  end if;
  if v_profile is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('storage-quota:' || v_kind || ':' || v_owner::text));
  v_msg := public.storage_refusal(v_kind, v_owner, v_profile, new.size_bytes - coalesce(v_old, 0));
  if v_msg is not null then raise exception '%', v_msg; end if;
  return new;
end;
$$;
create trigger composer_videos_storage_cap before insert or update of size_bytes on public.composer_videos
  for each row execute function public.composer_videos_storage_cap();

create or replace function public.project_files_storage_cap()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  p record; v_owner uuid; v_profile uuid; v_old bigint; v_msg text;
begin
  if tg_op = 'UPDATE' then v_old := old.size_bytes;
  else select size_bytes into v_old from public.project_files where id = new.id;
  end if;
  if coalesce(new.size_bytes, 0) <= coalesce(v_old, 0) then return new; end if;
  select owner_kind, owner_profile_id, owner_studio_id into p from public.projects where id = new.project_id;
  if p.owner_kind = 'studio' then
    v_owner := p.owner_studio_id;
    select profile_id into v_profile from public.studio_profiles where id = p.owner_studio_id;
  else
    v_owner := p.owner_profile_id; v_profile := p.owner_profile_id;
  end if;
  if v_profile is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('storage-quota:' || p.owner_kind || ':' || v_owner::text));
  v_msg := public.storage_refusal(p.owner_kind, v_owner, v_profile, new.size_bytes - coalesce(v_old, 0));
  if v_msg is not null then raise exception '%', v_msg using hint = 'quota'; end if;
  return new;
end;
$$;
create trigger project_files_storage_cap before insert or update of size_bytes on public.project_files
  for each row execute function public.project_files_storage_cap();

-- ============================================================================
-- 6. Ce que voit la personne : jauge et « Place utilisée »
-- ============================================================================

-- Contenus d'un compte, du plus lourd au plus léger. onPublicPage / sold servent à l'avertissement avant suppression.
create or replace function public.storage_items(p_kind text, p_owner uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with comp as (select id from public.composer_profiles where p_kind = 'composer' and profile_id = p_owner),
  files as (
    select m.path, m.size_bytes, split_part(m.path, '/', 1) as top, split_part(m.path, '/', 2) as folder
    from public.media_files m
    where (p_kind = 'composer' and m.owner_composer_id in (select id from comp)) or (p_kind = 'studio' and m.owner_studio_id = p_owner)
  ),
  audio as (select folder, sum(size_bytes)::bigint as bytes from files where top = 'audio' group by folder),
  items as (
    select 'track' as type, t.id::text as id, t.title as title, a.bytes,
           (exists (select 1 from public.ad_reel_tracks x where x.track_id = t.id)
             or exists (select 1 from public.pack_tracks x where x.track_id = t.id)
             or exists (select 1 from public.album_tracks x where x.track_id = t.id)) as on_public,
           (exists (select 1 from public.pack_tracks x join public.pack_purchases pp on pp.pack_id = x.pack_id where x.track_id = t.id)
             or exists (select 1 from public.album_tracks x join public.album_purchases ap on ap.album_id = x.album_id where x.track_id = t.id)) as sold
    from audio a join public.tracks t on t.id = a.folder
    union all
    select 'sfx', s.id::text, s.title, a.bytes,
           (exists (select 1 from public.pack_sfx x where x.sfx_id = s.id)
             or exists (select 1 from public.ad_reels r where r.owner_id = s.owner_id and strpos(r.blocks::text, '"' || s.id || '"') > 0)),
           exists (select 1 from public.pack_sfx x join public.pack_purchases pp on pp.pack_id = x.pack_id where x.sfx_id = s.id)
    from audio a join public.sfx_library s on 'sfx-' || s.id = a.folder
    union all
    select 'video', v.id::text, coalesce(nullif(v.title, ''), v.original_name, v.file), v.size_bytes::bigint,
           exists (select 1 from public.ad_reels r where r.owner_id = v.owner_id and strpos(r.blocks::text, v.id) > 0),
           false
    from public.composer_videos v
    where ((p_kind = 'composer' and v.owner_id in (select id from comp)) or (p_kind = 'studio' and v.owner_studio_id = p_owner))
      and coalesce(v.size_bytes, 0) > 0
    union all
    select 'project', p.id::text, p.title, sum(f.size_bytes)::bigint, false, false
    from public.project_files f join public.projects p on p.id = f.project_id
    where (p_kind = 'composer' and p.owner_kind = 'composer' and p.owner_profile_id = p_owner)
       or (p_kind = 'studio' and p.owner_kind = 'studio' and p.owner_studio_id = p_owner)
    group by p.id, p.title
    union all
    -- Sons envoyés mais rattachés à aucun morceau ni Sfx enregistré (publication interrompue, élément retiré).
    select 'other_audio', null, null, sum(a.bytes)::bigint, false, false from audio a
    where not exists (select 1 from public.tracks t where t.id = a.folder)
      and not exists (select 1 from public.sfx_library s where 'sfx-' || s.id = a.folder)
    having count(*) > 0
    union all
    select top, null, null, sum(size_bytes)::bigint, false, false from files where top in ('images', 'fonts') group by top
  )
  select coalesce(jsonb_agg(jsonb_build_object('type', type, 'id', id, 'title', title, 'bytes', bytes,
           'onPublicPage', on_public, 'sold', sold) order by bytes desc), '[]'::jsonb)
  from (select * from items where bytes > 0 order by bytes desc limit 100) x;
$$;

-- { visible, active, accounts: [ { kind, usedBytes, limitBytes (null = sans limite), items? } ] }
-- visible : le feu vert est ouvert, ou le compte est admin (qui voit tout avant l'ouverture).
create or replace function public.my_storage_usage(p_with_items boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_accounts jsonb := '[]'::jsonb;
  v_studio uuid;
  v_studio_owner uuid;
begin
  if v_uid is null or not public.feature_released('storage_cap', v_uid) then
    return jsonb_build_object('visible', false, 'accounts', '[]'::jsonb);
  end if;
  if exists (select 1 from public.composer_profiles where profile_id = v_uid) then
    v_accounts := v_accounts || jsonb_build_array(jsonb_build_object('kind', 'composer',
      'usedBytes', public.storage_total_used('composer', v_uid),
      'limitBytes', public.storage_limit_bytes(v_uid, 'composer', true),
      'items', case when p_with_items then public.storage_items('composer', v_uid) end));
  end if;
  v_studio := public.account_studio_id(v_uid);
  if v_studio is not null then
    select profile_id into v_studio_owner from public.studio_profiles where id = v_studio;
    -- Un studio vide d'un compte compositeur n'ajoute pas une seconde jauge à zéro.
    if v_accounts = '[]'::jsonb or public.storage_total_used('studio', v_studio) > 0 then
      v_accounts := v_accounts || jsonb_build_array(jsonb_build_object('kind', 'studio',
        'usedBytes', public.storage_total_used('studio', v_studio),
        'limitBytes', public.storage_limit_bytes(v_studio_owner, 'studio', v_studio_owner = v_uid),
        'items', case when p_with_items then public.storage_items('studio', v_studio) end));
    end if;
  end if;
  return jsonb_build_object('visible', true,
    'active', coalesce((select released from public.feature_flags where key = 'storage_cap'), false),
    'accounts', v_accounts);
end;
$$;

-- ============================================================================
-- 7. Droits : rien n'est appelable par un client, sauf my_storage_usage()
-- ============================================================================

revoke execute on function public.media_files_forget_deleted_account(), public.storage_total_used(text, uuid),
  public.storage_limit_bytes(uuid, text, boolean), public.storage_size_label(bigint), public.storage_refusal(text, uuid, uuid, bigint),
  public.reserve_media_files(uuid, uuid, jsonb), public.release_media_file(text), public.media_files_to_recheck(uuid, uuid),
  public.settle_media_file(text, bigint), public.composer_videos_storage_cap(), public.project_files_storage_cap(),
  public.storage_items(text, uuid) from public, anon, authenticated;
grant execute on function public.storage_total_used(text, uuid), public.storage_limit_bytes(uuid, text, boolean),
  public.reserve_media_files(uuid, uuid, jsonb), public.release_media_file(text), public.media_files_to_recheck(uuid, uuid),
  public.settle_media_file(text, bigint) to service_role;
revoke execute on function public.my_storage_usage(boolean) from public, anon;
grant execute on function public.my_storage_usage(boolean) to authenticated;
