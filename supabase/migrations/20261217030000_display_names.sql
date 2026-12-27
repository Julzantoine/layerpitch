-- Nom affiché par personne (lot 5 des retours bêta d'Alexandre, décidé les 16 et 17/12).
-- * profiles.display_name (non unique) et profiles.arrival_role (« je compose » / « je crée un jeu », facultatif).
-- * L'e-mail n'est plus renvoyé aux autres membres : les fonctions renvoient le nom et le métier. Seule exception : la personne
--   qui invite voit l'adresse qu'elle a saisie, tant que l'invitation est en attente ou que l'invité n'a pas encore de nom.

alter table public.profiles add column display_name text
  check (display_name is null or (char_length(display_name) between 1 and 40 and display_name = btrim(display_name) and position('@' in display_name) = 0));
alter table public.profiles add column arrival_role text check (arrival_role in ('composer', 'studio'));
comment on column public.profiles.display_name is 'Nom affiché aux autres membres (à la place de l''e-mail). Non unique. NULL = pas encore donné.';
comment on column public.profiles.arrival_role is 'Question d''arrivée, facultative : composer (« je compose de la musique ») ou studio (« je crée un jeu vidéo »). Icône de l''avatar.';

-- Internes : appelées seulement depuis les fonctions « security definer » ci-dessous.
create or replace function public.person_name(p_profile uuid) returns text
language sql stable security definer set search_path = public
as $$ select display_name from public.profiles where id = p_profile $$;

create or replace function public.person_kind(p_profile uuid) returns text
language sql stable security definer set search_path = public
as $$ select arrival_role from public.profiles where id = p_profile $$;

-- Journal d'un Projet : certaines lignes ont gardé l'adresse de la personne concernée. On la remplace à la lecture par son nom ;
-- l'adresse ne reste visible que pour celui qui l'a saisie (son invitation).
create or replace function public.activity_payload(p_kind text, p_payload jsonb, p_actor uuid) returns jsonb
language sql stable security definer set search_path = public
as $$
  select case when p_payload ? 'email' then
    (p_payload - 'email') || jsonb_strip_nulls(jsonb_build_object('title', coalesce(
      (select public.person_name(u.id) from auth.users u where lower(u.email) = lower(p_payload->>'email') limit 1),
      case when p_kind = 'member_invited' and p_actor = auth.uid() then p_payload->>'email' end)))
  else p_payload end
$$;

-- Démo publique (lue sans compte) : plus de début d'adresse comme nom.
create or replace function public.demo_display_name(p_email text) returns text
language sql stable security definer set search_path = public
as $$ select public.person_name(u.id) from auth.users u where lower(u.email) = lower(p_email) limit 1 $$;

revoke execute on function public.person_name(uuid), public.person_kind(uuid), public.activity_payload(text, jsonb, uuid),
  public.demo_display_name(text) from public, anon, authenticated;

-- Chacun lit et écrit les siens (aucun droit d'écriture direct sur profiles).
create or replace function public.get_my_identity() returns jsonb
language sql stable security definer set search_path = public
as $$ select jsonb_build_object('name', display_name, 'role', arrival_role) from public.profiles where id = auth.uid() $$;

create or replace function public.set_my_identity(p_name text, p_role text default null) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
begin
  if auth.uid() is null then raise exception 'Non authentifié'; end if;
  if v_name = '' then raise exception 'Nom manquant' using hint = 'name_missing'; end if;
  if char_length(v_name) > 40 then raise exception 'Nom trop long (40 caractères au plus)' using hint = 'name_too_long'; end if;
  if position('@' in v_name) > 0 then raise exception 'Le nom ne peut pas contenir « @ »' using hint = 'name_at'; end if;
  if p_role is not null and p_role not in ('composer', 'studio') then raise exception 'Réponse inconnue'; end if;
  insert into public.profiles (id, display_name, arrival_role) values (auth.uid(), v_name, p_role)
  on conflict (id) do update set display_name = excluded.display_name, arrival_role = excluded.arrival_role, updated_at = now();
  return public.get_my_identity();
end;
$$;
revoke execute on function public.get_my_identity(), public.set_my_identity(text, text) from public, anon;
grant execute on function public.get_my_identity(), public.set_my_identity(text, text) to authenticated;

-- get_project (reprise de 20261212010000_project_transfer_fixes.sql)
create or replace function public.get_project(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_role text := public.assert_project_role(p_project_id);
begin
  return (select jsonb_build_object(
    'id', p.id, 'title', p.title, 'description', p.description, 'ownerKind', p.owner_kind, 'role', v_role,
    'archived', p.archived_at is not null, 'createdAt', p.created_at, 'updatedAt', p.updated_at,
    'isDemo', p.demo_source_id is not null,
    'members', (
      select coalesce(jsonb_agg(x order by lower(coalesce(x->>'name', x->>'email')), x->>'profileId'), '[]'::jsonb) from (
        select jsonb_build_object('profileId', a.profile_id, 'name', public.person_name(a.profile_id), 'kind', public.person_kind(a.profile_id),
               'status', 'active', 'source', 'team', 'role', public.project_role(p.id, a.profile_id), 'me', a.profile_id = auth.uid()) x
        from public.studio_accounts(p.owner_studio_id) a where p.owner_kind = 'studio'
        union all
        -- Propriétaire : le compositeur qui possède le Projet (après une suppression de compte, la personne qui l'a reçu, plus le créateur).
        select jsonb_build_object('profileId', p.owner_profile_id, 'name', public.person_name(p.owner_profile_id), 'kind', public.person_kind(p.owner_profile_id),
               'status', 'active', 'source', 'owner', 'role', 'admin', 'me', p.owner_profile_id = auth.uid())
        where p.owner_kind = 'composer'
        union all
        -- Ancien propriétaire (transfert vers un studio, 12/12) : co-administrateur, visible et retirable (remove_project_former_owner).
        select jsonb_build_object('profileId', p.former_owner_id, 'name', public.person_name(p.former_owner_id), 'kind', public.person_kind(p.former_owner_id),
               'status', 'active', 'source', 'former_owner', 'role', 'admin', 'me', p.former_owner_id = auth.uid())
        where p.owner_kind = 'studio' and p.former_owner_id is not null and public.project_role(p.id, p.former_owner_id) = 'admin'
        union all
        select jsonb_build_object('id', m.id, 'profileId', m.profile_id, 'name', public.person_name(m.profile_id), 'kind', public.person_kind(m.profile_id),
               'email', case when m.invited_by = auth.uid() and (m.status = 'invited' or public.person_name(m.profile_id) is null) then m.email end, 'status', m.status, 'source', 'guest',
               'role', case when m.status = 'active' then 'member' end, 'me', m.profile_id = auth.uid())
        from public.project_members m where m.project_id = p.id
      ) s(x))
  ) from public.projects p where p.id = p_project_id);
end;
$$;

-- project_transfer_state (reprise de 20261212010000_project_transfer_fixes.sql)
create or replace function public.project_transfer_state(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_role text := public.assert_project_role(p_project_id); p record;
begin
  select * into p from public.projects where id = p_project_id;
  return jsonb_build_object(
    'ownerKind', p.owner_kind,
    'canOffer', p.owner_kind = 'composer' and p.owner_profile_id = auth.uid() and p.archived_at is null
                and p.demo_source_id is null and not p.public_demo
                and public.feature_released('project_transfer', auth.uid()),
    'pending', case when p.transfer_to is null then null else jsonb_build_object(
      'name', public.person_name(p.transfer_to),
      'offeredAt', p.transfer_offered_at,
      'mine', p.transfer_to = auth.uid(),
      'fromName', public.person_name(p.owner_profile_id)) end,
    -- Personnes à qui le proposer : membres actifs invités, sauf le propriétaire.
    'candidates', case when p.owner_kind = 'composer' and p.owner_profile_id = auth.uid() then (
      select coalesce(jsonb_agg(jsonb_build_object('profileId', m.profile_id, 'name', public.person_name(m.profile_id),
        'email', case when m.invited_by = auth.uid() and public.person_name(m.profile_id) is null then m.email end) order by lower(coalesce(public.person_name(m.profile_id), m.email))), '[]'::jsonb)
      from public.project_members m where m.project_id = p.id and m.status = 'active' and m.profile_id is not null
        and m.profile_id <> auth.uid()) else '[]'::jsonb end);
end;
$$;

-- get_project_content (reprise de 20261215020000_project_sfx_assets.sql)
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
    'openAnnotations', (select count(*) from public.project_annotations where project_id = p_project_id and resolved_at is null
      and (not private or author_id = auth.uid())),
    'autoSnapshot', (select auto_snapshot from public.projects where id = p_project_id)
  );
end;
$$;

-- list_project_activity (reprise de 20260928070000_projects_core.sql)
create or replace function public.list_project_activity(p_project_id uuid, p_limit int default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'payload', public.activity_payload(a.kind, a.payload, a.actor_id), 'createdAt', a.created_at,
      'actorName', public.person_name(a.actor_id), 'actorKind', public.person_kind(a.actor_id)) order by a.created_at desc), '[]'::jsonb)
    from (select * from public.project_activity where project_id = p_project_id order by created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) a);
end;
$$;

-- list_project_tasks (reprise de 20261104020000_project_tasks.sql)
create or replace function public.list_project_tasks(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_role text := public.assert_project_tasks_access(p_project_id);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'sectionId', t.section_id, 'title', t.title, 'notes', t.notes,
      'done', t.done, 'doneAt', t.done_at, 'doneByName', public.person_name(t.done_by),
      'assigneeId', t.assignee_id, 'assigneeName', public.person_name(t.assignee_id), 'assigneeKind', public.person_kind(t.assignee_id),
      'dueDate', t.due_date, 'link', case when t.link_type is null then null else jsonb_build_object('type', t.link_type, 'id', t.link_id, 'sub', t.link_sub) end,
      'position', t.position, 'authorName', public.person_name(t.created_by), 'authorKind', public.person_kind(t.created_by),
      'mine', t.created_by = auth.uid(), 'canDelete', t.created_by = auth.uid() or v_role = 'admin',
      'createdAt', t.created_at, 'updatedAt', t.updated_at)
      order by t.done, case when t.done then null else t.position end, t.done_at desc nulls last, t.created_at), '[]'::jsonb)
    from public.project_tasks t where t.project_id = p_project_id);
end;
$$;

-- my_project_updates (reprise de 20261104020000_project_tasks.sql)
create or replace function public.my_project_updates()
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
    select jsonb_build_object('projectId', p.id, 'title', p.title,
      'newMessages', (select count(*) from public.project_messages m where m.project_id = p.id and m.author_id is distinct from v_me and m.created_at > s.since),
      'lastMessage', (select jsonb_build_object('authorName', public.person_name(m.author_id), 'authorKind', public.person_kind(m.author_id), 'excerpt', left(m.body, 120), 'createdAt', m.created_at)
                        from public.project_messages m where m.project_id = p.id and m.author_id is distinct from v_me and m.created_at > s.since order by m.created_at desc limit 1),
      'changes', (select count(*) from public.project_activity a where a.project_id = p.id and a.actor_id is distinct from v_me and a.created_at > s.since),
      'lastChanges', (select coalesce(jsonb_agg(x order by x->>'createdAt' desc), '[]'::jsonb) from (
                        select jsonb_build_object('kind', a.kind, 'payload', public.activity_payload(a.kind, a.payload, a.actor_id), 'createdAt', a.created_at, 'actorName', public.person_name(a.actor_id), 'actorKind', public.person_kind(a.actor_id)) x
                        from public.project_activity a where a.project_id = p.id and a.actor_id is distinct from v_me and a.created_at > s.since
                        order by a.created_at desc limit 3) c),
      'addressedNotes', (select count(*) from public.project_notifications n where n.profile_id = v_me and n.project_id = p.id and n.read_at is null and n.kind = 'annotation'),
      'assignedTasks', (select count(*) from public.project_notifications n where n.profile_id = v_me and n.project_id = p.id and n.read_at is null and n.kind = 'task_assigned'),
      'latestAt', greatest(
        (select max(created_at) from public.project_messages m where m.project_id = p.id and m.author_id is distinct from v_me and m.created_at > s.since),
        (select max(created_at) from public.project_activity a where a.project_id = p.id and a.actor_id is distinct from v_me and a.created_at > s.since),
        (select max(created_at) from public.project_notifications n where n.profile_id = v_me and n.project_id = p.id and n.read_at is null))
    ) u
    from public.projects p
    cross join lateral (select coalesce((select last_seen_at from public.project_reads r where r.profile_id = v_me and r.project_id = p.id), p.created_at) as since) s
    where p.archived_at is null and public.project_role(p.id, v_me) is not null
  ) t where (u->>'newMessages')::int + (u->>'changes')::int + (u->>'addressedNotes')::int + (u->>'assignedTasks')::int > 0);
end;
$$;

-- my_section_updates (reprise de 20261011010000_section_chat_read_sequence.sql)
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
      'lastMessage', (select jsonb_build_object('authorName', public.person_name(m.author_id), 'authorKind', public.person_kind(m.author_id), 'excerpt', left(m.body, 120), 'createdAt', m.created_at)
                        from public.project_section_messages m where m.section_id = s.id and m.author_id is distinct from v_me and m.seq > f.last_read_seq order by m.seq desc limit 1),
      'latestAt', (select max(m.created_at) from public.project_section_messages m where m.section_id = s.id and m.author_id is distinct from v_me and m.seq > f.last_read_seq)) u
    from public.project_section_follows f
    join public.project_sections s on s.id = f.section_id
    join public.projects p on p.id = s.project_id
    cross join lateral (select count(*) as cnt from public.project_section_messages m where m.section_id = s.id and m.author_id is distinct from v_me and m.seq > f.last_read_seq) n
    where f.profile_id = v_me and n.cnt > 0 and p.archived_at is null
      and public.project_role(p.id, v_me) is not null
      and public.feature_released('projects', v_me) and public.feature_released('project_sections', v_me)
  ) t);
end;
$$;

-- my_projects_latest_messages (reprise de 20261116010000_studio_home.sql)
create or replace function public.my_projects_latest_messages()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x order by (x->>'lastAt') desc nulls last, (x->>'updatedAt') desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', p.id, 'title', p.title, 'role', public.project_role(p.id, auth.uid()), 'updatedAt', p.updated_at,
      'unread', (select count(*) from public.project_notifications n where n.project_id = p.id and n.profile_id = auth.uid() and n.read_at is null),
      'lastAt', m.created_at, 'lastBody', left(m.body, 200),
      'lastAuthor', public.person_name(m.author_id)
    ) x
    from public.projects p
    left join lateral (
      select pm.created_at, pm.body, pm.author_id from public.project_messages pm
      where pm.project_id = p.id order by pm.created_at desc limit 1
    ) m on true
    where auth.uid() is not null and p.archived_at is null
      and public.feature_released('projects', auth.uid()) and public.project_role(p.id, auth.uid()) is not null
  ) s;
$$;

-- list_project_messages (reprise de 20260928150000_project_chat_attachments.sql)
create or replace function public.list_project_messages(p_project_id uuid, p_before timestamptz default null, p_limit int default 50, p_query text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'createdAt', m.created_at, 'editedAt', m.edited_at,
      'authorId', m.author_id, 'authorName', public.person_name(m.author_id), 'authorKind', public.person_kind(m.author_id), 'mine', m.author_id = auth.uid(),
      'attachments', (select coalesce(jsonb_agg(jsonb_build_object('assetId', x.id, 'kind', x.kind, 'title', x.title, 'fileId', x.file_id,
          'fileName', f.original_name, 'mimeType', f.mime_type) order by ma.position), '[]'::jsonb)
        from public.project_message_assets ma join public.project_assets x on x.id = ma.asset_id
        left join public.project_files f on f.id = x.file_id where ma.message_id = m.id))
      order by m.created_at desc), '[]'::jsonb)
    from (select * from public.project_messages m
          where m.project_id = p_project_id
            and (p_before is null or m.created_at < p_before)
            and (coalesce(trim(p_query), '') = '' or m.search @@ websearch_to_tsquery('simple', p_query))
          order by m.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) m);
end;
$$;

-- list_section_messages (reprise de 20261007070000_section_chat_attachments.sql)
create or replace function public.list_section_messages(p_section_id uuid, p_before timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare r public.project_sections := public.project_section_row(p_section_id);
begin
  perform public.assert_project_sections_access(r.project_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'createdAt', m.created_at, 'authorId', m.author_id,
      'authorName', public.person_name(m.author_id), 'authorKind', public.person_kind(m.author_id), 'mine', m.author_id = auth.uid(),
      'attachments', (select coalesce(jsonb_agg(jsonb_build_object('assetId', x.id, 'kind', x.kind, 'title', x.title, 'fileId', x.file_id,
          'fileName', f.original_name, 'mimeType', f.mime_type) order by ma.position), '[]'::jsonb)
        from public.project_section_message_assets ma join public.project_assets x on x.id = ma.asset_id
        left join public.project_files f on f.id = x.file_id where ma.message_id = m.id)) order by m.created_at desc), '[]'::jsonb)
    from (select * from public.project_section_messages where section_id = p_section_id and (p_before is null or created_at < p_before) order by created_at desc limit 50) m);
end;
$$;

-- list_project_annotations (reprise de 20261211070000_project_track_notes.sql)
create or replace function public.list_project_annotations(p_project_id uuid, p_target_type text default null, p_target_id text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'targetType', a.target_type, 'targetId', a.target_id,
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

-- list_my_track_project_notes (reprise de 20261211070000_project_track_notes.sql)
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
       where public.project_role(a.project_id, v_me) is not null and public.project_track_notes_open(a.project_id)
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
   where public.project_role(a.project_id, v_me) is not null and public.project_track_notes_open(a.project_id)
     and (not a.private or a.author_id = v_me));
end;
$$;

-- list_project_snapshots (reprise de 20260928130000_project_assets.sql)
create or replace function public.list_project_snapshots(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'kind', s.kind, 'createdAt', s.created_at, 'count', jsonb_array_length(s.data),
      'authorName', public.person_name(s.created_by), 'authorKind', public.person_kind(s.created_by)) order by s.created_at desc), '[]'::jsonb)
    from public.project_snapshots s where s.project_id = p_project_id);
end;
$$;

-- my_project_invitations (reprise de 20260928070000_projects_core.sql)
create or replace function public.my_project_invitations()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'projectId', p.id, 'projectTitle', p.title, 'invitedAt', m.invited_at,
      'inviterName', public.person_name(m.invited_by)) order by m.invited_at desc), '[]'::jsonb)
  from public.project_members m join public.projects p on p.id = m.project_id
  where auth.uid() is not null and m.status = 'invited'
    and lower(m.email) = (select lower(email) from auth.users where id = auth.uid());
$$;

-- my_team (reprise de 20260928060000_studio_teams.sql)
create or replace function public.my_team()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (select public.account_studio_id(auth.uid()) as id)
  select case when s.id is null then null else jsonb_build_object(
    'studioId', s.id,
    'isOwner', sp.profile_id = auth.uid(),
    'owner', jsonb_build_object('name', public.person_name(sp.profile_id), 'kind', public.person_kind(sp.profile_id), 'me', sp.profile_id = auth.uid()),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', public.person_name(m.profile_id), 'kind', public.person_kind(m.profile_id),
        'email', case when sp.profile_id = auth.uid() and (m.status = 'invited' or public.person_name(m.profile_id) is null) then m.email end, 'status', m.status,
        'me', m.profile_id = auth.uid(), 'invitedAt', m.invited_at, 'joinedAt', m.joined_at) order by m.invited_at)
      from public.studio_members m where m.studio_id = s.id), '[]'::jsonb),
    'quota', (select e.amount from public.entitlement(sp.profile_id, 'team_members', false) e),
    'allowed', coalesce((select e.allowed from public.entitlement(auth.uid(), 'team_members', false) e), false)
  ) end
  from s left join public.studio_profiles sp on sp.id = s.id;
$$;

-- my_team_invitations (reprise de 20260929030000_studio_name.sql)
create or replace function public.my_team_invitations()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'studioId', m.studio_id, 'invitedAt', m.invited_at,
      'ownerName', public.person_name(sp.profile_id),
      'studioName', coalesce(sp.display_name, sp.billing_legal_name, public.person_name(sp.profile_id)))
    order by m.invited_at desc), '[]'::jsonb)
  from public.studio_members m join public.studio_profiles sp on sp.id = m.studio_id
  where auth.uid() is not null and m.status = 'invited'
    and lower(m.email) = (select lower(email) from auth.users where id = auth.uid());
$$;

-- my_team_purchases (reprise de 20260928060000_studio_teams.sql)
create or replace function public.my_team_purchases()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with team as (
    select a.profile_id from public.studio_accounts(public.account_studio_id(auth.uid())) a
    union select auth.uid()
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'purchaseId', pp.id, 'packId', pp.pack_id, 'purchasedAt', pp.purchased_at, 'pricePaid', pp.price_paid,
    'boughtByName', public.person_name(pp.studio_id), 'mine', pp.studio_id = auth.uid(),
    'pack', jsonb_build_object('id', pk.id, 'title', pk.title, 'illustration', pk.illustration)
  ) order by pp.purchased_at desc), '[]'::jsonb)
  from public.pack_purchases pp join public.packs pk on pk.id = pp.pack_id
  where auth.uid() is not null and pp.studio_id in (select profile_id from team);
$$;

-- my_credits (reprise de 20260928100000_billing_portal.sql)
create or replace function public.my_credits()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (select public.account_studio_id(auth.uid()) as id)
  select case when s.id is null then null else jsonb_build_object(
    'balance', public.studio_credit_balance(s.id),
    'monthly', (select e.amount from public.entitlement(auth.uid(), 'monthly_credits', false) e where e.allowed),
    'subscription', (select jsonb_build_object('status', sp.subscription_status, 'periodEnd', sp.subscription_period_end, 'plan', sp.plan,
                       'cancelAt', sp.subscription_cancel_at) from public.studio_profiles sp where sp.id = s.id),
    'history', coalesce((select jsonb_agg(jsonb_build_object('delta', l.delta, 'reason', l.reason, 'createdAt', l.created_at,
        'packTitle', (select title from public.packs where id = l.pack_id), 'actorName', public.person_name(l.actor_id))
        order by l.created_at desc) from (select * from public.studio_credit_ledger where studio_id = s.id order by created_at desc limit 50) l), '[]'::jsonb)
  ) end from s;
$$;

-- my_album_contributions (reprise de 20260929030000_studio_name.sql)
create or replace function public.my_album_contributions()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('albumId', a.id, 'title', a.title, 'illustration', a.illustration, 'buyable', a.buyable,
    'studioName', coalesce((select sp.display_name from public.studio_profiles sp where sp.profile_id = a.seller_id), public.person_name(a.seller_id)),
    'tracks', (select coalesce(jsonb_agg(jsonb_build_object('trackId', at.track_id, 'title', t.title, 'hasOfficial', (at.default_settings->>'kind') = 'layerpitch-take',
        'duration', (at.default_settings->>'duration')::numeric) order by at.position), '[]'::jsonb)
      from public.album_tracks at join public.tracks t on t.id = at.track_id
      where at.album_id = a.id and at.added_by = auth.uid() and at.removed_at is null)) order by a.updated_at desc), '[]'::jsonb)
  from public.album_contributors c join public.albums a on a.id = c.album_id
  where c.profile_id = auth.uid() and c.status = 'accepted';
$$;

-- my_album_invitations (reprise de 20260929030000_studio_name.sql)
create or replace function public.my_album_invitations()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'albumId', a.id, 'albumTitle', a.title, 'invitedAt', c.invited_at,
    'studioName', coalesce((select sp.display_name from public.studio_profiles sp where sp.profile_id = a.seller_id), public.person_name(a.seller_id))) order by c.invited_at desc), '[]'::jsonb)
  from public.album_contributors c join public.albums a on a.id = c.album_id
  where c.status = 'pending' and lower(c.email) = lower((select u.email from auth.users u where u.id = auth.uid()));
$$;

-- my_rights_invitations (reprise de 20260928040000_album_rights_holders.sql)
create or replace function public.my_rights_invitations()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id, 'albumId', a.id, 'albumTitle', a.title, 'albumIllustration', a.illustration,
    'sellerRole', a.seller_role,
    'sellerName', coalesce(
      (select nullif(ad.profile->>'title', '') from public.composer_profiles cp join public.ad_reels ad on ad.owner_id = cp.id
        where cp.profile_id = a.seller_id order by (ad.id = 'main') desc limit 1),
      public.person_name(a.seller_id)),
    'shareBps', h.share_bps, 'status', h.status, 'payoutRole', h.payout_role, 'invitedAt', h.invited_at
  ) order by h.invited_at desc), '[]'::jsonb)
  from public.album_rights_holders h join public.albums a on a.id = h.album_id
  where auth.uid() is not null
    and (h.holder_profile_id = auth.uid() or lower(h.holder_email) = (select lower(email) from auth.users where id = auth.uid()));
$$;

-- respond_project_transfer (reprise de 20261212010000_project_transfer_fixes.sql)
create or replace function public.respond_project_transfer(p_project_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  p record; v_me uuid := auth.uid(); v_studio uuid; v_ent record; v_count int; v_size bigint; v_limit bigint;
begin
  if v_me is null then raise exception 'Connexion requise'; end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.transfer_to is distinct from v_me then raise exception 'Aucun transfert ne t''est proposé pour ce Projet'; end if;
  if p.owner_kind <> 'composer' then raise exception 'Ce Projet appartient déjà à un studio'; end if;
  if p.demo_source_id is not null or p.public_demo then raise exception 'Le Projet de démonstration ne peut pas être transféré'; end if;
  if not coalesce(p_accept, false) then
    update public.projects set transfer_to = null, transfer_offered_at = null where id = p_project_id;
    insert into public.project_activity (project_id, actor_id, kind) values (p_project_id, v_me, 'transfer_declined');
    return null;
  end if;
  -- Le studio qui reçoit : celui dont le compte est propriétaire, créé s'il n'existe pas.
  v_studio := public.account_studio_id(v_me);
  if v_studio is null then
    insert into public.studio_profiles (profile_id) values (v_me) returning id into v_studio;
  elsif not exists (select 1 from public.studio_profiles sp where sp.id = v_studio and sp.profile_id = v_me) then
    raise exception 'Seul le propriétaire du studio peut recevoir un Projet';
  end if;
  perform pg_advisory_xact_lock(hashtext('storage-quota:studio:' || v_studio::text));
  -- Nombre de Projets du studio.
  select * into v_ent from public.entitlement(v_me, 'studio_projects', false);
  select count(*) into v_count from public.projects where owner_studio_id = v_studio and archived_at is null;
  if not coalesce(v_ent.allowed, false) then raise exception 'Le palier de ton studio ne comprend pas les Projets' using hint = 'plan'; end if;
  if v_ent.amount is not null and v_count >= v_ent.amount then
    raise exception 'Limite atteinte : % Projet(s) actif(s) pour le palier de ton studio', v_ent.amount::int using hint = 'quota';
  end if;
  -- Stockage : les fichiers du Projet passent sur le studio.
  select coalesce(sum(size_bytes), 0) into v_size from public.project_files where project_id = p_project_id;
  if v_size > 0 then
    select * into v_ent from public.entitlement(v_me, 'studio_storage_gb', false);
    if not coalesce(v_ent.allowed, false) or (v_ent.amount is not null and v_ent.amount = 0) then
      raise exception 'Le palier de ton studio ne comprend pas de stockage pour les fichiers de ce Projet' using hint = 'quota';
    end if;
    if v_ent.amount is not null and public.owner_storage_used('studio', v_studio) + v_size > v_ent.amount * 1073741824 then
      raise exception 'Pas assez de place dans le stockage de ton studio pour les fichiers de ce Projet' using hint = 'quota';
    end if;
    if public.feature_released('storage_cap', v_me) then
      v_limit := public.storage_limit_bytes(v_me, 'studio');
      if v_limit is not null and public.storage_total_used('studio', v_studio) + v_size > v_limit then
        raise exception 'Pas assez de place dans le stockage de ton studio pour les fichiers de ce Projet' using hint = 'quota';
      end if;
    end if;
  end if;
  -- Le compositeur qui donne le Projet en reste co-administrateur (décision du 11/12), de façon visible et retirable : former_owner_id.
  update public.projects set owner_kind = 'studio', owner_studio_id = v_studio, owner_profile_id = null, former_owner_id = p.owner_profile_id,
         transfer_to = null, transfer_offered_at = null, updated_at = now()
  where id = p_project_id;
  -- La personne qui reçoit est désormais propriétaire du studio : elle n'est plus aussi « membre invitée ».
  delete from public.project_members where project_id = p_project_id and profile_id = v_me;
  insert into public.project_activity (project_id, actor_id, kind, payload)
  values (p_project_id, v_me, 'project_transferred', jsonb_build_object('title',
    coalesce((select sp.display_name from public.studio_profiles sp where sp.id = v_studio), public.person_name(v_me))));
  return v_studio;
end;
$$;

-- add_project_annotation (reprise de 20261211070000_project_track_notes.sql)
create or replace function public.add_project_annotation(p_project_id uuid, p_target_type text, p_target_id text, p_at_seconds numeric, p_body text,
  p_addressee uuid default null, p_at_part text default null, p_private boolean default false, p_state jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid; v_ok boolean; v_private boolean := coalesce(p_private, false); v_open boolean; v_owner uuid; v_payload jsonb;
begin
  perform public.assert_project_role(p_project_id);
  if coalesce(trim(p_body), '') = '' then raise exception 'Annotation vide'; end if;
  if v_private and p_addressee is not null then raise exception 'Une note privée n''est adressée à personne'; end if;
  v_ok := case p_target_type
    when 'asset' then exists (select 1 from public.project_assets where id::text = p_target_id and project_id = p_project_id)
    when 'message' then exists (select 1 from public.project_messages where id::text = p_target_id and project_id = p_project_id)
    when 'project' then true
    else false end;
  if not v_ok then raise exception 'Cible introuvable dans ce Projet'; end if;
  if p_addressee is not null and public.project_role(p_project_id, p_addressee) is null then
    raise exception 'Le destinataire ne fait pas partie du Projet';
  end if;
  v_open := public.project_track_notes_open(p_project_id);
  -- Morceau LayerPitch visé : son propriétaire (profil). L'état du lecteur n'a de sens que pour un morceau.
  if p_target_type = 'asset' then
    select cp.profile_id into v_owner
      from public.project_assets x join public.tracks t on t.id = x.track_id join public.composer_profiles cp on cp.id = t.owner_id
     where x.id::text = p_target_id and x.project_id = p_project_id and x.kind = 'track';
  end if;
  if p_state is not null then
    if not v_open then raise exception 'Les notes de morceau ne sont pas encore ouvertes' using hint = 'locked'; end if;
    if p_target_type <> 'asset' or not exists (select 1 from public.project_assets where id::text = p_target_id and project_id = p_project_id and kind = 'track') then
      raise exception 'L''état du lecteur ne se garde que sur un morceau';
    end if;
    if jsonb_typeof(p_state) <> 'object' or length(p_state::text) > 8000 then raise exception 'État du lecteur invalide'; end if;
  end if;
  insert into public.project_annotations (project_id, author_id, addressee_id, target_type, target_id, at_seconds, at_part, body, private, state)
  values (p_project_id, auth.uid(), p_addressee, p_target_type, nullif(p_target_id, ''), p_at_seconds, nullif(trim(coalesce(p_at_part, '')), ''), trim(p_body), v_private, p_state)
  returning id into v_id;
  -- recap = true : l'e-mail part dans le récapitulatif groupé (claim_project_note_emails), pas tout de suite.
  v_payload := jsonb_build_object('annotationId', v_id, 'targetType', p_target_type, 'targetId', p_target_id,
    'atSeconds', p_at_seconds, 'atPart', p_at_part, 'excerpt', left(trim(p_body), 140), 'authorId', auth.uid(),
    'recap', v_open);
  -- Une note adressée prévient son destinataire (badge dans la page ; l'e-mail : immédiat par la page, ou récapitulatif).
  if p_addressee is not null and p_addressee <> auth.uid() then
    insert into public.project_notifications (profile_id, project_id, kind, payload) values (p_addressee, p_project_id, 'annotation', v_payload);
  end if;
  -- Note (non privée) sur un morceau : son propriétaire, membre du Projet, est prévenu aussi (une seule fois s'il est le destinataire).
  if v_open and not v_private and v_owner is not null and v_owner <> auth.uid() and v_owner is distinct from p_addressee
     and public.project_role(p_project_id, v_owner) is not null then
    insert into public.project_notifications (profile_id, project_id, kind, payload)
    values (v_owner, p_project_id, 'annotation', v_payload || jsonb_build_object('onYourTrack', true));
  end if;
  if not v_private then perform public.log_project_activity(p_project_id, 'annotation_added', jsonb_build_object('targetType', p_target_type)); end if;
  return v_id;
end;
$$;

-- notify_project_task_assignee (reprise de 20261104020000_project_tasks.sql)
create or replace function public.notify_project_task_assignee(p_task public.project_tasks)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_task.assignee_id is null or p_task.assignee_id = auth.uid() then return; end if;
  insert into public.project_notifications (profile_id, project_id, kind, payload)
  values (p_task.assignee_id, p_task.project_id, 'task_assigned', jsonb_build_object('taskId', p_task.id, 'title', p_task.title,
    'dueDate', p_task.due_date, 'authorId', auth.uid()));
end;
$$;

-- claim_due_project_note_emails (reprise de 20261212090000_project_note_digest.sql)
create or replace function public.claim_due_project_note_emails()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_result jsonb;
begin
  with due as (select * from public.project_note_digest_due()),
  taken as (
    update public.project_notifications n set emailed_at = now()
      from due d
     where n.profile_id = d.profile_id and n.project_id = d.project_id
       and n.kind = 'annotation' and n.read_at is null and n.emailed_at is null
       and coalesce((n.payload->>'recap')::boolean, false) and n.created_at > now() - interval '7 days'
    returning n.id, n.profile_id, n.project_id, n.payload, n.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('profileId', g.profile_id, 'lang', (select lang from public.profiles where id = g.profile_id),
      'projectId', g.project_id, 'projectTitle', (select title from public.projects where id = g.project_id), 'notices', g.notices)), '[]'::jsonb)
    into v_result
    from (select profile_id, project_id, jsonb_agg(jsonb_build_object('id', id, 'authorName', public.person_name((payload->>'authorId')::uuid), 'excerpt', payload->>'excerpt',
            'atSeconds', payload->'atSeconds', 'atPart', payload->>'atPart', 'onYourTrack', coalesce((payload->>'onYourTrack')::boolean, false))
            order by created_at) as notices
            from taken group by profile_id, project_id) g;
  return v_result;
end;
$$;

-- finalize_account_deletion_leftovers (reprise de 20261209080000_account_deletion_complete.sql)
create or replace function public.finalize_account_deletion_leftovers(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c uuid; v_email text;
begin
  select id into c from public.composer_profiles where profile_id = p_profile;
  -- L'adresse de connexion est encore là : la suppression de l'identité (suppression douce) vient après, côté Edge Function.
  select lower(trim(email)) into v_email from auth.users where id = p_profile;

  if c is not null then
    -- Fichiers déposés par l'assistant d'import et pas encore ajoutés : mis en file pour effacement (seau privé).
    insert into public.account_deletion_files (profile_id, bucket, prefix)
      select distinct p_profile, 'private', f->>'path'
      from public.pending_imports pi, jsonb_array_elements(pi.files) f
      where pi.composer_id = c and jsonb_typeof(pi.files) = 'array' and coalesce(f->>'path', '') <> '' and pi.files_deleted_at is null;
    delete from public.pending_imports where composer_id = c;
    delete from public.assistant_tokens where composer_id = c;
    delete from public.assistant_audit_log where composer_id = c;
    delete from public.adreel_sends where owner_id = c;
    delete from public.ad_reel_contacts where owner_id = c;
    delete from public.ad_reel_access_failures where owner_id = c;
    delete from public.composer_directory_tags where composer_id = c;
    -- Liens de relecture des morceaux (y compris les morceaux vendus, qui restent) : plus de lien public, plus de noms de relecteurs.
    -- Les commentaires, avis et échecs d'accès suivent par cascade.
    delete from public.review_links where track_id in (select id from public.tracks where owner_id = c);
    update public.composer_profiles set directory_photo_frame = null, directory_tags_saved = false where id = c;
  end if;
  update public.profiles set onboarding_profile = null, display_name = null, arrival_role = null, home_prefs = '{}'::jsonb where id = p_profile;

  -- I2 : la demande d'accès faite avec cette adresse, et les invitations envoyées à cette adresse (l'adresse n'a plus de raison d'être gardée).
  if v_email is not null and v_email <> '' then
    delete from public.invites where lower(trim(email)) = v_email;
    delete from public.access_requests where lower(trim(email)) = v_email;
  end if;
end;
$$;

-- ---- Données déjà enregistrées ----
-- Notifications : l'adresse de l'auteur y était copiée (lisible par son destinataire) ; on garde son identifiant.
update public.project_notifications n set payload = (n.payload - 'authorEmail')
    || jsonb_strip_nulls(jsonb_build_object('authorId', (select u.id from auth.users u where lower(u.email) = lower(n.payload->>'authorEmail') limit 1)))
  where n.payload ? 'authorEmail';
-- Tâches créées depuis un message : signature « — adresse » ajoutée en fin de notes.
update public.project_tasks t set notes = regexp_replace(t.notes, E'\n— [^[:space:]@]+@[^[:space:]@]+$', '')
  where t.notes ~ E'\n— [^[:space:]@]+@[^[:space:]@]+$'
    and exists (select 1 from auth.users u where lower(u.email) = lower(substring(t.notes from E'\n— ([^[:space:]@]+@[^[:space:]@]+)$')));
-- Journal : un Projet transféré à un studio sans nom gardait l'adresse de la personne qui l'a reçu.
update public.project_activity set payload = payload - 'title' where kind = 'project_transferred' and payload->>'title' like '%@%';
