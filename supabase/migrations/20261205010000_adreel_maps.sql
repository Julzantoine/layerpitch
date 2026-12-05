-- Cartes de niveau dans les AdReels (5/12) : « un lien, toutes les versions ».
--   * Publier une carte fige une copie datée (la carte et ses sous-cartes liées, sans les notes internes).
--   * Un bloc d'AdReel { type: 'map', mapId, versions: 'latest' | 'all' } la montre ; le mode est appliqué ICI, pas dans la page.
--   * Les sons des publications montrées deviennent écoutables (morceaux et Sfx protégés du compositeur de l'AdReel, fichiers du Projet).
-- Publier = administrateur du Projet (même règle que les vitrines). Réservé à l'admin LayerPitch jusqu'au feu vert 'adreel_map'.

create table public.project_map_publications (
  id uuid primary key default gen_random_uuid(),
  map_id uuid not null references public.project_maps(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  label text not null default '',
  hidden boolean not null default false,
  -- { root: <id de carte>, maps: [{ id, title, data }], files: { <id d'objet>: <id de fichier> } }
  data jsonb not null,
  source_hash text not null,
  seq bigint generated always as identity,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index project_map_publications_map_idx on public.project_map_publications (map_id, seq desc);
alter table public.project_map_publications enable row level security;
revoke all on public.project_map_publications from anon, authenticated;

insert into public.feature_flags (key, description) values
  ('adreel_map', 'Carte de niveau dans un AdReel : publication datée et bloc « Carte interactive » (5/12).');

-- Copie publiable d'un morceau de document : sans les notes ; un objet « morceau » du Projet devient le morceau lui-même.
create or replace function public.map_public_copy(p_project_id uuid, j jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_track text;
begin
  if jsonb_typeof(j) = 'array' then
    return (select coalesce(jsonb_agg(public.map_public_copy(p_project_id, e.value) order by e.ordinality), '[]'::jsonb)
            from jsonb_array_elements(j) with ordinality e);
  end if;
  if jsonb_typeof(j) <> 'object' then return j; end if;
  if j->>'kind' = 'asset' then
    select a.track_id into v_track from public.project_assets a where a.id::text = j->>'id' and a.project_id = p_project_id and a.kind = 'track';
    if v_track is not null then j := j || jsonb_build_object('kind', 'track', 'id', v_track); end if;
  end if;
  return (select coalesce(jsonb_object_agg(k.key, public.map_public_copy(p_project_id, k.value)), '{}'::jsonb)
          from jsonb_each(j) k where k.key <> 'note');
end;
$$;
revoke execute on function public.map_public_copy(uuid, jsonb) from public, anon, authenticated;

-- La copie d'une carte et de toutes les cartes du même Projet qu'elle mène à voir.
create or replace function public.build_map_publication(p_map_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare r public.project_maps; v_queue uuid[]; v_seen uuid[]; v_id uuid; v_link text; v_maps jsonb := '[]'::jsonb; v_files jsonb;
begin
  select * into r from public.project_maps where id = p_map_id;
  if not found then raise exception 'Carte introuvable'; end if;
  v_queue := array[r.id]; v_seen := array[r.id];
  while cardinality(v_queue) > 0 loop
    v_id := v_queue[1]; v_queue := v_queue[2:];
    select v_maps || jsonb_build_object('id', m.id, 'title', m.title, 'data', public.map_public_copy(m.project_id, m.data)) into v_maps
      from public.project_maps m where m.id = v_id;
    for v_link in select x #>> '{}' from public.project_maps m, jsonb_path_query(m.data, '$.**.link') x where m.id = v_id loop
      for v_id in select m.id from public.project_maps m where m.project_id = r.project_id and m.id::text = v_link loop
        if not v_id = any (v_seen) then v_seen := v_seen || v_id; v_queue := v_queue || v_id; end if;
      end loop;
    end loop;
  end loop;
  select coalesce(jsonb_object_agg(a.id, a.file_id), '{}'::jsonb) into v_files
    from public.project_assets a
   where a.project_id = r.project_id and a.file_id is not null
     and a.id::text in (select x #>> '{}' from jsonb_path_query(v_maps, '$.** ? (@.kind == "asset").id') x);
  return jsonb_build_object('root', r.id, 'maps', v_maps, 'files', v_files);
end;
$$;
revoke execute on function public.build_map_publication(uuid) from public, anon, authenticated;

-- ---- Le Projet : publier, lister, nommer ou masquer ----
create or replace function public.publish_project_map(p_map_id uuid, p_label text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r public.project_maps; v_data jsonb; v_hash text; v_id uuid;
begin
  select * into r from public.project_maps where id = p_map_id;
  if not found then raise exception 'Carte introuvable'; end if;
  perform public.assert_project_map_access(r.project_id);
  perform public.assert_project_role(r.project_id, true);
  if not public.feature_released('adreel_map', auth.uid()) then raise exception 'La carte dans les AdReels n''est pas encore ouverte' using hint = 'locked'; end if;
  v_data := public.build_map_publication(p_map_id);
  v_hash := md5(v_data::text);
  if exists (select 1 from (select source_hash, hidden from public.project_map_publications where map_id = p_map_id order by seq desc limit 1) l
             where l.source_hash = v_hash and not l.hidden) then
    raise exception 'Rien n''a changé depuis la dernière publication' using hint = 'unchanged';
  end if;
  if (select count(*) from public.project_map_publications where map_id = p_map_id) >= 100 then raise exception 'Cent publications au plus par carte'; end if;
  insert into public.project_map_publications (map_id, project_id, label, data, source_hash, created_by)
    values (p_map_id, r.project_id, left(trim(coalesce(p_label, '')), 80), v_data, v_hash, auth.uid()) returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;
revoke execute on function public.publish_project_map(uuid, text) from public, anon;
grant execute on function public.publish_project_map(uuid, text) to authenticated;

create or replace function public.list_map_publications(p_map_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare r public.project_maps; v_last text;
begin
  select * into r from public.project_maps where id = p_map_id;
  if not found then raise exception 'Carte introuvable'; end if;
  perform public.assert_project_map_access(r.project_id);
  select source_hash into v_last from public.project_map_publications where map_id = p_map_id order by seq desc limit 1;
  return jsonb_build_object(
    'canPublish', public.project_role(r.project_id, auth.uid()) = 'admin' and public.feature_released('adreel_map', auth.uid()),
    'dirty', v_last is not null and v_last <> md5(public.build_map_publication(p_map_id)::text),
    'publications', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'hidden', p.hidden, 'createdAt', p.created_at) order by p.seq desc), '[]'::jsonb)
                     from public.project_map_publications p where p.map_id = p_map_id));
end;
$$;
revoke execute on function public.list_map_publications(uuid) from public, anon;
grant execute on function public.list_map_publications(uuid) to authenticated;

create or replace function public.set_map_publication(p_publication_id uuid, p_label text, p_hidden boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_project uuid;
begin
  select project_id into v_project from public.project_map_publications where id = p_publication_id;
  if not found then raise exception 'Publication introuvable'; end if;
  perform public.assert_project_map_access(v_project);
  perform public.assert_project_role(v_project, true);
  update public.project_map_publications set label = left(trim(coalesce(p_label, '')), 80), hidden = coalesce(p_hidden, false) where id = p_publication_id;
end;
$$;
revoke execute on function public.set_map_publication(uuid, text, boolean) from public, anon;
grant execute on function public.set_map_publication(uuid, text, boolean) to authenticated;

-- Le Backstage : les cartes publiées que je peux montrer (membre du Projet).
create or replace function public.list_my_published_maps()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('mapId', m.id, 'title', m.title, 'projectId', pr.id, 'projectTitle', pr.title,
           'publications', c.n, 'latestAt', c.latest) order by pr.title, m.title), '[]'::jsonb)
  from public.project_maps m
  join public.projects pr on pr.id = m.project_id
  join (select map_id, count(*) filter (where not hidden) as n, max(created_at) filter (where not hidden) as latest
          from public.project_map_publications group by map_id) c on c.map_id = m.id and c.n > 0
  where public.project_role(m.project_id, auth.uid()) is not null;
$$;
revoke execute on function public.list_my_published_maps() from public, anon;
grant execute on function public.list_my_published_maps() to authenticated;

-- ---- Ce qu'un AdReel montre ----
-- Les blocs « carte » valides : le compte de l'AdReel doit toujours être membre du Projet de la carte.
create or replace function public.ad_reel_map_blocks()
returns table (owner_id uuid, ad_reel_id text, block_id text, access_mode text, map_id uuid, all_versions boolean)
language sql
stable
security definer
set search_path = public
as $$
  select r.owner_id, r.id, b->>'id', r.access_mode, m.id, coalesce(b->>'versions', 'latest') = 'all'
  from public.ad_reels r
  cross join lateral jsonb_array_elements(case when jsonb_typeof(r.blocks) = 'array' then r.blocks else '[]'::jsonb end) b
  join public.project_maps m on m.id::text = b->>'mapId'
  join public.composer_profiles c on c.id = r.owner_id
  where b->>'type' = 'map' and public.project_role(m.project_id, c.profile_id) is not null;
$$;
revoke execute on function public.ad_reel_map_blocks() from public, anon, authenticated;

-- Une publication est montrée par ce bloc si elle n'est pas masquée et que le bloc montre tout, ou qu'elle est la dernière.
create or replace function public.map_publication_is_shown(p_publication_id uuid, p_owner_id uuid default null, p_ad_reel_id text default null, p_public_only boolean default false)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.project_map_publications p
    join public.ad_reel_map_blocks() b on b.map_id = p.map_id
    where p.id = p_publication_id and not p.hidden
      and (p_owner_id is null or b.owner_id = p_owner_id)
      and (p_ad_reel_id is null or b.ad_reel_id = p_ad_reel_id)
      and (not p_public_only or b.access_mode = 'public')
      and (b.all_versions or p.seq = (select max(q.seq) from public.project_map_publications q where q.map_id = p.map_id and not q.hidden)));
$$;
revoke execute on function public.map_publication_is_shown(uuid, uuid, text, boolean) from public, anon, authenticated;

-- Droit d'écoute donné par une carte : AdReels publics (p_ad_reel_id null) ou l'AdReel précis dont le secret est vérifié à côté.
create or replace function public.map_grants_listen(p_owner_id uuid, p_kind text, p_id text, p_ad_reel_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_owner_id is not null and exists (
    select 1 from public.project_map_publications p
    where jsonb_path_exists(p.data->'maps', '$.** ? (@.kind == $k && @.id == $i)', jsonb_build_object('k', p_kind, 'i', p_id))
      and public.map_publication_is_shown(p.id, p_owner_id, p_ad_reel_id, p_ad_reel_id is null));
$$;
revoke execute on function public.map_grants_listen(uuid, text, text, text) from public, anon, authenticated;

-- La page publique. Réponse : { ok, versions: [{ id, label, createdAt }], publication: { id, root, maps, files } }
-- ou { ok: false, error: 'none' | 'wrong' | 'throttled' }. En mode « dernière version », une seule entrée, sans nom ni historique.
create or replace function public.get_public_map(p_owner_id uuid, p_ad_reel_id text, p_block_id text, p_publication_id uuid default null, p_secret text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare b record; v_check text; v_versions jsonb; v_pub public.project_map_publications; v_latest bigint;
begin
  select * into b from public.ad_reel_map_blocks() x where x.owner_id = p_owner_id and x.ad_reel_id = p_ad_reel_id and x.block_id = p_block_id limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'none'); end if;
  if b.access_mode <> 'public' then
    v_check := public.check_ad_reel_secret(p_owner_id, p_ad_reel_id, coalesce(p_secret, ''));
    if v_check <> 'ok' then return jsonb_build_object('ok', false, 'error', v_check); end if;
  end if;
  select max(seq) into v_latest from public.project_map_publications where map_id = b.map_id and not hidden;
  if v_latest is null then return jsonb_build_object('ok', false, 'error', 'none'); end if;
  select * into v_pub from public.project_map_publications p
   where p.map_id = b.map_id and not p.hidden
     and case when b.all_versions and p_publication_id is not null then p.id = p_publication_id else p.seq = v_latest end;
  if not found then return jsonb_build_object('ok', false, 'error', 'none'); end if;
  if b.all_versions then
    select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'createdAt', p.created_at) order by p.seq desc) into v_versions
      from public.project_map_publications p where p.map_id = b.map_id and not p.hidden;
  else
    v_versions := jsonb_build_array(jsonb_build_object('id', v_pub.id, 'label', '', 'createdAt', v_pub.created_at));
  end if;
  return jsonb_build_object('ok', true, 'versions', v_versions, 'publication', jsonb_build_object('id', v_pub.id) || v_pub.data);
end;
$$;
grant execute on function public.get_public_map(uuid, text, text, uuid, text) to anon, authenticated;

-- ---- Droits d'écoute : fonctions recopiées de leur dernière version, une clause « carte » en plus ----
create or replace function public.can_hear_track(p_track_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_uid uuid := auth.uid(); v_protected boolean; v_owner uuid;
begin
  select t.protected, t.owner_id into v_protected, v_owner from public.tracks t where t.id = p_track_id;
  if not found then return false; end if;
  if not v_protected then return true; end if;
  if exists (select 1 from public.ad_reel_tracks art join public.ad_reels ar on ar.owner_id = art.owner_id and ar.id = art.ad_reel_id
             where art.track_id = p_track_id and ar.access_mode = 'public') then return true; end if;
  -- Pack (en vente ou non) : la page du pack l'écoute publiquement.
  if exists (select 1 from public.pack_tracks pt where pt.track_id = p_track_id) then return true; end if;
  if exists (select 1 from public.album_tracks at join public.albums a on a.id = at.album_id
             where at.track_id = p_track_id and at.removed_at is null and a.buyable
               and (a.listen_mode = 'all' or (a.listen_mode = 'selected' and at.free_listen))) then return true; end if;
  -- Carte publiée montrée par un AdReel public du compositeur du morceau (5/12).
  if public.map_grants_listen(v_owner, 'track', p_track_id, null) then return true; end if;
  if v_uid is null then return false; end if;
  if v_owner is not null and v_owner = public.current_composer_id() then return true; end if;
  if exists (select 1 from public.album_tracks at join public.albums a on a.id = at.album_id
             where at.track_id = p_track_id and (a.seller_id = v_uid or public.is_album_contributor(a.id))) then return true; end if;
  if exists (select 1 from public.album_purchases ap where ap.buyer_id = v_uid and public.album_track_visible_to_me(ap.album_id, p_track_id)) then return true; end if;
  if exists (select 1 from public.pack_tracks pt join public.pack_purchases pp on pp.pack_id = pt.pack_id
             where pt.track_id = p_track_id
               and (pp.studio_id = v_uid
                    or pp.studio_id in (select sa.profile_id from public.studio_accounts(public.current_studio_id()) sa))) then return true; end if;
  return false;
end;
$$;
create or replace function public.can_hear_track(p_track_id text, p_ad_reel_id text, p_secret text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_owner uuid;
begin
  if public.can_hear_track(p_track_id) then return true; end if;
  if p_ad_reel_id is null or p_secret is null then return false; end if;
  select owner_id into v_owner from public.tracks where id = p_track_id;
  if v_owner is null then return false; end if;
  if not exists (select 1 from public.ad_reel_tracks where owner_id = v_owner and ad_reel_id = p_ad_reel_id and track_id = p_track_id)
     and not public.map_grants_listen(v_owner, 'track', p_track_id, p_ad_reel_id) then return false; end if;
  return public.check_ad_reel_secret(v_owner, p_ad_reel_id, p_secret) = 'ok';
end;
$$;
create or replace function public.can_hear_sfx(p_sfx_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_uid uuid := auth.uid(); v_protected boolean; v_owner uuid;
begin
  select s.protected, s.owner_id into v_protected, v_owner from public.sfx_library s where s.id = p_sfx_id;
  if not found then return false; end if;
  if not v_protected then return true; end if;
  if exists (select 1 from public.ad_reels r, jsonb_array_elements(r.blocks) b
             where r.access_mode = 'public' and b->>'type' = 'sfx' and jsonb_typeof(b->'sfxIds') = 'array' and (b->'sfxIds') ? p_sfx_id) then return true; end if;
  if exists (select 1 from public.pack_sfx ps join public.packs p on p.id = ps.pack_id where ps.sfx_id = p_sfx_id and p.buyable) then return true; end if;
  if public.map_grants_listen(v_owner, 'sfx', p_sfx_id, null) then return true; end if;
  if v_uid is null then
    return exists (select 1 from public.track_sfx ts where ts.sfx_id = p_sfx_id and public.can_hear_track(ts.track_id));
  end if;
  if v_owner is not null and v_owner = public.current_composer_id() then return true; end if;
  if exists (select 1 from public.pack_sfx ps join public.pack_purchases pp on pp.pack_id = ps.pack_id
             where ps.sfx_id = p_sfx_id
               and (pp.studio_id = v_uid or pp.studio_id in (select sa.profile_id from public.studio_accounts(public.current_studio_id()) sa))) then return true; end if;
  return exists (select 1 from public.track_sfx ts where ts.sfx_id = p_sfx_id and public.can_hear_track(ts.track_id));
end;
$$;
create or replace function public.can_hear_sfx(p_sfx_id text, p_ad_reel_id text, p_secret text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_owner uuid;
begin
  if public.can_hear_sfx(p_sfx_id) then return true; end if;
  if p_ad_reel_id is null or p_secret is null then return false; end if;
  select owner_id into v_owner from public.sfx_library where id = p_sfx_id;
  if v_owner is null then return false; end if;
  if not public.map_grants_listen(v_owner, 'sfx', p_sfx_id, p_ad_reel_id) and not exists (select 1 from public.ad_reels r, jsonb_array_elements(r.blocks) b
                 where r.owner_id = v_owner and r.id = p_ad_reel_id and b->>'type' = 'sfx'
                   and jsonb_typeof(b->'sfxIds') = 'array' and (b->'sfxIds') ? p_sfx_id) then return false; end if;
  return public.check_ad_reel_secret(v_owner, p_ad_reel_id, p_secret) = 'ok';
end;
$$;

-- Fichiers du Projet : recopiée de 20261119030000, une clause en plus.
create or replace function public.project_file_is_public(p_file_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select f.path from public.project_files f
  where f.id = p_file_id and f.status = 'ready' and (
    exists (select 1 from public.project_assets x join public.projects pr on pr.id = x.project_id
            where (x.file_id = f.id or x.cover_file_id = f.id) and pr.public_demo)
    or exists (
      select 1 from public.project_assets x join public.project_vitrines v on v.project_id = x.project_id
      where x.file_id = f.id and v.published and (x.id = any(public.vitrine_asset_ids(v.blocks, v.logo_asset_id)) or x.id = v.bg_asset_id))
    -- Fichier cité par une publication de carte qu'un AdReel montre (5/12).
    or exists (
      select 1 from public.project_assets x join public.project_map_publications p on p.project_id = x.project_id
      where x.file_id = f.id and p.data->'files' ? x.id::text and public.map_publication_is_shown(p.id)))
  limit 1;
$$;
