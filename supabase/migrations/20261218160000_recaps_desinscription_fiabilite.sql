-- Lot R2 (relecture du 18/12, points 4, 5, 6 et mineurs e-mail) : récapitulatifs par e-mail.
--
--  1. NOTE SUPPRIMÉE : delete_project_annotation ne touchait pas à la cloche, et l'e-mail partait quand même pour une note qui
--     n'existait plus. Un déclencheur supprime désormais les lignes de cloche de toute note qui disparaît (suppression directe,
--     réponses supprimées avec leur note de tête, Projet supprimé) ; les récapitulatifs vérifient en plus l'existence de la note
--     au moment de l'envoi ; les lignes déjà orphelines sont nettoyées.
--  2. DÉSINSCRIPTION : profiles.recap_emails (oui par défaut), UN réglage par personne pour tous les Projets, lu à chaque envoi,
--     modifiable dans Mon compte (get/set_my_recap_emails) ou par le lien « ne plus recevoir » de l'e-mail (Edge Function
--     recap-unsubscribe, apply_recap_emails). Ne concerne pas les e-mails d'invitation. La cloche continue de tout recevoir.
--     Réactiver ne renvoie pas l'arriéré : seul ce qui arrive ensuite part.
--  3. ENVOI FIABLE : on ne marque plus tout le monde d'un coup. list_due_* dit qui est dû ; claim_project_note_email /
--     claim_project_asset_email prennent UN destinataire, juste avant SON envoi. Une interruption laisse les suivants intacts.
--     Les anciennes claim_due_* restent (même nom, même forme) le temps du déploiement de la fonction, et passent par les nouvelles.
--  4. Mineur : une réponse de l'auteur sur sa propre note de tête prévient les autres participants du fil (avant : personne).
-- Rejouable : create or replace / if not exists.

-- ---- 2. Le réglage ----
alter table public.profiles add column if not exists recap_emails boolean not null default true;
comment on column public.profiles.recap_emails is 'false = ne reçoit plus les e-mails RÉCAPITULATIFS des Projets (notes, ajouts). Un réglage par personne, pour tous les Projets (Mon compte ou lien dans l''e-mail). Les e-mails d''invitation ne sont pas concernés.';

-- Appliqué par la page du compte ou par le lien de l'e-mail (service_role seulement : la fonction vérifie la signature du lien).
-- Réactiver : ce qui s'est accumulé pendant la pause ne repart pas (notes marquées envoyées, repères des ajouts avancés).
create or replace function public.apply_recap_emails(p_profile uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_was boolean;
begin
  select recap_emails into v_was from public.profiles where id = p_profile;
  if not found then return; end if;
  update public.profiles set recap_emails = p_enabled where id = p_profile and recap_emails is distinct from p_enabled;
  if p_enabled and v_was is false then
    update public.project_notifications set emailed_at = now()
     where profile_id = p_profile and kind = 'annotation' and emailed_at is null;
    insert into public.project_asset_digest_sent (profile_id, project_id, sent_through)
      select p_profile, m.project_id, now()
        from (select p.id as project_id from public.projects p where p.created_by = p_profile
              union select pm.project_id from public.project_members pm where pm.profile_id = p_profile and pm.status = 'active') m
    on conflict (profile_id, project_id) do update set sent_through = excluded.sent_through;
  end if;
end;
$$;
revoke all on function public.apply_recap_emails(uuid, boolean) from public, anon, authenticated;
grant execute on function public.apply_recap_emails(uuid, boolean) to service_role;

create or replace function public.get_my_recap_emails()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.recap_emails from public.profiles p where p.id = auth.uid()), true);
$$;
create or replace function public.set_my_recap_emails(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  perform public.apply_recap_emails(auth.uid(), coalesce(p_enabled, true));
end;
$$;
revoke all on function public.get_my_recap_emails(), public.set_my_recap_emails(boolean) from public, anon;
grant execute on function public.get_my_recap_emails(), public.set_my_recap_emails(boolean) to authenticated;

-- ---- 1. Note supprimée : la cloche suit ----
create index if not exists project_notifications_annotation_idx on public.project_notifications ((payload->>'annotationId')) where kind = 'annotation';

create or replace function public.purge_annotation_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.project_notifications where kind = 'annotation' and payload->>'annotationId' = old.id::text;
  return old;
end;
$$;
drop trigger if exists project_annotations_purge_notifications on public.project_annotations;
create trigger project_annotations_purge_notifications after delete on public.project_annotations
  for each row execute function public.purge_annotation_notifications();

-- Lignes déjà orphelines (notes supprimées avant ce correctif).
delete from public.project_notifications n
 where n.kind = 'annotation' and n.payload ? 'annotationId'
   and not exists (select 1 from public.project_annotations a where a.id::text = n.payload->>'annotationId');

-- ---- 3. Qui est dû (sans rien marquer) ----
create or replace function public.project_note_digest_due()
returns table (profile_id uuid, project_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select n.profile_id, n.project_id
    from public.project_notifications n
    join public.profiles pr on pr.id = n.profile_id and pr.recap_emails
   where n.kind = 'annotation' and n.read_at is null and n.emailed_at is null
     and coalesce((n.payload->>'recap')::boolean, false) and n.created_at > now() - interval '7 days'
     and exists (select 1 from public.project_annotations a where a.id::text = n.payload->>'annotationId')
     and public.project_role(n.project_id, n.profile_id) is not null
   group by n.profile_id, n.project_id;
$$;

create or replace function public.project_asset_digest_items()
returns table (profile_id uuid, project_id uuid, activity_id bigint, actor_id uuid, kind text, title text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select m.profile_id, a.project_id, a.id, a.actor_id, a.payload->>'kind', a.payload->>'title', a.created_at
    from (select p.id as project_id, p.created_by as profile_id from public.projects p
          union select pm.project_id, pm.profile_id from public.project_members pm where pm.status = 'active' and pm.profile_id is not null) m
    join public.profiles pr on pr.id = m.profile_id and pr.recap_emails
    join public.projects prj on prj.id = m.project_id and prj.archived_at is null
    join public.project_activity a on a.project_id = m.project_id and a.kind = 'asset_added'
    left join public.project_reads r on r.profile_id = m.profile_id and r.project_id = m.project_id
    left join public.project_asset_digest_sent s on s.profile_id = m.profile_id and s.project_id = m.project_id
   where a.actor_id is distinct from m.profile_id
     and a.created_at > greatest(now() - interval '7 days', coalesce(r.last_seen_at, '-infinity'), coalesce(s.sent_through, '-infinity'))
     and public.project_role(m.project_id, m.profile_id) is not null
     and public.feature_released('project_asset_digest', m.profile_id);
$$;

create or replace function public.list_due_project_note_emails()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('profileId', d.profile_id, 'projectId', d.project_id)), '[]'::jsonb) from public.project_note_digest_due() d;
$$;
create or replace function public.list_due_project_asset_emails()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('profileId', x.profile_id, 'projectId', x.project_id)), '[]'::jsonb)
    from (select distinct i.profile_id, i.project_id from public.project_asset_digest_items() i) x;
$$;

-- ---- 3. Un destinataire à la fois : marqué juste avant SON envoi ----
create or replace function public.claim_project_note_email(p_profile uuid, p_project uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_result jsonb;
begin
  with taken as (
    update public.project_notifications n set emailed_at = now()
     where n.profile_id = p_profile and n.project_id = p_project
       and n.kind = 'annotation' and n.read_at is null and n.emailed_at is null
       and coalesce((n.payload->>'recap')::boolean, false) and n.created_at > now() - interval '7 days'
       and exists (select 1 from public.project_annotations a where a.id::text = n.payload->>'annotationId')
       and exists (select 1 from public.profiles pr where pr.id = p_profile and pr.recap_emails)
       and public.project_role(p_project, p_profile) is not null
    returning n.id, n.payload, n.created_at
  )
  select jsonb_build_object('profileId', p_profile, 'lang', (select lang from public.profiles where id = p_profile),
      'projectId', p_project, 'projectTitle', (select title from public.projects where id = p_project),
      'notices', jsonb_agg(jsonb_build_object('id', t.id, 'authorName', public.person_name((t.payload->>'authorId')::uuid), 'excerpt', t.payload->>'excerpt',
        'atSeconds', t.payload->'atSeconds', 'atPart', t.payload->>'atPart', 'onYourTrack', coalesce((t.payload->>'onYourTrack')::boolean, false))
        order by t.created_at))
    into v_result
    from taken t
   having count(*) > 0;
  return v_result;
end;
$$;

create or replace function public.claim_project_asset_email(p_profile uuid, p_project uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_now timestamptz := now(); v_since timestamptz; v_items jsonb;
begin
  -- Deux passages en même temps (cron + appel manuel) ne prennent pas deux fois les mêmes ajouts.
  perform pg_advisory_xact_lock(hashtext(p_profile::text || p_project::text));
  select jsonb_agg(jsonb_build_object('authorName', public.person_name(i.actor_id), 'kind', i.kind, 'title', i.title) order by i.created_at)
    into v_items
    from public.project_asset_digest_items() i
   where i.profile_id = p_profile and i.project_id = p_project and i.created_at <= v_now;
  if v_items is null then return null; end if;
  select s.sent_through into v_since from public.project_asset_digest_sent s where s.profile_id = p_profile and s.project_id = p_project;
  insert into public.project_asset_digest_sent (profile_id, project_id, sent_through) values (p_profile, p_project, v_now)
  on conflict (profile_id, project_id) do update set sent_through = excluded.sent_through;
  return jsonb_build_object('profileId', p_profile, 'lang', (select lang from public.profiles where id = p_profile),
    'projectId', p_project, 'projectTitle', (select title from public.projects where id = p_project),
    'since', v_since, 'through', v_now, 'items', v_items);
end;
$$;

-- Anciennes entrées (fonction déployée avant cette migration, ou appel manuel) : mêmes noms, même forme, mais via les nouvelles.
create or replace function public.claim_due_project_note_emails()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(c), '[]'::jsonb)
    from (select public.claim_project_note_email(d.profile_id, d.project_id) as c from public.project_note_digest_due() d) x
   where c is not null;
$$;
create or replace function public.claim_due_project_asset_emails()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(c), '[]'::jsonb)
    from (select public.claim_project_asset_email(d.profile_id, d.project_id) as c
            from (select distinct i.profile_id, i.project_id from public.project_asset_digest_items() i) d) x
   where c is not null;
$$;

revoke all on function public.project_note_digest_due(), public.project_asset_digest_items(), public.list_due_project_note_emails(), public.list_due_project_asset_emails(),
  public.claim_project_note_email(uuid, uuid), public.claim_project_asset_email(uuid, uuid), public.claim_due_project_note_emails(), public.claim_due_project_asset_emails(),
  public.purge_annotation_notifications() from public, anon, authenticated;
grant execute on function public.list_due_project_note_emails(), public.list_due_project_asset_emails(),
  public.claim_project_note_email(uuid, uuid), public.claim_project_asset_email(uuid, uuid), public.claim_due_project_note_emails(), public.claim_due_project_asset_emails() to service_role;

-- ---- 4. Réponse de l'auteur sur sa propre note de tête : les autres participants du fil sont prévenus ----
-- Participants = l'auteur de la note de tête + les auteurs des réponses déjà là, sauf moi, encore membres du Projet. Une note privée ne prévient personne.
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
  if not r.private then
    insert into public.project_notifications (profile_id, project_id, kind, payload)
    select u.pid, r.project_id, 'annotation', jsonb_build_object('annotationId', v_id, 'targetType', r.target_type, 'targetId', r.target_id,
        'excerpt', left(trim(p_body), 140), 'authorId', auth.uid(), 'reply', true, 'recap', true)
      from (select r.author_id as pid union select a.author_id from public.project_annotations a where a.parent_id = p_parent_id) u
     where u.pid is not null and u.pid <> auth.uid() and public.project_role(r.project_id, u.pid) is not null;
    perform public.log_project_activity(r.project_id, 'annotation_added', jsonb_build_object('targetType', r.target_type, 'reply', true));
  end if;
  return v_id;
end;
$$;
revoke execute on function public.add_project_reply(uuid, text) from public, anon;
grant execute on function public.add_project_reply(uuid, text) to authenticated;
