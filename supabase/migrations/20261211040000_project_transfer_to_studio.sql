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
-- Proposer : admin seulement tant que le feu vert « project_transfer » est fermé. Répondre : toujours possible (une offre
-- n'existe que si un compte autorisé l'a faite).

-- Droits du palier SANS le feu vert de la fonction : entitlement() = entitlement_unflagged() + feu vert, à l'identique
-- d'avant (même corps, coupé en deux). Sert ici : RECEVOIR un Projet n'est pas en créer un ; le studio qui reçoit le Projet
-- d'un compte autorisé n'a pas besoin que le feu vert « projects » soit ouvert pour lui, seulement de la place dans son palier.
create or replace function public.entitlement_unflagged(p_profile_id uuid, p_feature text, p_with_preview boolean default true)
returns table (plan text, allowed boolean, amount numeric, level text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_plan text;
  v_source text;
  v_student boolean := false;
  v_override_profile uuid := p_profile_id;
  r record;
begin
  select f.kind into v_kind from public.features f where f.key = p_feature;
  if v_kind is null then raise exception 'Fonction inconnue : %', p_feature; end if;

  select pp.plan, pp.source into v_plan, v_source from public.profile_plan(p_profile_id, v_kind, p_with_preview) pp;
  if v_plan is null then return; end if;

  if v_source = 'plan' and v_kind = 'composer' then
    select cp.student_tier_declared into v_student from public.composer_profiles cp where cp.profile_id = p_profile_id;
  end if;

  select e.allowed, e.amount, e.level into r
  from public.plan_entitlements e
  where e.plan = v_plan and e.feature = p_feature
    and e.variant in ('', case when v_student then 'student' else '' end)
  order by e.variant desc   -- la variante 'student' passe avant la ligne de base
  limit 1;

  plan := v_plan;
  if found then allowed := r.allowed; amount := r.amount; level := r.level;
  else allowed := false; amount := 0; level := null;
  end if;

  -- Contrat d'un studio (AAA sur devis) : saisi sur le compte PROPRIÉTAIRE du studio, valable pour toute l'équipe.
  if v_kind = 'studio' then
    select sp.profile_id into v_override_profile from public.studio_profiles sp where sp.id = public.account_studio_id(p_profile_id);
  end if;
  if v_source = 'plan' then
    select o.allowed, o.amount, o.level into r from public.account_entitlement_overrides o
    where o.profile_id = v_override_profile and o.feature = p_feature;
    if found then allowed := r.allowed; amount := r.amount; level := r.level; end if;
  end if;

  -- Bêta (11/12, relecture) : les studios sont traités en AAA (migration 20261211030000), sauf le stockage des fichiers,
  -- gardé à 100 Go (valeur AA) tant qu'il n'y a pas de palier sans limite sûr (plafond storage_cap encore fermé).
  if v_source = 'beta' and p_feature = 'studio_storage_gb' and allowed and (amount is null or amount > 100) then
    amount := 100;
  end if;

  return next;
end;
$$;
revoke execute on function public.entitlement_unflagged(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.entitlement_unflagged(uuid, text, boolean) to service_role;

create or replace function public.entitlement(p_profile_id uuid, p_feature text, p_with_preview boolean default true)
returns table (plan text, allowed boolean, amount numeric, level text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare r record;
begin
  select * into r from public.entitlement_unflagged(p_profile_id, p_feature, p_with_preview);
  if not found then return; end if;
  plan := r.plan; allowed := r.allowed; amount := r.amount; level := r.level;
  if (select f.flag_key from public.features f where f.key = p_feature) is not null
     and not public.feature_released((select f.flag_key from public.features f where f.key = p_feature), p_profile_id) then
    allowed := false;
    if (select f.value_type from public.features f where f.key = p_feature) = 'quota' then amount := 0; end if;
    level := null;
  end if;

  return next;
end;
$$;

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
  select * into v_ent from public.entitlement_unflagged(v_me, 'studio_projects', false);
  select count(*) into v_count from public.projects where owner_studio_id = v_studio and archived_at is null;
  if not coalesce(v_ent.allowed, false) then raise exception 'Le palier de ton studio ne comprend pas les Projets' using hint = 'plan'; end if;
  if v_ent.amount is not null and v_count >= v_ent.amount then
    raise exception 'Limite atteinte : % Projet(s) actif(s) pour le palier de ton studio', v_ent.amount::int using hint = 'quota';
  end if;
  -- Stockage : les fichiers du Projet passent sur le studio.
  select coalesce(sum(size_bytes), 0) into v_size from public.project_files where project_id = p_project_id;
  if v_size > 0 then
    select * into v_ent from public.entitlement_unflagged(v_me, 'studio_storage_gb', false);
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

-- Envoi d'un fichier dans un Projet de STUDIO : quota du palier du studio, sans dépendre du feu vert de l'espace studio
-- (sinon, après un transfert, plus personne ne pourrait déposer de fichier dans le Projet). Seul ce point change.
create or replace function public.reserve_project_file(p_project_id uuid, p_name text, p_size bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p record;
  v_ext text := lower(substring(coalesce(p_name, '') from '\.([A-Za-z0-9]+)$'));
  v_rule record;
  v_ent record;
  v_quota_owner uuid;
  v_kind text;
  v_used bigint;
  v_id uuid := gen_random_uuid();
  v_path text;
begin
  perform public.assert_project_role(p_project_id);
  select * into p from public.projects where id = p_project_id;
  select * into v_rule from public.project_file_rule(v_ext);
  if v_rule.mime is null then raise exception 'Type de fichier non accepté (.%)', coalesce(v_ext, '?'); end if;
  if p_size is null or p_size <= 0 then raise exception 'Taille du fichier manquante'; end if;
  if p_size > v_rule.max_bytes then raise exception 'Fichier trop lourd (maximum % Mo)', v_rule.max_bytes / 1024 / 1024; end if;

  -- Quota du PROPRIÉTAIRE du Projet (pas de l'invité qui envoie) : un envoi à la fois par propriétaire pour ce calcul.
  if p.owner_kind = 'studio' then
    v_kind := 'studio'; v_quota_owner := p.owner_studio_id;
    -- 11/12 : palier du studio sans le feu vert « studio_space » (l'espace studio n'est pas le stockage d'un Projet) :
    -- un studio qui a reçu le Projet d'un compte autorisé y garde le stockage de son palier.
    select * into v_ent from public.entitlement_unflagged((select profile_id from public.studio_profiles where id = p.owner_studio_id), 'studio_storage_gb', false);
  else
    v_kind := 'composer'; v_quota_owner := p.owner_profile_id;
    select * into v_ent from public.entitlement(p.owner_profile_id, 'video_storage_gb', false);
  end if;
  perform pg_advisory_xact_lock(hashtext('storage-quota:' || v_kind || ':' || v_quota_owner::text));
  if not coalesce(v_ent.allowed, false) or (v_ent.amount is not null and v_ent.amount = 0) then
    raise exception 'Le stockage de fichiers n''est pas inclus dans le palier du propriétaire de ce Projet' using hint = 'quota';
  end if;
  if v_ent.amount is not null then
    v_used := public.owner_storage_used(v_kind, v_quota_owner);
    if v_used + p_size > v_ent.amount * 1024 * 1024 * 1024 then
      raise exception 'Quota de stockage du propriétaire dépassé (% Go)', v_ent.amount::int using hint = 'quota';
    end if;
  end if;
  v_path := 'projects/' || p_project_id::text || '/' || v_id::text || '.' || v_ext;
  insert into public.project_files (id, project_id, path, original_name, mime_type, size_bytes, uploaded_by)
  values (v_id, p_project_id, v_path, coalesce(p_name, ''), v_rule.mime, p_size, auth.uid());
  return jsonb_build_object('fileId', v_id, 'path', v_path, 'mimeType', v_rule.mime, 'size', p_size);
end;
$$;
