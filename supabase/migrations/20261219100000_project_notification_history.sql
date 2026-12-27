-- LayerPitch — historique des notifications de Projet (19/12).
--
-- Retour de Jules-Antoine : la notification « Alexandre a créé un dossier » disparaît dès qu'on ouvre le Projet (elle se calcule
-- depuis project_reads.last_seen_at) et on ne peut plus la reconsulter. Solution A (validée) : aucune nouvelle table ; la cloche
-- relit le journal d'activité et les messages DÉJÀ conservés, pour ce qui est antérieur à la dernière visite, sur 30 jours.
--
-- my_project_history() : les 40 derniers événements des autres membres (activité du Projet + messages) des 30 derniers jours,
-- déjà « vus » (created_at <= dernière visite) ; ce qui est encore nouveau reste dans my_project_updates. Une ligne par événement :
--   { projectId, title, source: 'activity'|'message', kind, payload, createdAt, actorName, excerpt }
-- Feu vert « project_notification_history » : fermé = liste vide (admin seulement jusqu'au feu vert).
-- Aucune écriture ; rien d'autre ne change.

insert into public.feature_flags (key, description) values
  ('project_notification_history', 'Cloche : liste « Déjà vues » (30 jours) des notifications de Projet, relue dans le journal d''activité (19/12) ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

create or replace function public.my_project_history()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null or not public.feature_released('project_notification_history', v_me) then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(h order by h->>'createdAt' desc), '[]'::jsonb) from (
    select h from (
      select jsonb_build_object('projectId', p.id, 'title', p.title, 'source', 'activity', 'kind', a.kind,
               'payload', public.activity_payload(a.kind, a.payload, a.actor_id), 'createdAt', a.created_at,
               'actorName', public.person_name(a.actor_id), 'excerpt', null) as h, a.created_at as at
        from public.projects p
        cross join lateral (select coalesce((select last_seen_at from public.project_reads r where r.profile_id = v_me and r.project_id = p.id), p.created_at) as since) s
        join public.project_activity a on a.project_id = p.id
       where p.archived_at is null and public.project_role(p.id, v_me) is not null
         and a.actor_id is distinct from v_me and a.created_at <= s.since and a.created_at > now() - interval '30 days'
      union all
      select jsonb_build_object('projectId', p.id, 'title', p.title, 'source', 'message', 'kind', 'message', 'payload', null,
               'createdAt', m.created_at, 'actorName', public.person_name(m.author_id), 'excerpt', left(m.body, 120)) as h, m.created_at as at
        from public.projects p
        cross join lateral (select coalesce((select last_seen_at from public.project_reads r where r.profile_id = v_me and r.project_id = p.id), p.created_at) as since) s
        join public.project_messages m on m.project_id = p.id
       where p.archived_at is null and public.project_role(p.id, v_me) is not null
         and m.author_id is distinct from v_me and m.created_at <= s.since and m.created_at > now() - interval '30 days'
    ) x order by at desc limit 40
  ) y);
end;
$$;

revoke execute on function public.my_project_history() from public, anon;
grant execute on function public.my_project_history() to authenticated;
