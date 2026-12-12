-- LayerPitch — notes de morceau entre membres d'un Projet (11/12, cadrage layerpitch-docs/2026-12-11-notes-morceau-projet-cadrage.md).
--
-- Les notes du Projet (project_annotations, bouton « Notes » de chaque morceau) reçoivent ce que fait la relecture client d'un
-- morceau (migration 20261123010000) :
--   * l'ÉTAT DU LECTEUR (wrapper.lpReview.state() : instant, boucle/section, intensité, couches, événements…) est gardé avec la
--     note (colonne state), et « Écouter dans cet état » le remet en place (wrapper.lpReview.apply) ;
--   * le PROPRIÉTAIRE DU MORCEAU, s'il est membre du Projet, est prévenu par la cloche de chaque note sur son morceau ;
--   * il voit ces notes aussi dans son Backstage, sur la fiche du morceau, rangées par Projet (list_my_track_project_notes) ;
--   * e-mail RÉCAPITULATIF groupé au lieu d'un e-mail par note (claim_project_note_emails, fonction project-notify, action
--     « recap ») : un e-mail au plus toutes les 10 minutes par personne et par Projet, le reste part quand l'auteur quitte la page ;
--     une note déjà vue (Projet ouvert) ne part jamais par e-mail.
-- Pas de fusion avec review_comments : les règles d'accès restent celles du Projet (membres, destinataire, réglée, privée).
--
-- Feu vert « project_track_notes », admin seulement jusqu'au feu vert. Dans un Projet, il suit aussi le CRÉATEUR du Projet (même
-- règle que project_feature_released de la branche « parcours invité », 11/12) : un invité du Projet d'un admin voit la fonction.
-- Feu vert fermé : tout se comporte comme avant (note sans état, e-mail immédiat d'une note adressée).

insert into public.feature_flags (key, description) values
  ('project_track_notes', 'Notes de morceau dans un Projet (11/12) — état du lecteur gardé et remis en place, propriétaire du morceau prévenu, notes visibles dans le Backstage, e-mail récapitulatif ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

alter table public.project_annotations add column if not exists state jsonb
  check (state is null or (jsonb_typeof(state) = 'object' and length(state::text) <= 8000));
alter table public.project_notifications add column if not exists emailed_at timestamptz;
create index if not exists project_notifications_recap_idx on public.project_notifications (project_id, profile_id)
  where emailed_at is null and read_at is null;

-- Ouvert pour l'appelant OU pour le créateur du Projet.
create or replace function public.project_track_notes_open(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.feature_released('project_track_notes', auth.uid())
      or coalesce((select public.feature_released('project_track_notes', p.created_by) from public.projects p where p.id = p_project_id), false);
$$;
revoke execute on function public.project_track_notes_open(uuid) from public, anon;
grant execute on function public.project_track_notes_open(uuid) to authenticated;

-- add_project_annotation : repris de 20260928180000_project_private_notes.sql ; ajoute p_state et la notification du propriétaire.
drop function if exists public.add_project_annotation(uuid, text, text, numeric, text, uuid, text, boolean);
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
    'atSeconds', p_at_seconds, 'atPart', p_at_part, 'excerpt', left(trim(p_body), 140), 'authorEmail', (select email from auth.users where id = auth.uid()),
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
revoke execute on function public.add_project_annotation(uuid, text, text, numeric, text, uuid, text, boolean, jsonb) from public, anon;
grant execute on function public.add_project_annotation(uuid, text, text, numeric, text, uuid, text, boolean, jsonb) to authenticated;

-- list_project_annotations : repris de 20260928180000_project_private_notes.sql ; ajoute l'état du lecteur.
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
      'authorEmail', (select u.email from auth.users u where u.id = a.author_id), 'mine', a.author_id = auth.uid(), 'private', a.private,
      'addresseeId', a.addressee_id, 'addresseeEmail', (select u.email from auth.users u where u.id = a.addressee_id))
      order by a.at_seconds nulls last, a.created_at), '[]'::jsonb)
    from public.project_annotations a
    where a.project_id = p_project_id
      and (not a.private or a.author_id = auth.uid())
      and (p_target_type is null or a.target_type = p_target_type)
      and (p_target_id is null or a.target_id = p_target_id));
end;
$$;

-- Backstage : les notes laissées dans les Projets sur MES morceaux, dans les Projets dont je suis encore membre et où la
-- fonction est ouverte. Sans les notes privées des autres. Rangement par Projet côté page.
--   p_track_id null : résumé pour toute la bibliothèque { idDuMorceau: { total, open } } (bouton de la fiche) ;
--   sinon : la liste des notes de ce morceau.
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
      'authorEmail', (select u.email from auth.users u where u.id = a.author_id), 'mine', a.author_id = v_me, 'private', a.private,
      'addresseeEmail', (select u.email from auth.users u where u.id = a.addressee_id))
      order by p.title, a.created_at desc), '[]'::jsonb)
    from public.project_annotations a
    join public.project_assets x on a.target_type = 'asset' and x.id::text = a.target_id and x.kind = 'track' and x.track_id = p_track_id
    join public.projects p on p.id = a.project_id
   where public.project_role(a.project_id, v_me) is not null and public.project_track_notes_open(a.project_id)
     and (not a.private or a.author_id = v_me));
end;
$$;
revoke execute on function public.list_my_track_project_notes(text) from public, anon;
grant execute on function public.list_my_track_project_notes(text) to authenticated;

-- E-mail récapitulatif (fonction project-notify, action « recap », appelée par la page de l'auteur juste après une note et quand il
-- la quitte). Pour ce Projet : les notes non lues et pas encore envoyées, groupées par destinataire ; un destinataire qui a reçu
-- un e-mail de ce Projet il y a moins de 10 minutes attend, sauf au départ de l'auteur (p_leaving). p_caller doit être membre.
create or replace function public.claim_project_note_emails(p_project_id uuid, p_caller uuid, p_leaving boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_result jsonb;
begin
  if p_caller is null or public.project_role(p_project_id, p_caller) is null then return '[]'::jsonb; end if;
  with eligible as (
    select distinct n.profile_id from public.project_notifications n
     where n.project_id = p_project_id and n.kind = 'annotation' and n.read_at is null and n.emailed_at is null
       and coalesce((n.payload->>'recap')::boolean, false) and n.created_at > now() - interval '7 days'
       and (coalesce(p_leaving, false) or not exists (
         select 1 from public.project_notifications m where m.project_id = p_project_id and m.profile_id = n.profile_id
            and m.emailed_at > now() - interval '10 minutes'))
  ), taken as (
    update public.project_notifications n set emailed_at = now()
     where n.project_id = p_project_id and n.kind = 'annotation' and n.read_at is null and n.emailed_at is null
       and coalesce((n.payload->>'recap')::boolean, false) and n.created_at > now() - interval '7 days'
       and n.profile_id in (select profile_id from eligible)
    returning n.id, n.profile_id, n.payload, n.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('profileId', g.profile_id, 'lang', (select lang from public.profiles where id = g.profile_id),
      'projectId', p_project_id, 'projectTitle', (select title from public.projects where id = p_project_id), 'notices', g.notices)), '[]'::jsonb)
    into v_result
    from (select profile_id, jsonb_agg(jsonb_build_object('id', id, 'authorEmail', payload->>'authorEmail', 'excerpt', payload->>'excerpt',
            'atSeconds', payload->'atSeconds', 'atPart', payload->>'atPart', 'onYourTrack', coalesce((payload->>'onYourTrack')::boolean, false))
            order by created_at) as notices
            from taken group by profile_id) g;
  return v_result;
end;
$$;
create or replace function public.release_project_note_emails(p_ids bigint[])
returns void
language sql
security definer
set search_path = public
as $$
  update public.project_notifications set emailed_at = null where id = any(p_ids);
$$;
revoke all on function public.claim_project_note_emails(uuid, uuid, boolean), public.release_project_note_emails(bigint[]) from public, anon, authenticated;
grant execute on function public.claim_project_note_emails(uuid, uuid, boolean), public.release_project_note_emails(bigint[]) to service_role;
