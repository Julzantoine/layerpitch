// Audit paiements (8/12) : rien n'est accordé tant que le paiement n'est pas encaissé ; la fin (ou la modification) d'un
// abonnement qui n'est pas celui enregistré ne change rien. Vrai code du webhook, faux Stripe, fausse base.
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
(async () => {
  const { fakeDb, loadWebhook } = await import('./scripts/stripe-webhook-harness.mjs');
  const session = (type, status, extra) => ({ type, data: { object: { id: 'cs', mode: 'payment', payment_status: status, payment_intent: 'pi_1', amount_total: 1000, metadata: { packId: 'p1', studioId: 's1' }, ...extra } } });
  let db = fakeDb({ packs: [] });
  let { send } = await loadWebhook({ db, stripe: {} });
  let r = await send(session('checkout.session.completed', 'unpaid'));
  check('paiement en attente : aucun achat, réponse 200', r.status === 200 && !(db.tables.pack_purchases || []).length);
  await send(session('checkout.session.async_payment_succeeded', 'paid'));
  check('paiement différé encaissé : achat enregistré', db.tables.pack_purchases.length === 1);
  db = fakeDb({ composer_profiles: [{ id: 'c1', profile_id: 'u1', plan: 'starter', subscription_status: 'none' }] });
  ({ send } = await loadWebhook({ db, stripe: {} }));
  await send(session('checkout.session.completed', 'no_payment_required', { mode: 'subscription', subscription: 'sub_new', customer: 'cus', metadata: { composerAuthId: 'u1', plan: 'pro' } }));
  const c = db.tables.composer_profiles[0];
  check('code promo 100 % : abonnement activé', c.plan === 'pro' && c.stripe_subscription_id === 'sub_new');
  const sub = (type, id) => ({ type, data: { object: { id, status: 'active', metadata: { composerAuthId: 'u1' }, items: { data: [{ price: { lookup_key: 'lp_composer_starter_month' } }] } } } });
  await send(sub('customer.subscription.updated', 'sub_old'));
  check('modification d\'un ancien abonnement : palier inchangé', c.plan === 'pro');
  await send(sub('customer.subscription.deleted', 'sub_old'));
  check('fin d\'un ancien abonnement : l\'abonnement courant reste', c.plan === 'pro' && c.subscription_status === 'active');
  await send(sub('customer.subscription.updated', 'sub_new'));
  check('modification de l\'abonnement courant : appliquée', c.plan === 'starter');
  await send(sub('customer.subscription.deleted', 'sub_new'));
  check('fin de l\'abonnement courant : retour au gratuit', c.plan === 'free' && c.subscription_status === 'canceled');
  db = fakeDb({ studio_profiles: [{ id: 'st1', plan: 'aa', subscription_status: 'active', stripe_subscription_id: 'sub_cur' }] });
  ({ send } = await loadWebhook({ db, stripe: {} }));
  const studioEnd = id => ({ type: 'customer.subscription.deleted', data: { object: { id, metadata: { kind: 'studio', studioId: 'st1' } } } });
  await send(studioEnd('sub_dup'));
  check('studio : fin d\'un doublon sans effet', db.tables.studio_profiles[0].plan === 'aa');
  await send(studioEnd('sub_cur'));
  check('studio : fin de l\'abonnement courant -> SoloDev', db.tables.studio_profiles[0].plan === 'solodev');
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
