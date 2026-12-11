-- LayerPitch — accès des invités aux Projets (11/12).
-- Une personne invitée dans un Projet (membre actif, ou équipe d'un studio propriétaire) doit entrer dans ce Projet et le
-- retrouver même quand le feu vert « projects » est fermé pour son compte : accès (assert_project_role), liste « Projets », dernières discussions de l'Accueil,
-- messages de section non lus, et entrée de menu. Créer un Projet reste derrière le feu vert (create_project inchangé).
-- Inviter (invite_project_member) reste réservé à un ADMINISTRATEUR du Projet, et suit la même règle d'entrée : il est
-- possible dès que le Projet est ouvert (feu vert ouvert pour l'admin OU pour le créateur). Choix assumé : un studio qui
-- a reçu le Projet par transfert peut y inviter son équipe, même si le feu vert est fermé pour son compte. Un simple
-- invité (membre) ne peut jamais inviter. Les invités ne paient jamais (cadrage 11/09).
--
-- Côté pages : my_feature_flags renvoie une ligne de plus, « project_member » (pas un vrai feu vert, released = false),
-- vraie quand le compte a accès à au moins un Projet créé par quelqu'un d'autre (invité, équipe d'un studio propriétaire).


-- Entrer dans un Projet : jusqu'ici, le feu vert fermé refusait TOUT le monde sauf l'admin LayerPitch, invités compris
-- (« Les Projets ne sont pas encore ouverts »). Règle désormais : on entre si le feu vert est ouvert pour soi OU pour la
-- personne qui a créé le Projet. Un Projet créé par un compte autorisé est donc ouvert à tous ceux qu'il y fait entrer
-- (invités, équipe du studio, studio qui le reçoit par transfert) ; un compte non autorisé ne peut toujours pas en créer.
create or replace function public.project_open_for(p_project_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.feature_released('projects', p_profile_id)
      or coalesce((select public.feature_released('projects', p.created_by) from public.projects p where p.id = p_project_id), false);
$$;
revoke execute on function public.project_open_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.project_open_for(uuid, uuid) to service_role;

create or replace function public.assert_project_role(p_project_id uuid, p_admin boolean default false)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_role text := public.project_role(p_project_id, auth.uid());
begin
  if v_role is null then raise exception 'Projet introuvable'; end if;
  if p_admin and v_role <> 'admin' then raise exception 'Réservé à l''administrateur du Projet'; end if;
  if not public.project_open_for(p_project_id, auth.uid()) then
    raise exception 'Les Projets ne sont pas encore ouverts';
  end if;
  return v_role;
end;
$$;
revoke execute on function public.assert_project_role(uuid, boolean) from public, anon, authenticated;
grant execute on function public.assert_project_role(uuid, boolean) to service_role;

-- Un Projet est visible dans les listes du compte s'il y a un rôle et peut y entrer (même règle que assert_project_role).
create or replace function public.project_listed_for(p_project_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.project_role(p_project_id, p_profile_id) is not null and public.project_open_for(p_project_id, p_profile_id);
$$;
revoke execute on function public.project_listed_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.project_listed_for(uuid, uuid) to service_role;

-- Le compte a-t-il accès à au moins un Projet créé par quelqu'un d'autre ?
create or replace function public.has_project_membership(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- Même règle que les listes (project_listed_for, plus bas) : un Projet où il a un rôle et où il peut entrer.
  select p_profile_id is not null and exists (
    select 1 from public.projects p
    where p.created_by <> p_profile_id
      and (exists (select 1 from public.project_members m where m.project_id = p.id and m.profile_id = p_profile_id and m.status = 'active')
           or (p.owner_kind = 'studio' and p.owner_studio_id = public.account_studio_id(p_profile_id)))
      and public.project_listed_for(p.id, p_profile_id));
$$;
revoke execute on function public.has_project_membership(uuid) from public, anon, authenticated;
grant execute on function public.has_project_membership(uuid) to service_role;

create or replace function public.my_feature_flags()
returns table (key text, released boolean, allowed boolean)
language sql
stable
security definer
set search_path = public
as $$
  select * from (
    select f.key, f.released, public.feature_released(f.key, auth.uid())
    from public.feature_flags f
    where auth.uid() is not null
    union all
    select 'project_member', false, public.has_project_membership(auth.uid())
    where auth.uid() is not null
  ) x
  order by 1;
$$;
revoke execute on function public.my_feature_flags() from public, anon;
grant execute on function public.my_feature_flags() to authenticated;

create or replace function public.list_my_projects()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'title', p.title, 'description', p.description, 'ownerKind', p.owner_kind,
    'role', public.project_role(p.id, auth.uid()), 'archived', p.archived_at is not null, 'updatedAt', p.updated_at,
    'isDemo', p.demo_source_id is not null,
    'unread', (select count(*) from public.project_notifications n where n.project_id = p.id and n.profile_id = auth.uid() and n.read_at is null)
  ) order by p.updated_at desc), '[]'::jsonb)
  from public.projects p
  where auth.uid() is not null and public.project_listed_for(p.id, auth.uid());
$$;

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
      'lastAuthor', (select u.email from auth.users u where u.id = m.author_id)
    ) x
    from public.projects p
    left join lateral (
      select pm.created_at, pm.body, pm.author_id from public.project_messages pm
      where pm.project_id = p.id order by pm.created_at desc limit 1
    ) m on true
    where auth.uid() is not null and p.archived_at is null
      and public.project_listed_for(p.id, auth.uid())
  ) s;
$$;
revoke execute on function public.my_projects_latest_messages() from public, anon;
grant execute on function public.my_projects_latest_messages() to authenticated;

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
      and public.project_listed_for(p.id, v_me) and public.feature_released('project_sections', v_me)
  ) t);
end;
$$;
grant execute on function public.my_section_updates() to authenticated;
