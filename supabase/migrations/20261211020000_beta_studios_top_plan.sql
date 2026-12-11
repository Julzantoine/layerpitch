-- LayerPitch — bêta : les studios ont le plus gros plan (11/12, décision de Jules-Antoine).
-- Comme les compositeurs (tous Pro pendant la bêta, beta_program.full_access), tout studio est traité en AAA — le plus gros
-- palier, toutes les fonctions — au lieu de AA. Les vrais plans et Stripe ne changent pas ; à la fin de la bêta
-- (full_access = false), chaque studio retrouve son palier réel.
-- Stockage, aligné sur les compositeurs : (1) quota du palier : 100 Go de fichiers d'équipe (studio_storage_gb), comme le
-- stockage vidéo d'un compositeur Pro, au lieu de « sans limite » en AAA (clause bêta dans entitlement ci-dessous) ;
-- (2) plafond total de la bêta : 5 Go par compte (beta_program.storage_cap_gb, storage_limit_bytes), le même pour un
-- compositeur et un studio, actif quand le feu vert « storage_cap » est ouvert.

create or replace function public.profile_plan(p_profile_id uuid, p_kind text, p_with_preview boolean default true)
returns table (plan text, source text)
language sql
stable
security definer
set search_path = public
as $$
  with prof as (
    select cp.plan as stored, cp.trial_ends_at, cp.profile_id
    from public.composer_profiles cp where p_kind = 'composer' and cp.profile_id = p_profile_id
    union all
    -- Studio : celui dont le compte est propriétaire OU membre actif (équipes, 28/09) — le palier est celui du studio.
    select sp.plan, null::timestamptz, p_profile_id
    from public.studio_profiles sp where p_kind = 'studio' and sp.id = public.account_studio_id(p_profile_id)
  ),
  adm as (select a.* from public.admins a where a.profile_id = p_profile_id)
  select
    case
      when p_with_preview and auth.uid() = p_profile_id and p_kind = 'composer' and (select preview_tier from adm) is not null then (select preview_tier from adm)
      when p_with_preview and auth.uid() = p_profile_id and p_kind = 'studio' and (select preview_studio_plan from adm) is not null then (select preview_studio_plan from adm)
      when exists (select 1 from adm) then case p_kind when 'composer' then 'pro' else 'aaa' end
      when public.beta_full_access() then case p_kind when 'composer' then 'pro' else 'aaa' end
      when prof.trial_ends_at > now() then 'pro'
      else prof.stored
    end,
    case
      when p_with_preview and auth.uid() = p_profile_id and p_kind = 'composer' and (select preview_tier from adm) is not null then 'preview'
      when p_with_preview and auth.uid() = p_profile_id and p_kind = 'studio' and (select preview_studio_plan from adm) is not null then 'preview'
      when exists (select 1 from adm) then 'admin'
      when public.beta_full_access() then 'beta'
      when prof.trial_ends_at > now() then 'trial'
      else 'plan'
    end
  from prof;
$$;

-- entitlement : repris de 20260928060000_studio_teams.sql, seule la clause bêta du stockage studio est ajoutée.
create or replace function public.entitlement(p_profile_id uuid, p_feature text, p_with_preview boolean default true)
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

  -- Bêta (11/12) : un studio est traité en AAA, mais le stockage des fichiers de son équipe est aligné sur un compositeur
  -- Pro de la bêta (video_storage_gb Pro = 100 Go) au lieu d'être sans limite. Le plafond total de la bêta (storage_cap,
  -- beta_program.storage_cap_gb = 5 Go) s'applique ensuite aux deux de la même façon, dès que son feu vert est ouvert.
  if v_source = 'beta' and p_feature = 'studio_storage_gb' and allowed and (amount is null or amount > 100) then
    amount := 100;
  end if;

  if (select f.flag_key from public.features f where f.key = p_feature) is not null
     and not public.feature_released((select f.flag_key from public.features f where f.key = p_feature), p_profile_id) then
    allowed := false;
    if (select f.value_type from public.features f where f.key = p_feature) = 'quota' then amount := 0; end if;
    level := null;
  end if;

  return next;
end;
$$;
