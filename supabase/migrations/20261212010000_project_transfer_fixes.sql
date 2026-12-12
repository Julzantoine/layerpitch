-- LayerPitch — transfert vers un studio : corrections de la relecture du 12/12 (après la mise en ligne de 20261211030000).
-- 1. Une copie du Projet de démonstration ne se transfère plus : sinon « Supprimer la démo » du compositeur, ou une nouvelle version de la
--    démo, effaçait le Projet devenu celui du studio. remove_my_demo_project et _sync_demo_copies ne touchent plus qu'aux copies encore
--    à soi (garde de plus), et remove_my_demo_project rend les fichiers déposés pour qu'ils soient effacés du stockage.
-- 2. Le compositeur qui donne son Projet en reste co-administrateur (décision du 11/12), mais de façon VISIBLE et RETIRABLE : colonne
--    projects.former_owner_id, ligne « ancien propriétaire » dans les membres, remove_project_former_owner (un admin du studio, ou
--    lui-même pour partir). Son seul statut de créateur ne lui donne plus aucun rôle dans un Projet de studio.
-- 3. Projet de compositeur transmis après une suppression de compte (20260929070000) : la personne qui le reçoit en devient vraiment
--    administratrice (project_role connaît maintenant le propriétaire, pas seulement le créateur) et la liste des membres la montre ; une
--    offre de transfert en cours tombe dès que le propriétaire change.
-- Projets déjà transférés avant cette migration : le créateur en garde l'accès, sous forme d'ancien propriétaire (rattrapage ci-dessous).

alter table public.projects add column if not exists former_owner_id uuid references public.profiles(id) on delete set null;
comment on column public.projects.former_owner_id is 'Compositeur qui a transféré ce Projet à son studio actuel (12/12) : co-administrateur tant que le studio ne le retire pas.';

-- Rattrapage : seulement les Projets réellement transférés (ligne d'activité écrite par respond_project_transfer depuis 20261211030000).
-- Le compositeur qui a donné le Projet en était le propriétaire ; avant cette migration, c'était toujours son créateur.
update public.projects p set former_owner_id = p.created_by
where p.owner_kind = 'studio' and p.former_owner_id is null and p.created_by is not null
  and exists (select 1 from public.project_activity a where a.project_id = p.id and a.kind = 'project_transferred')
  and not exists (select 1 from public.studio_profiles sp where sp.id = p.owner_studio_id and sp.profile_id = p.created_by);

create or replace function public.project_role(p_project_id uuid, p_profile_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p.id is null or p_profile_id is null then null
    -- Projet de compositeur : son propriétaire (y compris la personne qui l'a reçu après une suppression de compte) et son créateur.
    when p.owner_kind = 'composer' and (p.owner_profile_id = p_profile_id or p.created_by = p_profile_id) then 'admin'
    -- Projet de studio reçu par transfert : le compositeur qui l'a donné, tant que le studio ne l'a pas retiré.
    when p.owner_kind = 'studio' and p.former_owner_id = p_profile_id
         and not exists (select 1 from public.profiles pr where pr.id = p_profile_id and pr.deleted_at is not null) then 'admin'
    -- Projet de studio : son créateur, s'il fait toujours partie du studio (le créateur d'un Projet transféré n'a plus ce rôle).
    when p.owner_kind = 'studio' and p.created_by = p_profile_id and public.account_studio_id(p_profile_id) = p.owner_studio_id then 'admin'
    when p.owner_kind = 'studio' and exists (select 1 from public.studio_profiles sp where sp.id = p.owner_studio_id and sp.profile_id = p_profile_id) then 'admin'
    when p.owner_kind = 'studio' and public.account_studio_id(p_profile_id) = p.owner_studio_id then 'member'
    when exists (select 1 from public.project_members m where m.project_id = p.id and m.profile_id = p_profile_id and m.status = 'active') then 'member'
    else null
  end
  from (select * from public.projects where id = p_project_id) p
  right join (select 1) one on true;
$$;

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
      select coalesce(jsonb_agg(x order by x->>'email'), '[]'::jsonb) from (
        select jsonb_build_object('profileId', a.profile_id, 'email', (select u.email from auth.users u where u.id = a.profile_id),
               'status', 'active', 'source', 'team', 'role', public.project_role(p.id, a.profile_id), 'me', a.profile_id = auth.uid()) x
        from public.studio_accounts(p.owner_studio_id) a where p.owner_kind = 'studio'
        union all
        -- Propriétaire : le compositeur qui possède le Projet (après une suppression de compte, la personne qui l'a reçu, plus le créateur).
        select jsonb_build_object('profileId', p.owner_profile_id, 'email', (select u.email from auth.users u where u.id = p.owner_profile_id),
               'status', 'active', 'source', 'owner', 'role', 'admin', 'me', p.owner_profile_id = auth.uid())
        where p.owner_kind = 'composer'
        union all
        -- Ancien propriétaire (transfert vers un studio, 12/12) : co-administrateur, visible et retirable (remove_project_former_owner).
        select jsonb_build_object('profileId', p.former_owner_id, 'email', (select u.email from auth.users u where u.id = p.former_owner_id),
               'status', 'active', 'source', 'former_owner', 'role', 'admin', 'me', p.former_owner_id = auth.uid())
        where p.owner_kind = 'studio' and p.former_owner_id is not null and public.project_role(p.id, p.former_owner_id) = 'admin'
        union all
        select jsonb_build_object('id', m.id, 'profileId', m.profile_id, 'email', m.email, 'status', m.status, 'source', 'guest',
               'role', case when m.status = 'active' then 'member' end, 'me', m.profile_id = auth.uid())
        from public.project_members m where m.project_id = p.id
      ) s(x))
  ) from public.projects p where p.id = p_project_id);
end;
$$;

-- Une offre de transfert tombe si le Projet change de propriétaire par un autre chemin (suppression de compte).
create or replace function public.projects_owner_change_clears_transfer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.transfer_to is not null and (new.owner_kind is distinct from old.owner_kind or new.owner_profile_id is distinct from old.owner_profile_id
      or new.owner_studio_id is distinct from old.owner_studio_id) then
    new.transfer_to := null; new.transfer_offered_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.projects_owner_change_clears_transfer() from public, anon, authenticated;
drop trigger if exists projects_owner_change_clears_transfer on public.projects;
create trigger projects_owner_change_clears_transfer before update of owner_kind, owner_profile_id, owner_studio_id on public.projects
  for each row execute function public.projects_owner_change_clears_transfer();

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
      'email', (select u.email from auth.users u where u.id = p.transfer_to),
      'offeredAt', p.transfer_offered_at,
      'mine', p.transfer_to = auth.uid(),
      'fromEmail', (select u.email from auth.users u where u.id = p.owner_profile_id)) end,
    -- Personnes à qui le proposer : membres actifs invités, sauf le propriétaire.
    'candidates', case when p.owner_kind = 'composer' and p.owner_profile_id = auth.uid() then (
      select coalesce(jsonb_agg(jsonb_build_object('profileId', m.profile_id, 'email', m.email) order by m.email), '[]'::jsonb)
      from public.project_members m where m.project_id = p.id and m.status = 'active' and m.profile_id is not null
        and m.profile_id <> auth.uid()) else '[]'::jsonb end);
end;
$$;
revoke execute on function public.project_transfer_state(uuid) from public, anon;
grant execute on function public.project_transfer_state(uuid) to authenticated;

create or replace function public.offer_project_transfer(p_project_id uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare p record; v_team uuid;
begin
  perform public.assert_project_role(p_project_id, true);
  if not public.feature_released('project_transfer', auth.uid()) then
    raise exception 'Le transfert de Projet n''est pas encore ouvert' using hint = 'locked';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if p.owner_kind <> 'composer' or p.owner_profile_id is distinct from auth.uid() then
    raise exception 'Seul le compositeur propriétaire peut transférer ce Projet';
  end if;
  if p.archived_at is not null then raise exception 'Projet archivé'; end if;
  -- Une copie du Projet de démonstration ne se transfère pas (elle reste liée à son compte : mise à jour, « Supprimer la démo »).
  if p.demo_source_id is not null or p.public_demo then raise exception 'Le Projet de démonstration ne peut pas être transféré'; end if;
  if p_to is null or p_to = auth.uid() or not exists (select 1 from public.project_members m
      where m.project_id = p_project_id and m.profile_id = p_to and m.status = 'active') then
    raise exception 'Cette personne n''est pas membre du Projet';
  end if;
  v_team := public.account_studio_id(p_to);
  if v_team is not null and not exists (select 1 from public.studio_profiles sp where sp.id = v_team and sp.profile_id = p_to) then
    raise exception 'Cette personne fait partie de l''équipe d''un studio sans en être propriétaire : propose le transfert au propriétaire du studio';
  end if;
  update public.projects set transfer_to = p_to, transfer_offered_at = now() where id = p_project_id;
  insert into public.project_activity (project_id, actor_id, kind, payload)
  values (p_project_id, auth.uid(), 'transfer_offered', jsonb_build_object('email', (select email from auth.users where id = p_to)));
end;
$$;
revoke execute on function public.offer_project_transfer(uuid, uuid) from public, anon;
grant execute on function public.offer_project_transfer(uuid, uuid) to authenticated;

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
    coalesce((select sp.display_name from public.studio_profiles sp where sp.id = v_studio), (select email from auth.users where id = v_me))));
  return v_studio;
end;
$$;
revoke execute on function public.respond_project_transfer(uuid, boolean) from public, anon;
grant execute on function public.respond_project_transfer(uuid, boolean) to authenticated;

-- Retirer l'ancien propriétaire : un administrateur du Projet qui fait partie du studio, ou lui-même (il quitte le Projet).
create or replace function public.remove_project_former_owner(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare p record; v_me uuid := auth.uid();
begin
  perform public.assert_project_role(p_project_id);
  select * into p from public.projects where id = p_project_id for update;
  if p.owner_kind <> 'studio' or p.former_owner_id is null then return; end if;
  if v_me is distinct from p.former_owner_id and not (
       exists (select 1 from public.studio_profiles sp where sp.id = p.owner_studio_id and sp.profile_id = v_me)
       or (public.project_role(p_project_id, v_me) = 'admin' and public.account_studio_id(v_me) = p.owner_studio_id)) then
    raise exception 'Réservé à l''administrateur du studio';
  end if;
  update public.projects set former_owner_id = null where id = p_project_id;
  insert into public.project_activity (project_id, actor_id, kind, payload)
  values (p_project_id, v_me, 'member_removed', jsonb_build_object('email', (select email from auth.users where id = p.former_owner_id)));
end;
$$;
revoke execute on function public.remove_project_former_owner(uuid) from public, anon;
grant execute on function public.remove_project_former_owner(uuid) to authenticated;

create or replace function public._sync_demo_copies(v_uid uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_src public.projects%rowtype;
  r record;
  v_n int := 0;
  v_tpl record;
begin
  select * into v_src from public.projects where public_demo limit 1;
  if not found then return 0; end if;
  for r in select id, owner_studio_id from public.projects
           where demo_source_id is not null and created_by = v_uid and not public_demo
             and (owner_kind = 'composer' and owner_profile_id = v_uid or owner_kind = 'studio' and owner_studio_id in (select sp.id from public.studio_profiles sp where sp.profile_id = v_uid))
             and (demo_source_id <> v_src.id or coalesce(demo_source_version, 0) < v_src.demo_version)
  loop
    delete from public.projects where id = r.id;
    perform public._copy_demo_project(v_uid, v_src, r.owner_studio_id);
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    select * into v_tpl from public.platform_message_templates where key = 'demo_project_updated';
    if found then
      insert into public.admin_messages (body, title, recipient_id) values (v_tpl.body, v_tpl.title, v_uid);
    end if;
  end if;
  return v_n;
end;
$$;

create or replace function public.remove_my_demo_project()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_n int; v_paths text[];
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  -- Les copies encore à soi seulement ; leurs fichiers déposés sont rendus au client pour être effacés du stockage, comme delete_project.
  select coalesce(array_agg(f.path), array[]::text[]) into v_paths from public.project_files f join public.projects p on p.id = f.project_id
    where p.demo_source_id is not null and p.created_by = auth.uid() and not p.public_demo
      and (p.owner_kind = 'composer' and p.owner_profile_id = auth.uid() or p.owner_kind = 'studio' and p.owner_studio_id in (select sp.id from public.studio_profiles sp where sp.profile_id = auth.uid()));
  delete from public.projects where demo_source_id is not null and created_by = auth.uid() and not public_demo
    and (owner_kind = 'composer' and owner_profile_id = auth.uid() or owner_kind = 'studio' and owner_studio_id in (select sp.id from public.studio_profiles sp where sp.profile_id = auth.uid()));
  get diagnostics v_n = row_count;
  return jsonb_build_object('removed', v_n, 'filePaths', to_jsonb(v_paths));
end;
$$;
