// Audit paiements (8/12) : les crédits d'une montée de palier ne partent qu'au paiement confirmé ; une échéance
// enregistre le début de période et le palier payé. Vrai code du webhook, faux Stripe, fausse base.
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
(async () => {
  const { fakeDb, loadWebhook } = await import('./scripts/stripe-webhook-harness.mjs');
  const db = fakeDb({ studio_profiles: [{ id: 'st1', plan: 'indie', subscription_status: 'active', stripe_subscription_id: 'sub' }] });
  const sub = { id: 'sub', status: 'active', metadata: { kind: 'studio', studioId: 'st1' }, items: { data: [{ current_period_start: 1000, current_period_end: 2000, price: { lookup_key: 'lp_studio_aa_month' } }] } };
  const { send } = await loadWebhook({ db, stripe: { subscriptions: { retrieve: async () => sub } } });
  const paid = reason => ({ type: 'invoice.paid', data: { object: { subscription: 'sub', billing_reason: reason, created: 1500, lines: { data: [{ period: { start: 1000, end: 2000 } }] } } } });
  const names = () => db.calls.map(c => c.name);
  sub.items.data[0].price.lookup_key = 'lp_studio_indie_month';
  await send(paid('subscription_cycle'));
  sub.items.data[0].price.lookup_key = 'lp_studio_aa_month';
  const s = db.tables.studio_profiles[0];
  check('échéance : dotation, début de période et palier payé notés', names().join() === 'grant_studio_credits' && s.credits_paid_plan === 'indie' && !!s.subscription_period_start);
  db.calls.length = 0;
  await send({ type: 'customer.subscription.updated', data: { object: sub } });
  check('changement de palier non encore payé : aucun crédit', s.plan === 'aa' && !names().length);
  await send(paid('subscription_update'));
  check('prorata payé : crédits au prorata demandés pour AA', names().join() === 'grant_studio_upgrade_credits_prorata' && db.calls[0].args.p_to_plan === 'aa');
  db.calls.length = 0;
  sub.items.data[0].current_period_start = 900000; sub.items.data[0].current_period_end = 32000000;
  await send(paid('subscription_update'));
  check('cycle redémarré (mensuel -> annuel) : traité comme une nouvelle échéance', names().join() === 'grant_studio_cycle_restart_credits');
  // Doublon : sa facture ne prend pas la place de l'abonnement payé (format de facture récent).
  sub.id = 'dup'; sub.metadata.plan = 'indie'; db.calls.length = 0;
  await send({ type: 'invoice.paid', data: { object: { parent: { subscription_details: { subscription: 'dup' } }, billing_reason: 'subscription_cycle', lines: { data: [] } } } });
  check('facture d\'un doublon : abonnement et crédits inchangés', s.stripe_subscription_id === 'sub' && s.plan === 'aa' && !names().length);
  // Second paiement d'abonnement (deux onglets) : il ne remplace pas le premier, encore actif chez Stripe.
  await send({ type: 'checkout.session.completed', data: { object: { id: 'cs2', mode: 'subscription', payment_status: 'paid', subscription: 'sub_two', customer: 'c', metadata: { kind: 'studio', studioId: 'st1', plan: 'indie' } } } });
  check('second abonnement au paiement : le premier reste enregistré', s.stripe_subscription_id === 'sub' && s.plan === 'aa');
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
