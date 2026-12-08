-- LayerPitch — dotation de crédits studio selon le palier PAYÉ (audit paiements du 8/12, B6).
-- Avant : grant_studio_credits lisait le palier « effectif » (entitlement) ; avec l'interrupteur bêta « tout débloqué »,
-- tout studio est AA : un abonné Indie (39 €) recevait 8 crédits (80 € de valeur) au lieu de 2.
-- La dotation lit désormais le palier enregistré du studio (écrit par le webhook Stripe), avec le contrat saisi sur le
-- compte propriétaire s'il existe (AAA sur devis). Le feu vert de la fonction reste respecté, comme avant. Les accès
-- offerts pendant la bêta ne changent pas : seule la dotation d'argent réel change.
-- Retour arrière : réappliquer la définition de grant_studio_credits de 20260928090000.
create or replace function public.grant_studio_credits(p_studio_id uuid, p_period text)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v_owner uuid; v_plan text; v_flag text; v_allowed boolean; v_amount numeric;
begin
  select profile_id, plan into v_owner, v_plan from public.studio_profiles where id = p_studio_id;
  if v_owner is null then raise exception 'Studio introuvable'; end if;
  select o.allowed, o.amount into v_allowed, v_amount from public.account_entitlement_overrides o
   where o.profile_id = v_owner and o.feature = 'monthly_credits';
  if not found then
    select e.allowed, e.amount into v_allowed, v_amount from public.plan_entitlements e
     where e.plan = v_plan and e.feature = 'monthly_credits' and e.variant = '';
  end if;
  select f.flag_key into v_flag from public.features f where f.key = 'monthly_credits';
  if v_flag is not null and not public.feature_released(v_flag, v_owner) then return 0; end if;
  if not coalesce(v_allowed, false) or coalesce(v_amount, 0) <= 0 then return 0; end if;
  insert into public.studio_credit_ledger (studio_id, delta, reason, period, note)
  values (p_studio_id, v_amount::int, 'grant', p_period, 'Dotation de la période') on conflict do nothing;
  return v_amount::int;
end;
$$;
revoke execute on function public.grant_studio_credits(uuid, text) from public, anon, authenticated;
grant execute on function public.grant_studio_credits(uuid, text) to service_role;
