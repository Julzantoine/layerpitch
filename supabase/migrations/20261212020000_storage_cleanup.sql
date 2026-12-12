-- Nettoyage du stockage (12/12) : fichiers remplacés effaçables par leur propriétaire, et fichiers de vidéos / de Projets
-- effacés sur R2 même si le navigateur ne l'a pas fait. Suite de 20261209100000_storage_cap.
--   1. file d'effacement : un déclencheur note le chemin de toute vidéo / tout fichier de Projet supprimé en base
--      (suppression directe, en cascade, ou compte supprimé), pour qu'une fonction serveur l'efface ensuite sur R2 ;
--   2. media_unreferenced_files : les fichiers du compte (audio, images, polices) qu'AUCUNE ligne de la base ne mentionne
--      plus (anciens fichiers remplacés) — la seule source de vérité pour le bouton « Nettoyer les fichiers inutilisés ».
-- Rien ici n'est appelable depuis un navigateur : tout passe par l'Edge Function clean-unused-files (service_role).

-- ============================================================================
-- 1. File d'effacement R2
-- ============================================================================
create table if not exists public.r2_deletion_queue (
  path text not null,
  bucket text not null check (bucket in ('media', 'projects')),
  queued_at timestamptz not null default now(),
  primary key (bucket, path)
);
alter table public.r2_deletion_queue enable row level security;
revoke all on public.r2_deletion_queue from public, anon, authenticated;

create or replace function public.queue_r2_deletion()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'composer_videos' then
    if old.file is not null and old.file <> '' then
      insert into public.r2_deletion_queue (path, bucket) values ('video/' || old.id || '/' || old.file, 'media') on conflict do nothing;
    end if;
  elsif tg_table_name = 'project_files' then
    if old.path is not null and old.path <> '' then
      insert into public.r2_deletion_queue (path, bucket) values (old.path, 'projects') on conflict do nothing;
    end if;
  end if;
  return old;
end;
$$;
revoke execute on function public.queue_r2_deletion() from public, anon, authenticated;

drop trigger if exists composer_videos_queue_r2_deletion on public.composer_videos;
create trigger composer_videos_queue_r2_deletion after delete on public.composer_videos
  for each row execute function public.queue_r2_deletion();
drop trigger if exists project_files_queue_r2_deletion on public.project_files;
create trigger project_files_queue_r2_deletion after delete on public.project_files
  for each row execute function public.queue_r2_deletion();

-- Chemins à effacer maintenant : ceux que plus aucune ligne ne référence (un fichier peut être partagé : copie de démo,
-- remplacement d'une vidéo par un fichier de même nom). Les autres sont retirés de la file sans rien effacer.
create or replace function public.r2_queue_take(p_limit int default 50)
returns table (path text, bucket text)
language plpgsql security definer set search_path = public as $$
begin
  delete from public.r2_deletion_queue q
   where (q.bucket = 'projects' and exists (select 1 from public.project_files f where f.path = q.path))
      or (q.bucket = 'media' and q.path like 'video/%' and exists (select 1 from public.composer_videos v where v.id = split_part(q.path, '/', 2) and v.file = substr(q.path, length('video/' || split_part(q.path, '/', 2) || '/') + 1)));
  return query select q.path, q.bucket from public.r2_deletion_queue q order by q.queued_at limit greatest(1, least(p_limit, 200));
end;
$$;

create or replace function public.r2_queue_done(p_paths text[])
returns void language sql security definer set search_path = public as $$
  delete from public.r2_deletion_queue where path = any(p_paths);
$$;

-- encodeURIComponent côté base : les noms peuvent être écrits encodés dans une adresse (même précaution que create-media-signed-url).
create or replace function public.url_encode_component(t text)
returns text language sql immutable set search_path = public as $$
  select coalesce(string_agg(case when b ~ '^[A-Za-z0-9_.!~*''()-]$' then b
                                  else upper(regexp_replace(encode(convert_to(b, 'UTF8'), 'hex'), '(..)', '%\1', 'g')) end, ''), '')
  from regexp_split_to_table(t, '') b;
$$;

-- ============================================================================
-- 2. Fichiers du compte que plus rien ne mentionne
-- ============================================================================
-- Un fichier du registre (audio/, images/, fonts/) est « utilisé » si son nom apparaît dans le texte d'au moins une ligne
-- de n'importe quelle table publique (morceaux, Sfx, pages AdReel, albums, packs, historique des versions audio…), hors le
-- registre lui-même et la file d'effacement qui ne font que recopier les chemins. Scanner TOUTES les tables plutôt qu'une
-- liste écrite à la main : une table ajoutée demain qui mentionne un fichier le protège sans qu'on y pense. Au moindre
-- doute (nom trouvé ailleurs, même sans rapport), le fichier est gardé. Seuls les fichiers réservés depuis plus d'un jour
-- sont proposés : jamais un envoi en cours. Limite : 1000 fichiers par appel.
create or replace function public.media_unreferenced_files(p_kind text, p_owner uuid)
returns table (path text, size_bytes bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_keys text[];
  v_tab text;
  v_found text[];
begin
  -- Les comptes admin sont exclus : leurs fichiers servent aussi à la landing, aux démos et aux images de partage cités en
  -- dur dans le code du site, que la base ne mentionne pas. Un admin n'a pas de plafond, donc rien à récupérer.
  if p_kind = 'composer' and exists (select 1 from public.admins a where a.profile_id = p_owner) then return; end if;
  select coalesce(array_agg(distinct k), array[]::text[]) into v_keys
  from (select unnest(array[regexp_replace(m.path, '^.*/', ''), public.url_encode_component(regexp_replace(m.path, '^.*/', ''))]) as k from (
    select m.path from public.media_files m
    where m.reserved_at < now() - interval '1 day' and m.path ~ '^(audio|images|fonts)/'
      and ((p_kind = 'composer' and m.owner_composer_id in (select id from public.composer_profiles where profile_id = p_owner))
        or (p_kind = 'studio' and m.owner_studio_id = p_owner))
    limit 1000
  ) m) keys;
  for v_tab in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname not in ('media_files', 'r2_deletion_queue')
  loop
    exit when coalesce(array_length(v_keys, 1), 0) = 0;
    execute format('select coalesce(array_agg(distinct k), array[]::text[]) from (select x::text as t from public.%I x) r, unnest($1) k where strpos(r.t, k) > 0', v_tab)
      into v_found using v_keys;
    v_keys := array(select k from unnest(v_keys) k where k <> all(v_found));
  end loop;
  return query
    select m.path, m.size_bytes::bigint from public.media_files m
    where m.reserved_at < now() - interval '1 day' and m.path ~ '^(audio|images|fonts)/'
      and regexp_replace(m.path, '^.*/', '') = any(v_keys)
      and public.url_encode_component(regexp_replace(m.path, '^.*/', '')) = any(v_keys)
      -- Règle « gardé pour les fans » (27/09) : morceau retiré, album acheté, versions d'album : jamais effacé, même remplacé.
      and not (m.path like 'audio/%' and public.media_path_kept_for_fans(array[m.path,
            regexp_replace(m.path, '[^/]*$', '') || public.url_encode_component(regexp_replace(m.path, '^.*/', ''))]))
      and ((p_kind = 'composer' and m.owner_composer_id in (select id from public.composer_profiles where profile_id = p_owner))
        or (p_kind = 'studio' and m.owner_studio_id = p_owner))
    order by m.size_bytes desc;
end;
$$;

revoke execute on function public.url_encode_component(text) from public, anon, authenticated;
revoke execute on function public.r2_queue_take(int), public.r2_queue_done(text[]), public.media_unreferenced_files(text, uuid)
  from public, anon, authenticated;
grant execute on function public.r2_queue_take(int), public.r2_queue_done(text[]), public.media_unreferenced_files(text, uuid), public.url_encode_component(text) to service_role;
