-- LayerPitch — dans un Projet, les fonctions suivent les feux verts de son créateur (11/12, décision de Jules-Antoine).
-- Avant : chaque membre voyait le Projet selon SES feux verts (carte, sections, tâches, apparence, trace des objets
-- retirés, carte publiée dans un AdReel). Un invité voyait donc un Projet amputé de ce que voit l'admin qui l'a créé.
-- Désormais une fonction est ouverte dans un Projet si son feu vert est ouvert pour le membre OU pour le créateur du
-- Projet. Hors des Projets, rien ne change. Le transfert (project_transfer) reste lié au compte qui propose.

create or replace function public.project_feature_released(p_project_id uuid, p_key text, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.feature_released(p_key, p_profile_id)
      or coalesce((select public.feature_released(p_key, p.created_by) from public.projects p where p.id = p_project_id), false);
$$;
revoke execute on function public.project_feature_released(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.project_feature_released(uuid, text, uuid) to service_role;

-- assert_project_map_access : repris de 20261006020000_project_maps.sql, seul le feu vert change.
create or replace function public.assert_project_map_access(p_project_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_role text := public.assert_project_role(p_project_id);
begin
  if not public.project_feature_released(p_project_id, 'level_map', auth.uid()) then
    raise exception 'La carte de niveau n''est pas encore ouverte' using hint = 'locked';
  end if;
  return v_role;
end;
$$;

-- assert_project_sections_access : repris de 20261007030000_project_sections.sql, seul le feu vert change.
create or replace function public.assert_project_sections_access(p_project_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_role text := public.assert_project_role(p_project_id);
begin
  if not public.project_feature_released(p_project_id, 'project_sections', auth.uid()) then
    raise exception 'Les sections ne sont pas encore ouvertes' using hint = 'locked';
  end if;
  return v_role;
end;
$$;

-- assert_project_appearance_access : repris de 20261008010000_project_appearance.sql, seul le feu vert change.
create or replace function public.assert_project_appearance_access(p_project_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_role text := public.assert_project_role(p_project_id);
begin
  if not public.project_feature_released(p_project_id, 'project_appearance', auth.uid()) then
    raise exception 'L''apparence des Projets n''est pas encore ouverte' using hint = 'locked';
  end if;
  return v_role;
end;
$$;

-- assert_project_tasks_access : repris de 20261104020000_project_tasks.sql, seul le feu vert change.
create or replace function public.assert_project_tasks_access(p_project_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_role text := public.assert_project_role(p_project_id);
begin
  if not public.project_feature_released(p_project_id, 'project_tasks', auth.uid()) then
    raise exception 'Les tâches ne sont pas encore ouvertes' using hint = 'locked';
  end if;
  return v_role;
end;
$$;

-- get_project_content : repris de 20261209050000_project_assets_retired.sql, seul le feu vert change.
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
  v_retired := public.project_feature_released(p_project_id, 'project_retired_trace', auth.uid());
  return jsonb_build_object(
    'assets', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'origin', x.origin, 'title', x.title, 'body', x.body,
        'url', x.url, 'fileId', x.file_id, 'coverFileId', x.cover_file_id, 'fileName', f.original_name, 'fileSize', f.size_bytes, 'mimeType', f.mime_type, 'trackId', x.track_id, 'packId', x.pack_id,
        'albumId', x.album_id, 'montageId', x.montage_id, 'montageTitle', vc.title, 'trackTitle', t.title, 'packTitle', k.title, 'albumTitle', al.title, 'preview', x.preview,
        'retiredAt', x.retired_at, 'retiredKind', x.retired_kind,
        'createdAt', x.created_at, 'authorEmail', (select u.email from auth.users u where u.id = x.created_by),
        'pinned', pin.asset_id is not null, 'starred', coalesce(pin.starred, false),
        'notes', (select count(*) from public.project_annotations a where a.target_type = 'asset' and a.target_id = x.id::text
          and (not a.private or a.author_id = auth.uid())))
        order by x.created_at), '[]'::jsonb)
      from public.project_assets x
      left join public.project_files f on f.id = x.file_id left join public.tracks t on t.id = x.track_id
      left join public.packs k on k.id = x.pack_id left join public.albums al on al.id = x.album_id
      left join public.video_captures vc on vc.id = x.montage_id
      left join public.project_moodboard_pins pin on pin.asset_id = x.id and pin.project_id = x.project_id
      where x.project_id = p_project_id and (x.retired_at is null or v_retired)),
    'moodboard', (select coalesce(jsonb_agg(p.asset_id order by p.position, p.created_at), '[]'::jsonb)
      from public.project_moodboard_pins p join public.project_assets x on x.id = p.asset_id
      where p.project_id = p_project_id and (x.retired_at is null or v_retired)),
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('packId', s.pack_id, 'title', k.title, 'illustration', k.illustration, 'mode', s.mode,
        'priceEurCents', k.price_eur_cents, 'subscriberCredits', k.subscriber_credits, 'mine', s.shared_by = auth.uid(),
        'sharedByEmail', (select u.email from auth.users u where u.id = s.shared_by)) order by s.created_at), '[]'::jsonb)
      from public.project_shared_packs s join public.packs k on k.id = s.pack_id where s.project_id = p_project_id),
    'albums', (select coalesce(jsonb_agg(jsonb_build_object('albumId', a.id, 'title', a.title, 'illustration', a.illustration, 'buyable', a.buyable)), '[]'::jsonb)
      from public.project_albums pa join public.albums a on a.id = pa.album_id where pa.project_id = p_project_id),
    'openAnnotations', (select count(*) from public.project_annotations where project_id = p_project_id and resolved_at is null
      and (not private or author_id = auth.uid())),
    'autoSnapshot', (select auto_snapshot from public.projects where id = p_project_id)
  );
end;
$$;

-- publish_project_map : repris de 20261205010000_adreel_maps.sql, seul le feu vert change.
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
  if not public.project_feature_released(r.project_id, 'adreel_map', auth.uid()) then raise exception 'La carte dans les AdReels n''est pas encore ouverte' using hint = 'locked'; end if;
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

-- list_map_publications : repris de 20261205010000_adreel_maps.sql, seul le feu vert change.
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
    'canPublish', public.project_role(r.project_id, auth.uid()) = 'admin' and public.project_feature_released(r.project_id, 'adreel_map', auth.uid()),
    'dirty', v_last is not null and v_last <> md5(public.build_map_publication(p_map_id)::text),
    'publications', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'hidden', p.hidden, 'createdAt', p.created_at) order by p.seq desc), '[]'::jsonb)
                     from public.project_map_publications p where p.map_id = p_map_id));
end;
$$;

-- my_section_updates : repris de 20261211010000_project_guest_access.sql, seul le feu vert change.
create or replace function public.my_section_updates()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(u order by u->>'latestAt' desc), '[]'::jsonb) from (
    select jsonb_build_object('projectId', p.id, 'title', p.title, 'sectionId', s.id, 'sectionTitle', s.title, 'unread', n.cnt,
      'lastMessage', (select jsonb_build_object('authorEmail', (select email from auth.users where id = m.author_id), 'excerpt', left(m.body, 120), 'createdAt', m.created_at)
                        from public.project_section_messages m where m.section_id = s.id and m.author_id is distinct from v_me and m.seq > f.last_read_seq order by m.seq desc limit 1),
      'latestAt', (select max(m.created_at) from public.project_section_messages m where m.section_id = s.id and m.author_id is distinct from v_me and m.seq > f.last_read_seq)) u
    from public.project_section_follows f
    join public.project_sections s on s.id = f.section_id
    join public.projects p on p.id = s.project_id
    cross join lateral (select count(*) as cnt from public.project_section_messages m where m.section_id = s.id and m.author_id is distinct from v_me and m.seq > f.last_read_seq) n
    where f.profile_id = v_me and n.cnt > 0 and p.archived_at is null
      and public.project_listed_for(p.id, v_me) and public.project_feature_released(p.id, 'project_sections', v_me)
  ) t);
end;
$$;
