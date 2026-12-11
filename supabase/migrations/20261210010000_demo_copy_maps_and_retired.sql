-- LayerPitch — Copie du Projet de démo : les cartes de niveau désignent les objets de la copie, et un objet retiré reste retiré (10 décembre).
--
-- Avant :
--   * project_maps.data était recopié tel quel : sons, transitions, fond d'ambiance, image de fond et liens vers les sous-cartes désignaient
--     encore les objets et les cartes de la SOURCE. La carte copiée ne retrouvait pas ses sons, et tout enregistrement était refusé
--     (« Un son déposé n'est pas dans ce Projet »).
--   * retired_at / retired_kind (20261209050000) n'étaient pas recopiés : un morceau retiré devenait une note ordinaire dans la copie,
--     visible même tant que le feu vert 'project_retired_trace' est fermé.
-- Fonction recopiée de 20261119040000 ; seules ces deux parties changent.
-- Les copies déjà faites ne sont pas réparées ici : « Publier la mise à jour » sur le Projet de démo les refait.
-- À appliquer après 20261209050000.

create or replace function public._copy_demo_project(v_uid uuid, v_src public.projects, v_studio uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new uuid;
  v_ids jsonb := '{}'::jsonb;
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

  -- Nouveaux identifiants, tous réservés d'avance (les références croisées sont redirigées plus bas).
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

  -- Sections (l'arbre : le parent est rattaché une fois toutes les sections créées).
  insert into public.project_sections (id, project_id, parent_id, title, position, created_by, created_at)
    select (v_ids->>s.id::text)::uuid, v_new, null, s.title, s.position, v_uid, s.created_at
    from public.project_sections s where s.project_id = v_src.id;
  update public.project_sections n set parent_id = (v_ids->>s.parent_id::text)::uuid
    from public.project_sections s
    where s.project_id = v_src.id and s.parent_id is not null and n.id = (v_ids->>s.id::text)::uuid;

  -- Objets de la réserve : notes, liens, morceaux / packs / albums / montages (simples liens vers la source) ET objets à fichier (image, audio,
  -- fichier, vidéo envoyée, vignette choisie) : comme les morceaux d'exemple, les fichiers sont PARTAGÉS avec la source, jamais copiés (la copie
  -- pointe vers la même ligne project_files ; lecture ouverte par project_file_is_public, ni envoi ni suppression possibles par le testeur).
  -- Un objet « Retiré par le compositeur » (retired_at / retired_kind) le reste dans la copie.
  insert into public.project_assets (id, project_id, kind, origin, title, body, url, file_id, cover_file_id, track_id, pack_id, album_id, montage_id, preview, retired_at, retired_kind, created_by, created_at, updated_at)
    select (v_ids->>a.id::text)::uuid, v_new, a.kind, a.origin, a.title, a.body, a.url, a.file_id, a.cover_file_id, a.track_id, a.pack_id, a.album_id, a.montage_id, a.preview,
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

  -- Cartes de niveau (les objets et les sous-cartes qu'elles citent sont redirigés vers les copies), puis le lien section -> carte.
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

  -- Discussion : les messages (déjà signés par leur personnage dans le texte) sont à ton nom, datés de la veille.
  select (now() - interval '1 hour') - coalesce(max(created_at), now()) into v_shift from public.project_messages where project_id = v_src.id;
  insert into public.project_messages (id, project_id, author_id, body, created_at)
    select (v_ids->>m.id::text)::uuid, v_new, v_uid, m.body, m.created_at + v_shift
    from public.project_messages m where m.project_id = v_src.id;

  -- Notes de la timeline (non privées, sans destinataire).
  insert into public.project_annotations (project_id, author_id, addressee_id, target_type, target_id, at_seconds, at_part, body, resolved_at, resolved_by, created_at, private)
    select v_new, v_uid, null, a.target_type, coalesce(v_ids->>a.target_id, a.target_id), a.at_seconds, a.at_part, a.body, a.resolved_at,
           case when a.resolved_at is not null then v_uid end, a.created_at, false
    from public.project_annotations a
    where a.project_id = v_src.id and not a.private
      and (a.target_type not in ('asset', 'message') or v_ids ? a.target_id);

  -- Tâches (cases cochées conservées, personne assignée : aucune).
  insert into public.project_tasks (project_id, section_id, title, notes, done, done_at, done_by, assignee_id, due_date, link_type, link_id, link_sub, position, created_by, created_at, updated_at)
    select v_new, (v_ids->>t.section_id::text)::uuid, t.title, t.notes, t.done, t.done_at, case when t.done then v_uid end, null, t.due_date,
           case when t.link_id is not null and v_ids ? t.link_id::text then t.link_type end,
           case when t.link_id is not null and v_ids ? t.link_id::text then (v_ids->>t.link_id::text)::uuid end,
           case when t.link_id is not null and v_ids ? t.link_id::text then t.link_sub end,
           t.position, v_uid, t.created_at, t.updated_at
    from public.project_tasks t where t.project_id = v_src.id;

  -- Apparence (photo de fond) NON copiée : les testeurs arrivent sur un fond neutre, avec toute la place pour le contenu.

  -- Vitrines : recopiées NON publiées, adresse libre à chaque fois (l'adresse est unique sur tout le site) ; les objets cités dans
  -- les blocs sont redirigés vers les copies.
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
