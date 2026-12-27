-- Ajouts de fichiers dans un Projet : e-mail RÉCAPITULATIF aux autres membres (lot 10 des retours d'Alexandre, 18/12).
-- Avant : un ajout (fichier, lien, note, image, vidéo, Sfx) n'apparaissait que dans la cloche, au rechargement de la page ;
-- aucun e-mail. Maintenant, aux mêmes heures que les notes de morceau (8 h et 13 h, heure de Paris) :
--   * chaque membre actif reçoit UN seul e-mail par Projet qui regroupe tous les ajouts des AUTRES depuis son dernier récapitulatif ;
--   * jamais pour ses propres ajouts ; rien de neuf, aucun e-mail ;
--   * un ajout déjà vu dans le Projet (visite postérieure) ne part pas ; au plus 7 jours en arrière ;
--   * feu vert project_asset_digest (fermé) : seuls les admins reçoivent ce récapitulatif tant qu'il est fermé.
-- Source : le journal project_activity (kind 'asset_added'), sans nouvelle file ; un repère par personne et par Projet
-- (project_asset_digest_sent) dit jusqu'où on a déjà envoyé. La tâche project-notes-digest (toutes les heures) sert aux deux.

insert into public.feature_flags (key, description) values
  ('project_asset_digest', 'E-mail récapitulatif des ajouts de fichiers dans un Projet (18/12) — 8 h et 13 h, un e-mail par personne et par Projet ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

create table if not exists public.project_asset_digest_sent (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  sent_through timestamptz not null,
  primary key (profile_id, project_id)
);
alter table public.project_asset_digest_sent enable row level security;

-- Ajouts à signaler : une ligne par membre et par ajout.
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
    join public.projects pr on pr.id = m.project_id and pr.archived_at is null
    join public.project_activity a on a.project_id = m.project_id and a.kind = 'asset_added'
    left join public.project_reads r on r.profile_id = m.profile_id and r.project_id = m.project_id
    left join public.project_asset_digest_sent s on s.profile_id = m.profile_id and s.project_id = m.project_id
   where a.actor_id is distinct from m.profile_id
     and a.created_at > greatest(now() - interval '7 days', coalesce(r.last_seen_at, '-infinity'), coalesce(s.sent_through, '-infinity'))
     and public.project_role(m.project_id, m.profile_id) is not null
     and public.feature_released('project_asset_digest', m.profile_id);
$$;

-- Prend (avance le repère) tout ce qui est dû et le renvoie groupé : un élément par destinataire et par Projet.
create or replace function public.claim_due_project_asset_emails()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_result jsonb; v_now timestamptz := now();
begin
  -- Une seule instruction : « since » (ancien repère) est lu avant que le repère avance.
  with taken as (
    select i.profile_id, i.project_id,
           (select s.sent_through from public.project_asset_digest_sent s where s.profile_id = i.profile_id and s.project_id = i.project_id) as since,
           jsonb_agg(jsonb_build_object('authorName', public.person_name(i.actor_id), 'kind', i.kind, 'title', i.title) order by i.created_at) as items
      from public.project_asset_digest_items() i
     where i.created_at <= v_now
     group by i.profile_id, i.project_id
  ), moved as (
    insert into public.project_asset_digest_sent (profile_id, project_id, sent_through)
      select profile_id, project_id, v_now from taken
    on conflict (profile_id, project_id) do update set sent_through = excluded.sent_through
    returning profile_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('profileId', t.profile_id, 'lang', (select lang from public.profiles where id = t.profile_id),
      'projectId', t.project_id, 'projectTitle', (select title from public.projects where id = t.project_id), 'since', t.since, 'items', t.items)), '[]'::jsonb)
    into v_result from taken t;
  return v_result;
end;
$$;

-- Échec d'envoi : le repère revient en arrière, les ajouts repartent au prochain passage.
create or replace function public.release_project_asset_email(p_profile uuid, p_project uuid, p_since timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_since is null then
    delete from public.project_asset_digest_sent where profile_id = p_profile and project_id = p_project;
  else
    update public.project_asset_digest_sent set sent_through = p_since where profile_id = p_profile and project_id = p_project;
  end if;
end;
$$;

-- La tâche horaire sert maintenant aux notes ET aux ajouts.
create or replace function public.project_note_digest_tick()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.project_note_digest_hour(now()) then return; end if;
  if not exists (select 1 from public.project_note_digest_due()) and not exists (select 1 from public.project_asset_digest_items()) then return; end if;
  perform net.http_post(
    url := 'https://ypygllyjfynrnvapufow.supabase.co/functions/v1/project-notify',
    body := jsonb_build_object('action', 'recap-due'),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'), ''),
      'x-cron-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'), '')),
    timeout_milliseconds := 30000);
end;
$$;

revoke all on function public.project_asset_digest_items(), public.claim_due_project_asset_emails(), public.release_project_asset_email(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_due_project_asset_emails(), public.release_project_asset_email(uuid, uuid, timestamptz) to service_role;
revoke all on function public.project_note_digest_tick() from public, anon, authenticated;

-- Cloche : un dépôt groupé tient en une ligne (« 12 ajouts de fichiers »). my_project_updates reprise de 20261217030000_display_names.sql,
-- avec en plus addedAssets = nombre d'ajouts des autres depuis ta dernière visite (le détail des 3 dernières modifications ne suffit pas à compter).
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
      'addedAssets', (select count(*) from public.project_activity a where a.project_id = p.id and a.kind = 'asset_added' and a.actor_id is distinct from v_me and a.created_at > s.since),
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

revoke execute on function public.my_project_updates() from public, anon;
grant execute on function public.my_project_updates() to authenticated;
