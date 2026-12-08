-- LayerPitch — contrôle quotidien des paiements (8/12) : avant, un versement, une facture ou une reprise qui échouait ne
-- laissait qu'une ligne dans des journaux que personne ne lit. payment_anomalies() liste ce qui cloche EN BASE ; la fonction
-- payment-watch y ajoute le rapprochement avec Stripe et envoie un courriel. Lecture seule.
-- La tâche planifiée utilise le code « cron_secret » du coffre (scripts/set-cron-secret.js) ; tant qu'il ou la fonction
-- manque, l'appel échoue sans effet.
-- Retour arrière : select cron.unschedule('payment-watch'); drop function public.payment_anomalies();

-- Point réglé à la main (dans Stripe, ou facture refaite) : une ligne ici le fait taire. Aucune règle d'accès : réservé au
-- service et à l'administration de la base.
create table public.payment_alert_ignored (
  kind text not null,
  ref text not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  primary key (kind, ref)
);
alter table public.payment_alert_ignored enable row level security;

create or replace function public.payment_anomalies()
returns table (kind text, ref text, since timestamptz, detail text)
language sql
stable
security definer
set search_path = public
as $$
  select * from (
  select 'versement_album' as kind, p.id::text as ref, p.created_at as since, p.status || ' · ' || (p.amount_cents / 100.0)::numeric(10,2) || ' € · ' || coalesce(p.error, '') as detail
    from public.album_payouts p join public.album_purchases ap on ap.id = p.album_purchase_id
   where ap.revoked_at is null and (p.status = 'failed' or (p.status = 'pending' and p.created_at < now() - interval '1 hour'))
  union all
  select 'versement_credits', c.id::text, c.created_at, c.status || ' · ' || (c.amount_cents / 100.0)::numeric(10,2) || ' € · ' || coalesce(c.error, '')
    from public.credit_payouts c
   where c.status = 'failed' or (c.status = 'pending' and c.created_at < now() - interval '7 days')
  union all
  select 'reprise_pack', pp.id::text, pp.revoked_at, coalesce(pp.revoke_error, '')
    from public.pack_purchases pp where pp.revoke_error is not null
  union all
  select 'restitution_pack', pp.id::text, pp.purchased_at, coalesce(pp.restore_error, '')
    from public.pack_purchases pp where pp.restore_error is not null
  union all
  select 'restitution_album', p.id::text, p.created_at, (p.amount_cents / 100.0)::numeric(10,2) || ' € · ' || coalesce(p.error, '')
    from public.album_payouts p join public.album_purchases ap on ap.id = p.album_purchase_id
   where ap.revoked_at is null and p.status = 'reversed'
  union all
  select 'reprise_album', p.id::text, ap.revoked_at, 'part non reprise (' || p.status || ') · ' || (p.amount_cents / 100.0)::numeric(10,2) || ' €'
    from public.album_payouts p join public.album_purchases ap on ap.id = p.album_purchase_id
   where ap.revoked_at < now() - interval '1 hour' and p.status <> 'reversed'
  union all
  -- Factures : seulement les ventes postérieures à la mise en place du contrôle (les essais d'août n'en ont pas).
  select 'facture_pack', pp.id::text, pp.purchased_at, 'achat payé sans facture'
    from public.pack_purchases pp
   where pp.stripe_payment_intent_id is not null and pp.revoked_at is null and pp.price_paid > 0
     and pp.purchased_at > timestamptz '2026-12-08' and pp.purchased_at < now() - interval '1 hour'
     and not exists (select 1 from public.invoices i where i.purchase_id = pp.id)
  union all
  select 'facture_album', ap.id::text, ap.purchased_at,
         case when n.payouts = 0 then 'achat payé sans aucun versement' else (n.payouts - n.invoices) || ' document(s) manquant(s)' end
    from public.album_purchases ap
    cross join lateral (select (select count(*) from public.album_payouts p where p.album_purchase_id = ap.id) as payouts,
                               (select count(*) from public.invoices i where i.album_purchase_id = ap.id) as invoices) n
   where ap.stripe_payment_intent_id is not null and not ap.is_test and ap.revoked_at is null and ap.price_paid > 0
     and ap.purchased_at > timestamptz '2026-12-08' and ap.purchased_at < now() - interval '1 hour'
     and (n.payouts = 0 or n.invoices < n.payouts)
  ) found
  where not exists (select 1 from public.payment_alert_ignored x where x.kind = found.kind and x.ref = found.ref)
$$;
revoke execute on function public.payment_anomalies() from public, anon, authenticated;
grant execute on function public.payment_anomalies() to service_role;

select cron.schedule('payment-watch', '15 6 * * *', $cron$
  select net.http_post(
    url := 'https://ypygllyjfynrnvapufow.supabase.co/functions/v1/payment-watch',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    timeout_milliseconds := 150000)
$cron$);
