-- LayerPitch — transférer un Projet du compositeur à un studio (11/12, décisions de Jules-Antoine).
-- Cas d'usage : un compositeur crée un Projet et y invite un studio (et non l'inverse). Pour que le studio en devienne le
-- propriétaire — stockage des fichiers à sa charge, vitrines permises puisqu'elles sont réservées aux studios — :
--   * le compositeur PROPRIÉTAIRE propose le transfert à une personne membre du Projet (offer_project_transfer) ;
--   * cette personne l'accepte ou le refuse (respond_project_transfer) ; elle doit être propriétaire de son studio, ou
--     sans studio (son studio est alors créé à l'acceptation). Un simple membre de l'équipe d'un studio ne peut pas.
--   * à l'acceptation : le Projet passe au studio (owner_kind 'studio'). Ses fichiers comptent alors sur le stockage du
--     studio (owner_storage_used est calculé à partir du propriétaire : rien à déplacer). Quotas du studio vérifiés avant.
--   * le compositeur reste administrateur (il a créé le Projet : project_role → 'admin'), sans droit sur les vitrines
--     (réservées au studio et à son équipe, migration des vitrines du 10/12). Ses morceaux et packs restent les siens (D35).
-- Proposer : admin seulement tant que le feu vert « project_transfer » est fermé. Répondre : la personne visée n'a pas
-- besoin de ce feu vert (une offre n'existe que si un compte autorisé l'a faite), mais les droits de son studio passent par
-- les feux verts habituels, sans contournement : « projects » pour le nombre de Projets, « studio_space » pour le stockage.


insert into public.feature_flags (key, description) values
  ('project_transfer', 'Transfert d''un Projet de compositeur à un studio : proposé par le compositeur, accepté par le studio (11/12) — offer/cancel/respond_project_transfer, project_transfer_state.')
on conflict (key) do nothing;

alter table public.projects add column if not exists transfer_to uuid references public.profiles(id) on delete set null;
alter table public.projects add column if not exists transfer_offered_at timestamptz;

-- État du transfert pour la page du Projet : ce que le compte peut faire et l'offre en cours.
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

create or replace function public.cancel_project_transfer(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare p record;
begin
  perform public.assert_project_role(p_project_id, true);
  select * into p from public.projects where id = p_project_id for update;
  if p.owner_kind <> 'composer' or p.owner_profile_id is distinct from auth.uid() then
    raise exception 'Seul le compositeur propriétaire peut annuler le transfert';
  end if;
  if p.transfer_to is null then return; end if;
  update public.projects set transfer_to = null, transfer_offered_at = null where id = p_project_id;
  insert into public.project_activity (project_id, actor_id, kind) values (p_project_id, auth.uid(), 'transfer_cancelled');
end;
$$;
revoke execute on function public.cancel_project_transfer(uuid) from public, anon;
grant execute on function public.cancel_project_transfer(uuid) to authenticated;

-- Répondre. Renvoie l'identifiant du studio qui reçoit le Projet (null si refus).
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
  update public.projects set owner_kind = 'studio', owner_studio_id = v_studio, owner_profile_id = null,
         transfer_to = null, transfer_offered_at = null, updated_at = now()
  where id = p_project_id;
  insert into public.project_activity (project_id, actor_id, kind, payload)
  values (p_project_id, v_me, 'project_transferred', jsonb_build_object('title',
    coalesce((select sp.display_name from public.studio_profiles sp where sp.id = v_studio), (select email from auth.users where id = v_me))));
  return v_studio;
end;
$$;
revoke execute on function public.respond_project_transfer(uuid, boolean) from public, anon;
grant execute on function public.respond_project_transfer(uuid, boolean) to authenticated;

-- Une personne retirée du Projet ne garde pas une offre en attente.
create or replace function public.project_members_clear_transfer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.profile_id is not null then
    update public.projects set transfer_to = null, transfer_offered_at = null
    where id = old.project_id and transfer_to = old.profile_id;
  end if;
  return old;
end;
$$;
revoke execute on function public.project_members_clear_transfer() from public, anon, authenticated;
drop trigger if exists project_members_clear_transfer on public.project_members;
create trigger project_members_clear_transfer after delete on public.project_members
  for each row execute function public.project_members_clear_transfer();
