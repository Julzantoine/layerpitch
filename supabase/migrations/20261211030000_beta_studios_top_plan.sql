-- LayerPitch — bêta : les studios ont le plus gros plan (11/12, décision de Jules-Antoine).
-- Comme les compositeurs (tous Pro pendant la bêta, beta_program.full_access), tout studio est traité en AAA — le plus gros
-- palier, toutes les fonctions (Projets illimités, etc.) — au lieu de AA. Les vrais plans et
-- Stripe ne changent pas ; à la fin de la bêta (full_access = false), chaque studio retrouve son palier réel. Exception :
-- le stockage des fichiers du studio (studio_storage_gb) reste à 100 Go pendant la bêta (voir entitlement_unflagged,
-- migration 20261211040000). Le plafond de stockage de la bêta (storage_cap) s'applique aussi, comme pour les compositeurs.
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
