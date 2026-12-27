-- LayerPitch — lot 8 : notes en trois couches (17/12, plan layerpitch-docs/2026-12-16-plan-retours-alexandre-kou-de-maitre.md).
--
-- Une note (project_annotations) peut avoir des RÉPONSES : un lien « en réponse à » (parent_id) vers la note ou la pastille à laquelle
-- elles répondent, sans nouvelle table de fils. Une note SANS instant (at_seconds nul) sur un fichier est un « commentaire du fichier » :
-- c'est lui qui alimente le fil de la colonne du tchat. Une réponse :
--   * reprend le Projet, la cible et la visibilité (note privée) de la note de tête — on ne répond pas à plat à une réponse ;
--   * n'a ni instant ni état du lecteur (elle reste accrochée à la pastille de la note de tête) ;
--   * prévient l'auteur de la note de tête (cloche).
-- « Résolu » = caché, jamais supprimé : résoudre une note de tête résout aussi ses réponses ; rouvrir la rouvre. Le compteur « note(s)
-- non résolue(s) » ne compte que les notes de tête.
-- Feu vert « project_note_threads », admin seulement jusqu'au feu vert ; dans un Projet il suit aussi le CRÉATEUR du Projet (comme
-- project_track_notes). Feu vert fermé : les réponses sont refusées (hint « locked »), tout le reste se comporte comme avant.

insert into public.feature_flags (key, description) values
  ('project_note_threads', 'Réponses aux notes, pastilles sur la timeline et fil de commentaires d''un fichier dans la colonne du tchat (lot 8, 17/12) ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

alter table public.project_annotations add column if not exists parent_id uuid references public.project_annotations(id) on delete cascade;
create index if not exists project_annotations_parent_idx on public.project_annotations (parent_id) where parent_id is not null;

create or replace function public.project_note_threads_open(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.feature_released('project_note_threads', auth.uid())
      or coalesce((select public.feature_released('project_note_threads', p.created_by) from public.projects p where p.id = p_project_id), false);
$$;
revoke execute on function public.project_note_threads_open(uuid) from public, anon;
grant execute on function public.project_note_threads_open(uuid) to authenticated;

-- Répondre à une note.
create or replace function public.add_project_reply(p_parent_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare r record; v_id uuid;
begin
  select * into r from public.project_annotations where id = p_parent_id;
  if not found then raise exception 'Note introuvable'; end if;
  perform public.assert_project_role(r.project_id);
  if r.private and r.author_id is distinct from auth.uid() then raise exception 'Note introuvable'; end if;
  if not public.project_note_threads_open(r.project_id) then raise exception 'Les réponses aux notes ne sont pas encore ouvertes' using hint = 'locked'; end if;
  if r.parent_id is not null then raise exception 'On répond à la note de tête, pas à une réponse'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Réponse vide'; end if;
  insert into public.project_annotations (project_id, author_id, addressee_id, target_type, target_id, at_seconds, body, private, parent_id)
  values (r.project_id, auth.uid(), case when r.private or r.author_id = auth.uid() then null else r.author_id end, r.target_type, r.target_id, null, trim(p_body), r.private, p_parent_id)
  returning id into v_id;
  -- Le fil se rouvre quand on y répond.
  if r.resolved_at is not null then
    update public.project_annotations set resolved_at = null, resolved_by = null where id = p_parent_id or parent_id = p_parent_id;
  end if;
  if r.author_id is not null and r.author_id <> auth.uid() and not r.private and public.project_role(r.project_id, r.author_id) is not null then
    insert into public.project_notifications (profile_id, project_id, kind, payload)
    values (r.author_id, r.project_id, 'annotation', jsonb_build_object('annotationId', v_id, 'targetType', r.target_type, 'targetId', r.target_id,
      'excerpt', left(trim(p_body), 140), 'authorEmail', (select email from auth.users where id = auth.uid()), 'reply', true, 'recap', true));
  end if;
  if not r.private then perform public.log_project_activity(r.project_id, 'annotation_added', jsonb_build_object('targetType', r.target_type, 'reply', true)); end if;
  return v_id;
end;
$$;
revoke execute on function public.add_project_reply(uuid, text) from public, anon;
grant execute on function public.add_project_reply(uuid, text) to authenticated;

-- Résoudre / rouvrir : une note de tête entraîne ses réponses (repris de 20260928180000_project_private_notes.sql : une note privée
-- reste fermée aux autres).
create or replace function public.resolve_project_annotation(p_annotation_id uuid, p_resolved boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r record;
begin
  select * into r from public.project_annotations where id = p_annotation_id;
  if not found or (r.private and r.author_id is distinct from auth.uid()) then raise exception 'Annotation introuvable'; end if;
  perform public.assert_project_role(r.project_id);
  update public.project_annotations set resolved_at = case when p_resolved then now() end, resolved_by = case when p_resolved then auth.uid() end
   where id = p_annotation_id or parent_id = p_annotation_id;
end;
$$;

-- list_project_annotations (repris de 20261217030000_display_names.sql) : ajoute parentId. Les réponses sortent après leur note
-- de tête (tri côté page par date).
create or replace function public.list_project_annotations(p_project_id uuid, p_target_type text default null, p_target_id text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'targetType', a.target_type, 'targetId', a.target_id, 'parentId', a.parent_id,
      'atSeconds', a.at_seconds, 'atPart', a.at_part, 'state', a.state, 'body', a.body, 'resolved', a.resolved_at is not null, 'createdAt', a.created_at,
      'authorName', public.person_name(a.author_id), 'authorKind', public.person_kind(a.author_id), 'mine', a.author_id = auth.uid(), 'private', a.private,
      'addresseeId', a.addressee_id, 'addresseeName', public.person_name(a.addressee_id))
      order by a.at_seconds nulls last, a.created_at), '[]'::jsonb)
    from public.project_annotations a
    where a.project_id = p_project_id
      and (not a.private or a.author_id = auth.uid())
      and (p_target_type is null or a.target_type = p_target_type)
      and (p_target_id is null or a.target_id = p_target_id));
end;
$$;

-- get_project_content (repris de 20261217030000_display_names.sql) : le compteur « non résolues » ne compte que les notes de tête.
create or replace function public.get_project_content(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_retired boolean;
begin
  perform public.assert_project_role(p_project_id);
  v_retired := public.feature_released('project_retired_trace', auth.uid());
  return jsonb_build_object(
    'assets', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'origin', x.origin, 'title', x.title, 'body', x.body,
        'url', x.url, 'fileId', x.file_id, 'coverFileId', x.cover_file_id, 'fileName', f.original_name, 'fileSize', f.size_bytes, 'mimeType', f.mime_type, 'trackId', x.track_id, 'packId', x.pack_id,
        'albumId', x.album_id, 'montageId', x.montage_id, 'montageTitle', vc.title, 'trackTitle', t.title, 'packTitle', k.title, 'albumTitle', al.title, 'preview', x.preview,
        'sfxId', x.sfx_id, 'sfxTitle', sx.title,
        'retiredAt', x.retired_at, 'retiredKind', x.retired_kind,
        'createdAt', x.created_at, 'authorName', public.person_name(x.created_by), 'authorKind', public.person_kind(x.created_by),
        'pinned', pin.asset_id is not null, 'starred', coalesce(pin.starred, false),
        'notes', (select count(*) from public.project_annotations a where a.target_type = 'asset' and a.target_id = x.id::text
          and (not a.private or a.author_id = auth.uid())))
        order by x.created_at), '[]'::jsonb)
      from public.project_assets x
      left join public.project_files f on f.id = x.file_id left join public.tracks t on t.id = x.track_id
      left join public.packs k on k.id = x.pack_id left join public.albums al on al.id = x.album_id
      left join public.video_captures vc on vc.id = x.montage_id
      left join public.sfx_library sx on sx.id = x.sfx_id
      left join public.project_moodboard_pins pin on pin.asset_id = x.id and pin.project_id = x.project_id
      where x.project_id = p_project_id and (x.retired_at is null or v_retired)),
    'moodboard', (select coalesce(jsonb_agg(p.asset_id order by p.position, p.created_at), '[]'::jsonb)
      from public.project_moodboard_pins p join public.project_assets x on x.id = p.asset_id
      where p.project_id = p_project_id and (x.retired_at is null or v_retired)),
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('packId', s.pack_id, 'title', k.title, 'illustration', k.illustration, 'mode', s.mode,
        'priceEurCents', k.price_eur_cents, 'subscriberCredits', k.subscriber_credits, 'mine', s.shared_by = auth.uid(),
        'sharedByName', public.person_name(s.shared_by)) order by s.created_at), '[]'::jsonb)
      from public.project_shared_packs s join public.packs k on k.id = s.pack_id where s.project_id = p_project_id),
    'albums', (select coalesce(jsonb_agg(jsonb_build_object('albumId', a.id, 'title', a.title, 'illustration', a.illustration, 'buyable', a.buyable)), '[]'::jsonb)
      from public.project_albums pa join public.albums a on a.id = pa.album_id where pa.project_id = p_project_id),
    'openAnnotations', (select count(*) from public.project_annotations where project_id = p_project_id and resolved_at is null and parent_id is null
      and (not private or author_id = auth.uid())),
    'autoSnapshot', (select auto_snapshot from public.projects where id = p_project_id)
  );
end;
$$;

-- list_my_track_project_notes (repris de 20261217030000_display_names.sql) : seules les notes de tête, pas leurs réponses.
create or replace function public.list_my_track_project_notes(p_track_id text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid(); v_composer uuid := public.current_composer_id();
begin
  if v_me is null or v_composer is null then return case when p_track_id is null then '{}'::jsonb else '[]'::jsonb end; end if;
  if p_track_id is null then
    return (select coalesce(jsonb_object_agg(track_id, jsonb_build_object('total', total, 'open', open_n)), '{}'::jsonb) from (
      select x.track_id, count(*) as total, count(*) filter (where a.resolved_at is null) as open_n
        from public.project_annotations a
        join public.project_assets x on a.target_type = 'asset' and x.id::text = a.target_id and x.kind = 'track'
        join public.tracks t on t.id = x.track_id and t.owner_id = v_composer
       where a.parent_id is null and public.project_role(a.project_id, v_me) is not null and public.project_track_notes_open(a.project_id)
         and (not a.private or a.author_id = v_me)
       group by x.track_id) s);
  end if;
  if not exists (select 1 from public.tracks t where t.id = p_track_id and t.owner_id = v_composer) then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'projectId', a.project_id, 'projectTitle', p.title, 'assetId', x.id,
      'atSeconds', a.at_seconds, 'atPart', a.at_part, 'state', a.state, 'body', a.body, 'resolved', a.resolved_at is not null, 'createdAt', a.created_at,
      'authorName', public.person_name(a.author_id), 'authorKind', public.person_kind(a.author_id), 'mine', a.author_id = v_me, 'private', a.private,
      'addresseeName', public.person_name(a.addressee_id))
      order by p.title, a.created_at desc), '[]'::jsonb)
    from public.project_annotations a
    join public.project_assets x on a.target_type = 'asset' and x.id::text = a.target_id and x.kind = 'track' and x.track_id = p_track_id
    join public.projects p on p.id = a.project_id
   where a.parent_id is null and public.project_role(a.project_id, v_me) is not null and public.project_track_notes_open(a.project_id)
     and (not a.private or a.author_id = v_me));
end;
$$;
