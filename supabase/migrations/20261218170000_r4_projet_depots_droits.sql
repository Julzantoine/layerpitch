-- LayerPitch — Lot R4 : Projet, dépôts et droits (relecture indépendante du 18/12/2026, point 7 et mineurs).
--
-- 1. Doublon de fichier : chaque envoi note l'empreinte (SHA-256) de son contenu ; le client ne reconnaît plus un fichier « déjà là » sur son
--    seul nom + taille (project_files.content_hash, project_file_hashes).
-- 2. Plafond : les envois interrompus (onglet fermé) ne restent plus comptés : reserve_project_file libère (50 au plus à la fois) les
--    réservations « uploading » vieilles de plus de 3 h du propriétaire et rend leurs chemins pour effacer le fichier resté sur R2.
-- 3. Droits : supprimer un objet = son auteur ou l'administrateur du Projet (comme pour son fichier) ; un ancien membre ne modifie ni ne
--    supprime plus ses messages ; project_assets_usage et set_assets_usage ne sont plus appelables par « anon » ; canal temps réel privé
--    par Projet (topic « projet-prive:<id> », autorisé aux seuls membres).
-- 4. Longueurs : description d'un objet, titre et description d'un Projet bornés en base (message clair) ; nom affiché sans caractères
--    invisibles, et ressemblances signalées (pas d'unicité stricte).
-- 5. Copie du Projet de démo : usage Sfx / musique / référence, Sfx d'origine, et lien « en réponse à » des notes sont gardés.
-- À appliquer après 20261218150000 (et 20261218160000 du lot R2, indépendant). Rejouable.

-- ============================================================================
-- 1. Empreinte du contenu des fichiers
-- ============================================================================
alter table public.project_files add column if not exists content_hash text check (content_hash is null or content_hash ~ '^[0-9a-f]{64}$');

-- Même appel qu'avant (un seul argument) pour les onglets restés sur l'ancienne version ; l'empreinte est facultative.
drop function if exists public.complete_project_file(uuid);
create or replace function public.complete_project_file(p_file_id uuid, p_hash text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_project uuid; v_by uuid;
begin
  select project_id, uploaded_by into v_project, v_by from public.project_files where id = p_file_id;
  if v_project is null then raise exception 'Fichier introuvable'; end if;
  perform public.assert_project_role(v_project);
  if v_by is distinct from auth.uid() then raise exception 'Fichier introuvable'; end if; -- seul l'auteur de l'envoi le termine
  update public.project_files
     set status = 'ready',
         -- L'empreinte n'est écrite que par l'auteur de l'envoi, pendant l'envoi : jamais réécrite sur un fichier déjà prêt.
         content_hash = case when p_hash is not null and lower(p_hash) ~ '^[0-9a-f]{64}$' and status = 'uploading' and uploaded_by = auth.uid()
                             then lower(p_hash) else content_hash end
   where id = p_file_id;
end;
$$;
revoke execute on function public.complete_project_file(uuid, text) from public, anon;
grant execute on function public.complete_project_file(uuid, text) to authenticated;

-- { identifiant du fichier : { hash, size } } pour les fichiers PRÊTS du Projet qui ont une empreinte.
create or replace function public.project_file_hashes(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return coalesce((select jsonb_object_agg(f.id::text, jsonb_build_object('hash', f.content_hash, 'size', f.size_bytes))
    from public.project_files f where f.project_id = p_project_id and f.status = 'ready' and f.content_hash is not null), '{}'::jsonb);
end;
$$;
revoke execute on function public.project_file_hashes(uuid) from public, anon;
grant execute on function public.project_file_hashes(uuid) to authenticated;

-- ============================================================================
-- 2. Envois interrompus : libérés du quota
-- ============================================================================
-- Réservations « uploading » de plus de 3 h (l'URL d'envoi vit 15 minutes) : la ligne est supprimée, donc plus comptée.
-- Rend les chemins (le fichier a pu arriver sur R2 sans que « complete » soit appelé) pour que l'Edge Function les efface.
create or replace function public.purge_stale_project_uploads(p_owner_kind text default null, p_owner uuid default null)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare v_paths text[];
begin
  with gone as (
    delete from public.project_files f
     where f.id in (select x.id from public.project_files x where x.status = 'uploading' and x.created_at < now() - interval '3 hours' order by x.created_at limit 50)
       and not exists (select 1 from public.project_assets a where a.file_id = f.id)
       and (p_owner_kind is null or exists (select 1 from public.projects p where p.id = f.project_id and p.owner_kind = p_owner_kind
              and ((p_owner_kind = 'studio' and p.owner_studio_id = p_owner) or (p_owner_kind = 'composer' and p.owner_profile_id = p_owner))))
    returning f.path)
  select coalesce(array_agg(path), array[]::text[]) into v_paths from gone;
  return v_paths;
end;
$$;
revoke all on function public.purge_stale_project_uploads(text, uuid) from public, anon, authenticated;
grant execute on function public.purge_stale_project_uploads(text, uuid) to service_role;

-- Même fonction que 20260928070000, plus : libération des envois interrompus du propriétaire (et leurs chemins dans 'stalePaths').
create or replace function public.reserve_project_file(p_project_id uuid, p_name text, p_size bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p record;
  v_ext text := lower(substring(coalesce(p_name, '') from '\.([A-Za-z0-9]+)$'));
  v_rule record;
  v_ent record;
  v_quota_owner uuid;
  v_kind text;
  v_used bigint;
  v_id uuid := gen_random_uuid();
  v_path text;
  v_stale text[];
begin
  perform public.assert_project_role(p_project_id);
  select * into p from public.projects where id = p_project_id;
  select * into v_rule from public.project_file_rule(v_ext);
  if v_rule.mime is null then raise exception 'Type de fichier non accepté (.%)', coalesce(v_ext, '?'); end if;
  if p_size is null or p_size <= 0 then raise exception 'Taille du fichier manquante'; end if;
  if p_size > v_rule.max_bytes then raise exception 'Fichier trop lourd (maximum % Mo)', v_rule.max_bytes / 1024 / 1024; end if;

  if p.owner_kind = 'studio' then
    v_kind := 'studio'; v_quota_owner := p.owner_studio_id;
    select * into v_ent from public.entitlement((select profile_id from public.studio_profiles where id = p.owner_studio_id), 'studio_storage_gb', false);
  else
    v_kind := 'composer'; v_quota_owner := p.owner_profile_id;
    select * into v_ent from public.entitlement(p.owner_profile_id, 'video_storage_gb', false);
  end if;
  perform pg_advisory_xact_lock(hashtext('storage-quota:' || v_kind || ':' || v_quota_owner::text));
  -- Les envois restés « en cours » (onglet fermé, réseau coupé) libèrent leur place avant le calcul du quota.
  v_stale := public.purge_stale_project_uploads(v_kind, v_quota_owner);
  if not coalesce(v_ent.allowed, false) or (v_ent.amount is not null and v_ent.amount = 0) then
    raise exception 'Le stockage de fichiers n''est pas inclus dans le palier du propriétaire de ce Projet' using hint = 'quota';
  end if;
  if v_ent.amount is not null then
    v_used := public.owner_storage_used(v_kind, v_quota_owner);
    if v_used + p_size > v_ent.amount * 1024 * 1024 * 1024 then
      raise exception 'Quota de stockage du propriétaire dépassé (% Go)', v_ent.amount::int using hint = 'quota';
    end if;
  end if;
  v_path := 'projects/' || p_project_id::text || '/' || v_id::text || '.' || v_ext;
  insert into public.project_files (id, project_id, path, original_name, mime_type, size_bytes, uploaded_by)
  values (v_id, p_project_id, v_path, left(coalesce(p_name, ''), 255), v_rule.mime, p_size, auth.uid());
  return jsonb_build_object('fileId', v_id, 'path', v_path, 'mimeType', v_rule.mime, 'size', p_size, 'stalePaths', to_jsonb(coalesce(v_stale, array[]::text[])));
end;
$$;

-- Pas de nettoyage par tâche planifiée : la place n'est rendue qu'au prochain envoi du propriétaire, quand l'Edge Function peut effacer aussi
-- le fichier resté sur R2 (sinon un envoi jamais terminé échapperait au quota). 50 réservations au plus à chaque fois.

-- ============================================================================
-- 3. Droits
-- ============================================================================
-- 3a. Supprimer un objet : son auteur ou l'administrateur du Projet (même règle que delete_project_file), sauf la trace d'un objet retiré
--     (tout membre l'efface). Même fonction que
--     20261119040000, plus ce contrôle.
create or replace function public.delete_project_asset(p_asset_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare r record; v_path text; v_role text;
begin
  select * into r from public.project_assets where id = p_asset_id;
  if not found then raise exception 'Objet introuvable'; end if;
  v_role := public.assert_project_role(r.project_id);
  -- Exception : la trace « Retiré par le compositeur » (retired_at) n'est plus l'objet de personne : n'importe quel membre l'efface.
  if v_role <> 'admin' and r.created_by is distinct from auth.uid() and r.retired_at is null then
    raise exception 'Seul l''auteur d''un objet ou l''administrateur du Projet peut le supprimer';
  end if;
  select f.path into v_path from public.project_files f
    where f.id = r.file_id and f.project_id = r.project_id
      and not exists (select 1 from public.project_assets o where o.file_id = f.id and o.id <> r.id);
  delete from public.project_annotations where project_id = r.project_id and target_type = 'asset' and target_id = r.id::text;
  delete from public.project_assets where id = p_asset_id;
  if v_path is not null then delete from public.project_files where id = r.file_id; end if;
  perform public.log_project_activity(r.project_id, 'asset_removed', jsonb_build_object('kind', r.kind,
    'title', coalesce(nullif(r.title, ''), (select title from public.tracks where id = r.track_id), (select title from public.packs where id = r.pack_id), '')));
  return v_path;
end;
$$;

-- 3b. Un ancien membre ne modifie ni ne supprime plus ses anciens messages (il faut être encore dans le Projet).
create or replace function public.edit_project_message(p_message_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_project uuid;
begin
  select project_id into v_project from public.project_messages where id = p_message_id;
  if v_project is null then raise exception 'Message introuvable (seul son auteur le modifie)'; end if;
  perform public.assert_project_role(v_project);
  if length(coalesce(p_body, '')) > 8000 then raise exception 'Message trop long (8000 caractères au plus)'; end if;
  update public.project_messages set body = trim(p_body), edited_at = now()
   where id = p_message_id and author_id = auth.uid() and coalesce(trim(p_body), '') <> '';
  if not found then raise exception 'Message introuvable (seul son auteur le modifie)'; end if;
end;
$$;

create or replace function public.delete_project_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r record; v_role text;
begin
  select * into r from public.project_messages where id = p_message_id;
  if not found then raise exception 'Message introuvable'; end if;
  v_role := public.assert_project_role(r.project_id);
  if not (coalesce(r.author_id = auth.uid(), false) or v_role = 'admin') then raise exception 'Message introuvable'; end if;
  delete from public.project_messages where id = p_message_id;
end;
$$;

-- 3c. Deux fonctions du lot 7 bis créées sans retirer le droit d'exécution de « anon » (sans effet : elles exigent un compte).
revoke execute on function public.project_assets_usage(uuid) from public, anon;
revoke execute on function public.set_assets_usage(uuid, uuid[], text) from public, anon;
grant execute on function public.project_assets_usage(uuid), public.set_assets_usage(uuid, uuid[], text) to authenticated;

-- 3d. Canal temps réel privé par Projet : « projet-prive:<id> », réservé aux membres. L'ancien canal public « project:<id> » n'est plus
--     écouté par les pages à jour ; un onglet resté sur l'ancienne version y reste seul (jamais lu par les pages à jour).
create or replace function public.realtime_project_topic_ok(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(lower(p_topic) ~ '^projet-prive:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.project_role(substr(p_topic, 14)::uuid, auth.uid()) is not null, false);
$$;
revoke execute on function public.realtime_project_topic_ok(text) from public, anon;
grant execute on function public.realtime_project_topic_ok(text) to authenticated;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'realtime' and table_name = 'messages') then
    execute 'drop policy if exists "projet-prive : membres lisent" on realtime.messages';
    execute 'drop policy if exists "projet-prive : membres écrivent" on realtime.messages';
    execute 'create policy "projet-prive : membres lisent" on realtime.messages for select to authenticated using (public.realtime_project_topic_ok(realtime.topic()))';
    execute 'create policy "projet-prive : membres écrivent" on realtime.messages for insert to authenticated with check (public.realtime_project_topic_ok(realtime.topic()))';
  end if;
end $$;

-- ============================================================================
-- 4. Longueurs et noms
-- ============================================================================
-- Bornes en base (message clair) ; ne regardent que les textes qui CHANGENT, pour ne jamais bloquer un ancien texte plus long.
create or replace function public.project_text_limits()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_table_name = 'project_assets' then
    if (tg_op = 'INSERT' or new.body is distinct from old.body) and length(coalesce(new.body, '')) > 10000 then
      raise exception 'Texte trop long (10 000 caractères au plus)';
    end if;
  elsif tg_table_name = 'projects' then
    if (tg_op = 'INSERT' or new.title is distinct from old.title) and length(coalesce(new.title, '')) > 120 then
      raise exception 'Titre trop long (120 caractères au plus)';
    end if;
    if (tg_op = 'INSERT' or new.description is distinct from old.description) and length(coalesce(new.description, '')) > 4000 then
      raise exception 'Description trop longue (4 000 caractères au plus)';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists project_assets_text_limits on public.project_assets;
create trigger project_assets_text_limits before insert or update of body on public.project_assets
  for each row execute function public.project_text_limits();
drop trigger if exists projects_text_limits on public.projects;
create trigger projects_text_limits before insert or update of title, description on public.projects
  for each row execute function public.project_text_limits();

-- Caractères invisibles ou de commande dans un nom affiché : espaces de largeur nulle, marques de sens d'écriture, trait d'union
-- conditionnel, joint de mots, sélecteurs, BOM, caractères « tag ».
create or replace function public.clean_display_name(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select btrim(regexp_replace(regexp_replace(coalesce(p_name, ''),
    '[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB]|[\U000E0000-\U000E007F]', '', 'g'),
    '[[:space:][:cntrl:]]+', ' ', 'g'));
$$;

-- Forme comparable : minuscules, sans accents courants, sans espaces ni ponctuation. « Anna », « ANNA » et « An na » se ressemblent.
create or replace function public.display_name_skeleton(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(translate(lower(public.clean_display_name(p_name)),
    'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ0', 'aaaaaaceeeeiiiinooooouuuuyyo'), '[^a-z0-9]', '', 'g');
$$;

-- Noms déjà en base : débarrassés de leurs caractères invisibles (un nom devenu vide repasse à « pas encore donné »).
update public.profiles set display_name = nullif(public.clean_display_name(display_name), '')
 where display_name is not null and display_name is distinct from public.clean_display_name(display_name);
-- Tout nom écrit ensuite (y compris par mise à jour directe du profil) doit être propre.
alter table public.profiles drop constraint if exists profiles_display_name_clean;
alter table public.profiles add constraint profiles_display_name_clean
  check (display_name is null or display_name = public.clean_display_name(display_name)) not valid;

-- Même fonction que 20261217030000, plus : caractères invisibles retirés, et « similar » = noms proches parmi les personnes avec qui
-- je partage un Projet (pas d'unicité : on le dit, la personne décide).
create or replace function public.set_my_identity(p_name text, p_role text default null) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_name text := public.clean_display_name(p_name); v_skel text; v_similar jsonb;
begin
  if auth.uid() is null then raise exception 'Non authentifié'; end if;
  if v_name = '' then raise exception 'Nom manquant' using hint = 'name_missing'; end if;
  if char_length(v_name) > 40 then raise exception 'Nom trop long (40 caractères au plus)' using hint = 'name_too_long'; end if;
  if position('@' in v_name) > 0 then raise exception 'Le nom ne peut pas contenir « @ »' using hint = 'name_at'; end if;
  if p_role is not null and p_role not in ('composer', 'studio') then raise exception 'Réponse inconnue'; end if;
  insert into public.profiles (id, display_name, arrival_role) values (auth.uid(), v_name, p_role)
  on conflict (id) do update set display_name = excluded.display_name, arrival_role = excluded.arrival_role, updated_at = now();
  v_skel := public.display_name_skeleton(v_name);
  select coalesce(jsonb_agg(distinct o.display_name), '[]'::jsonb) into v_similar
    from public.profiles o
   where o.id <> auth.uid() and o.display_name is not null and v_skel <> '' and public.display_name_skeleton(o.display_name) = v_skel
     and exists (select 1 from public.projects pr
                  where public.project_role(pr.id, auth.uid()) is not null and public.project_role(pr.id, o.id) is not null);
  return public.get_my_identity() || jsonb_build_object('similar', v_similar);
end;
$$;
revoke execute on function public.set_my_identity(text, text) from public, anon;
grant execute on function public.set_my_identity(text, text) to authenticated;
revoke execute on function public.clean_display_name(text), public.display_name_skeleton(text) from public, anon, authenticated;
grant execute on function public.clean_display_name(text), public.display_name_skeleton(text) to service_role;

-- ============================================================================
-- 5. Copie du Projet de démo : classement et réponses
-- ============================================================================
-- Même fonction que 20261210010000 ; changent : usage et sfx_id des objets (classement Sfx / musique / référence), et le lien
-- « en réponse à » (parent_id) des notes, qui n'était pas recopié (les réponses devenaient des notes de tête).
create or replace function public._copy_demo_project(v_uid uuid, v_src public.projects, v_studio uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new uuid;
  v_ids jsonb := '{}'::jsonb;
  v_ann jsonb := '{}'::jsonb;
  v_shift interval;
  v_txt text;
  v_k text;
  v_v text;
  r record;
begin
  insert into public.projects (title, description, owner_kind, owner_profile_id, owner_studio_id, created_by, demo_source_id)
  values (v_src.title, v_src.description, case when v_studio is not null then 'studio' else 'composer' end,
          case when v_studio is not null then null else v_uid end, v_studio, v_uid, v_src.id)
  returning id into v_new;
  insert into public.project_activity (project_id, actor_id, kind) values (v_new, v_uid, 'project_created');

  for r in select id from public.project_sections where project_id = v_src.id loop
    v_ids := v_ids || jsonb_build_object(r.id::text, gen_random_uuid()::text);
  end loop;
  for r in select id from public.project_assets where project_id = v_src.id loop
    v_ids := v_ids || jsonb_build_object(r.id::text, gen_random_uuid()::text);
  end loop;
  for r in select id from public.project_maps where project_id = v_src.id loop
    v_ids := v_ids || jsonb_build_object(r.id::text, gen_random_uuid()::text);
  end loop;
  for r in select id from public.project_messages where project_id = v_src.id loop
    v_ids := v_ids || jsonb_build_object(r.id::text, gen_random_uuid()::text);
  end loop;

  insert into public.project_sections (id, project_id, parent_id, title, position, created_by, created_at)
    select (v_ids->>s.id::text)::uuid, v_new, null, s.title, s.position, v_uid, s.created_at
    from public.project_sections s where s.project_id = v_src.id;
  update public.project_sections n set parent_id = (v_ids->>s.parent_id::text)::uuid
    from public.project_sections s
    where s.project_id = v_src.id and s.parent_id is not null and n.id = (v_ids->>s.id::text)::uuid;

  insert into public.project_assets (id, project_id, kind, origin, title, body, url, file_id, cover_file_id, track_id, pack_id, album_id, montage_id, sfx_id, usage, preview, retired_at, retired_kind, created_by, created_at, updated_at)
    select (v_ids->>a.id::text)::uuid, v_new, a.kind, a.origin, a.title, a.body, a.url, a.file_id, a.cover_file_id, a.track_id, a.pack_id, a.album_id, a.montage_id, a.sfx_id, a.usage, a.preview,
           a.retired_at, a.retired_kind, v_uid, a.created_at, a.updated_at
    from public.project_assets a where a.project_id = v_src.id;
  insert into public.project_moodboard_pins (project_id, asset_id, position, starred, pinned_by, created_at)
    select v_new, (v_ids->>p.asset_id::text)::uuid, p.position, p.starred, v_uid, p.created_at
    from public.project_moodboard_pins p where p.project_id = v_src.id and v_ids ? p.asset_id::text;
  insert into public.project_section_assets (section_id, asset_id, added_by, created_at)
    select (v_ids->>sa.section_id::text)::uuid, (v_ids->>sa.asset_id::text)::uuid, v_uid, sa.created_at
    from public.project_section_assets sa
    where sa.section_id in (select id from public.project_sections where project_id = v_src.id) and v_ids ? sa.asset_id::text;
  insert into public.project_shared_packs (project_id, pack_id, shared_by, mode, created_at)
    select v_new, sp.pack_id, v_uid, 'share', sp.created_at from public.project_shared_packs sp where sp.project_id = v_src.id;

  for r in select * from public.project_maps where project_id = v_src.id loop
    v_txt := r.data::text;
    for v_k, v_v in select key, value from jsonb_each_text(v_ids) loop
      v_txt := replace(v_txt, '"' || v_k || '"', '"' || v_v || '"');
    end loop;
    insert into public.project_maps (id, project_id, title, data, created_by, created_at, updated_at)
    values ((v_ids->>r.id::text)::uuid, v_new, r.title, v_txt::jsonb, v_uid, r.created_at, r.updated_at);
  end loop;
  update public.project_sections n set map_id = (v_ids->>s.map_id::text)::uuid
    from public.project_sections s
    where s.project_id = v_src.id and s.map_id is not null and n.id = (v_ids->>s.id::text)::uuid;

  select (now() - interval '1 hour') - coalesce(max(created_at), now()) into v_shift from public.project_messages where project_id = v_src.id;
  insert into public.project_messages (id, project_id, author_id, body, created_at)
    select (v_ids->>m.id::text)::uuid, v_new, v_uid, m.body, m.created_at + v_shift
    from public.project_messages m where m.project_id = v_src.id;

  -- Notes de la timeline (non privées, sans destinataire) : nouveaux identifiants d'avance, pour garder les réponses (parent_id).
  for r in select id from public.project_annotations a
            where a.project_id = v_src.id and not a.private and (a.target_type not in ('asset', 'message') or v_ids ? a.target_id) loop
    v_ann := v_ann || jsonb_build_object(r.id::text, gen_random_uuid()::text);
  end loop;
  insert into public.project_annotations (id, project_id, author_id, addressee_id, target_type, target_id, at_seconds, at_part, body, resolved_at, resolved_by, created_at, private)
    select (v_ann->>a.id::text)::uuid, v_new, v_uid, null, a.target_type, coalesce(v_ids->>a.target_id, a.target_id), a.at_seconds, a.at_part, a.body, a.resolved_at,
           case when a.resolved_at is not null then v_uid end, a.created_at, false
    from public.project_annotations a
    where a.project_id = v_src.id and v_ann ? a.id::text;
  update public.project_annotations n set parent_id = (v_ann->>a.parent_id::text)::uuid
    from public.project_annotations a
    where a.project_id = v_src.id and a.parent_id is not null and v_ann ? a.id::text and v_ann ? a.parent_id::text
      and n.id = (v_ann->>a.id::text)::uuid;

  insert into public.project_tasks (project_id, section_id, title, notes, done, done_at, done_by, assignee_id, due_date, link_type, link_id, link_sub, position, created_by, created_at, updated_at)
    select v_new, (v_ids->>t.section_id::text)::uuid, t.title, t.notes, t.done, t.done_at, case when t.done then v_uid end, null, t.due_date,
           case when t.link_id is not null and v_ids ? t.link_id::text then t.link_type end,
           case when t.link_id is not null and v_ids ? t.link_id::text then (v_ids->>t.link_id::text)::uuid end,
           case when t.link_id is not null and v_ids ? t.link_id::text then t.link_sub end,
           t.position, v_uid, t.created_at, t.updated_at
    from public.project_tasks t where t.project_id = v_src.id;

  for r in select * from public.project_vitrines where project_id = v_src.id loop
    v_txt := r.blocks::text;
    for v_k, v_v in select key, value from jsonb_each_text(v_ids) loop
      v_txt := replace(v_txt, '"' || v_k || '"', '"' || v_v || '"');
    end loop;
    insert into public.project_vitrines (project_id, audience, display, title, subtitle, logo_asset_id, bg_asset_id, slug, published, secret_token, theme, blocks, created_by)
    values (v_new, r.audience, r.display, r.title, r.subtitle, (v_ids->>r.logo_asset_id::text)::uuid, (v_ids->>r.bg_asset_id::text)::uuid,
            public.vitrine_free_slug(r.title), false, case when r.audience = 'publisher' then replace(gen_random_uuid()::text, '-', '') end,
            r.theme, v_txt::jsonb, v_uid);
  end loop;

  update public.projects set demo_source_version = v_src.demo_version where id = v_new;
  return v_new;
end;
$$;
revoke execute on function public._copy_demo_project(uuid, public.projects, uuid) from public, anon, authenticated;
