-- LayerPitch — crédits studio : versement mensuel pour un abonnement annuel, montée de palier au prorata après paiement
-- (audit paiements du 8/12, B7 et B5 ; règles validées par Jules-Antoine le 8/12).
-- Avant : un abonné annuel recevait un seul mois de crédits par an ; une montée de palier donnait toute la différence,
-- même la veille du renouvellement et même si le paiement du prorata échouait.
-- ORDRE DE MISE EN LIGNE : cette migration AVANT le redéploiement de stripe-webhook.
-- Retour arrière : select cron.unschedule('grant-studio-credits-monthly'); redéployer l'ancien webhook (il utilise encore
-- grant_studio_upgrade_credits, conservée). Les colonnes ajoutées peuvent rester.

alter table public.studio_profiles
  add column subscription_period_start timestamptz,
  add column credits_paid_plan text;
comment on column public.studio_profiles.subscription_period_start is 'Début de la période d''abonnement payée en cours. Écrit par le webhook.';
comment on column public.studio_profiles.credits_paid_plan is 'Palier le plus haut dont les crédits ont été accordés sur la période en cours : base du calcul d''une montée de palier. Écrit par le webhook.';
update public.studio_profiles set credits_paid_plan = plan where subscription_status = 'active';

-- Montée de palier : différence de crédits, au prorata du temps restant dans le mois de crédits en cours (arrondi au plus
-- proche). Appelée seulement quand Stripe confirme le PAIEMENT du prorata (invoice.paid). Une descente ne retire rien.
create or replace function public.grant_studio_upgrade_credits_prorata(p_studio_id uuid, p_to_plan text, p_at timestamptz)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare s record; v_from numeric; v_to numeric; v_start timestamptz; v_end timestamptz; k int := 0; v_share numeric; v_amount int;
begin
  select credits_paid_plan, subscription_period_start, subscription_period_end into s
    from public.studio_profiles where id = p_studio_id for update;
  if not found or s.credits_paid_plan is null or s.subscription_period_start is null or s.subscription_period_end is null then return 0; end if;
  select coalesce(max(amount) filter (where allowed), 0) into v_from from public.plan_entitlements where plan = s.credits_paid_plan and feature = 'monthly_credits' and variant = '';
  select coalesce(max(amount) filter (where allowed), 0) into v_to from public.plan_entitlements where plan = p_to_plan and feature = 'monthly_credits' and variant = '';
  if v_to <= v_from then return 0; end if;
  v_start := s.subscription_period_start;
  v_end := s.subscription_period_end;
  if v_end - v_start > interval '45 days' then -- abonnement annuel : le mois de crédits qui contient la date du changement
    while v_start + make_interval(months => k + 1) <= p_at and k < 11 loop k := k + 1; end loop;
    v_end := least(v_start + make_interval(months => k + 1), v_end);
    v_start := v_start + make_interval(months => k);
  end if;
  if v_end <= v_start then return 0; end if;
  v_share := least(1, greatest(0, extract(epoch from (v_end - p_at)) / extract(epoch from (v_end - v_start))));
  v_amount := round((v_to - v_from) * v_share)::int;
  update public.studio_profiles set credits_paid_plan = p_to_plan where id = p_studio_id;
  if v_amount > 0 then
    insert into public.studio_credit_ledger (studio_id, delta, reason, period, note)
    values (p_studio_id, v_amount, 'grant', 'upgrade:' || to_char(v_start at time zone 'utc', 'YYYY-MM-DD') || ':' || p_to_plan,
            'Montée de palier : crédits au prorata du mois en cours')
    on conflict do nothing;
  end if;
  return v_amount;
end;
$$;
revoke execute on function public.grant_studio_upgrade_credits_prorata(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.grant_studio_upgrade_credits_prorata(uuid, text, timestamptz) to service_role;

-- Abonnements annuels : les mois 2 à 12 de la période payée (le 1er vient de la facture). Idempotente (une dotation par
-- studio et par date), rattrape les jours manqués.
create or replace function public.grant_due_studio_credits()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare s record; k int; v_month timestamptz; v_count int := 0;
begin
  for s in select id, subscription_period_start as p_start, subscription_period_end as p_end from public.studio_profiles
            where subscription_status = 'active' and subscription_period_end - subscription_period_start > interval '45 days'
  loop
    for k in 1..11 loop
      v_month := s.p_start + make_interval(months => k);
      exit when v_month > now() or v_month >= s.p_end;
      if not exists (select 1 from public.studio_credit_ledger l where l.studio_id = s.id and l.reason = 'grant'
                      and l.period = to_char(v_month at time zone 'utc', 'YYYY-MM-DD')) then
        perform public.grant_studio_credits(s.id, to_char(v_month at time zone 'utc', 'YYYY-MM-DD'));
        v_count := v_count + 1;
      end if;
    end loop;
  end loop;
  return v_count;
end;
$$;
revoke execute on function public.grant_due_studio_credits() from public, anon, authenticated;
grant execute on function public.grant_due_studio_credits() to service_role;
select cron.schedule('grant-studio-credits-monthly', '45 3 * * *', 'select public.grant_due_studio_credits()');

-- Dotation : jamais plus que le palier dont le paiement est confirmé (redéfinit la version de 20261208030000).
create or replace function public.grant_studio_credits(p_studio_id uuid, p_period text)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v_owner uuid; v_plan text; v_paid text; v_flag text; v_allowed boolean; v_amount numeric;
begin
  select profile_id, plan, credits_paid_plan into v_owner, v_plan, v_paid from public.studio_profiles where id = p_studio_id;
  if v_owner is null then raise exception 'Studio introuvable'; end if;
  -- Montée de palier pas encore payée (abonnement annuel, carte refusée) : le plus petit des deux paliers.
  if v_paid is not null and
     coalesce((select amount from public.plan_entitlements where plan = v_paid and feature = 'monthly_credits' and variant = '' and allowed), 0) <
     coalesce((select amount from public.plan_entitlements where plan = v_plan and feature = 'monthly_credits' and variant = '' and allowed), 0) then
    v_plan := v_paid;
  end if;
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

-- Passage mensuel <-> annuel : nouveau cycle Stripe. Un mois de crédits du nouveau palier, moins la part de l'ancien mois
-- qui n'avait pas encore couru (Stripe la rembourse en avoir). Appelée AVANT d'enregistrer les nouvelles dates.
create or replace function public.grant_studio_cycle_restart_credits(p_studio_id uuid, p_to_plan text, p_at timestamptz)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare s record; v_from numeric; v_to numeric; v_start timestamptz; v_end timestamptz; k int := 0; v_left numeric := 0; v_amount int;
begin
  select credits_paid_plan, subscription_period_start, subscription_period_end into s
    from public.studio_profiles where id = p_studio_id for update;
  if not found or s.subscription_period_start is null or s.subscription_period_end is null then return 0; end if;
  select coalesce(max(amount) filter (where allowed), 0) into v_from from public.plan_entitlements where plan = s.credits_paid_plan and feature = 'monthly_credits' and variant = '';
  select coalesce(max(amount) filter (where allowed), 0) into v_to from public.plan_entitlements where plan = p_to_plan and feature = 'monthly_credits' and variant = '';
  v_start := s.subscription_period_start;
  v_end := s.subscription_period_end;
  if v_end - v_start > interval '45 days' then
    while v_start + make_interval(months => k + 1) <= p_at and k < 11 loop k := k + 1; end loop;
    v_end := least(v_start + make_interval(months => k + 1), v_end);
    v_start := v_start + make_interval(months => k);
  end if;
  if v_end > v_start then v_left := least(1, greatest(0, extract(epoch from (v_end - p_at)) / extract(epoch from (v_end - v_start)))); end if;
  v_amount := greatest(0, v_to - round(v_from * v_left))::int;
  update public.studio_profiles set credits_paid_plan = p_to_plan where id = p_studio_id;
  if v_amount > 0 then
    insert into public.studio_credit_ledger (studio_id, delta, reason, period, note)
    values (p_studio_id, v_amount, 'grant', 'restart:' || to_char(p_at at time zone 'utc', 'YYYY-MM-DD'), 'Nouveau cycle d''abonnement')
    on conflict do nothing;
  end if;
  return v_amount;
end;
$$;
revoke execute on function public.grant_studio_cycle_restart_credits(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.grant_studio_cycle_restart_credits(uuid, text, timestamptz) to service_role;
