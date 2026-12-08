// Contrôle quotidien des paiements (8/12) : la requête de la base (vraies migrations) et le rapprochement Stripe (faux
// Stripe) repèrent ce qui cloche et restent silencieux quand tout concorde.
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
(async () => {
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const { fakeDb } = await import('./scripts/stripe-webhook-harness.mjs');
  const { stripeAnomalies, buildReport } = await import('./supabase/functions/_shared/payment-checks.mjs');

  const pg = await freshDb();
  const U = n => `00000000-0000-0000-0000-00000000000${n}`;
  for (const n of [1, 2]) {
    await pg.query(`insert into auth.users (id, email) values ($1, $2)`, [U(n), `u${n}@x.test`]);
    await pg.query(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
  }
  const c = (await pg.query(`insert into public.composer_profiles (profile_id, plan) values ($1, 'starter') returning id`, [U(1)])).rows[0].id;
  await pg.query(`insert into public.packs (id, owner_id, title) values ('k', $1, 'k')`, [c]);
  const kinds = async () => (await pg.query(`select kind from public.payment_anomalies() order by 1`)).rows.map(r => r.kind).join();
  check('base saine : rien', (await kinds()) === '');
  await pg.query(`insert into public.pack_purchases (studio_id, pack_id, price_paid, stripe_payment_intent_id, purchased_at) values ($1, 'k', 10, 'pi', now() - interval '2 hours')`, [U(2)]);
  const today = (await pg.query(`select now() > timestamptz '2026-12-08' + interval '3 hours' v`)).rows[0].v;
  check('achat payé sans facture : signalé', (await kinds()) === (today ? 'facture_pack' : ''));
  await pg.query(`update public.pack_purchases set stripe_payment_intent_id = null, revoked_at = now(), revoke_error = 'solde insuffisant'`);
  check('reprise en échec : signalée', (await kinds()) === 'reprise_pack');

  const now = 2000000000;
  const session = (id, extra) => ({ id, mode: 'payment', payment_status: 'paid', payment_intent: id, amount_total: 1000, created: now - 7200, metadata: {}, ...extra });
  const page = data => async () => ({ data, has_more: false });
  const sub = (id, status, studioId) => ({ id, status, metadata: { studioId } });
  const stripe = (sessions, subs) => ({ checkout: { sessions: { list: page(sessions) } }, subscriptions: { list: page(subs) }, paymentIntents: { retrieve: async id => ({ latest_charge: { refunded: id.startsWith('pi_back'), transfer: { amount: 900, amount_reversed: id === 'pi_back_kept' ? 0 : 900 } } }) },
    refunds: { list: page([{ payment_intent: 'pi_ok', charge: { refunded: false }, created: now - 7200 }]) }, disputes: { list: page([]) } });
  const db = fakeDb({ pack_purchases: [{ id: 'a', stripe_payment_intent_id: 'pi_ok', price_paid: 10 }], album_purchases: [{ id: 'b', stripe_payment_intent_id: 'pi_alb', price_paid: 7 }] });
  let r = await stripeAnomalies(stripe([session('pi_ok'), session('pi_recent', { created: now - 60 }), session('pi_back'), session('pi_wait', { payment_status: 'unpaid' })], [sub('s1', 'active', 'st'), sub('s0', 'canceled', 'st')]), db, now);
  check('tout concorde (récent, remboursé, en attente ignorés) : rien', r.length === 0);
  r = await stripeAnomalies(stripe([session('pi_lost'), session('pi_alb', { metadata: { kind: 'album' } })], [sub('s1', 'active', 'st'), sub('s2', 'past_due', 'st')]), db, now);
  check('achat absent, montant différent, impayé et double abonnement repérés', r.map(x => x.kind).sort().join() === 'achat_manquant,double_abonnement,impaye,montant');
  const quiet = stripe([session('pi_back_kept')], []);
  quiet.disputes = { list: page([{ payment_intent: 'pi_ok', status: 'needs_response', created: now - 7200 }]) };
  quiet.refunds = { list: page([{ payment_intent: 'pi_alb', charge: { refunded: true }, created: now - 7200 }]) };
  const missed = (await stripeAnomalies(quiet, db, now)).map(x => x.kind).sort().join();
  check('remboursement ou litige non traité, part non reprise : repérés', missed === 'litige_non_traite,remboursement_non_traite,transfert_non_repris');
  quiet.refunds = { list: async () => { throw new Error('panne'); } };
  check('une partie en panne n\'efface pas le reste', (await stripeAnomalies(quiet, db, now)).map(x => x.kind).sort().join() === 'controle,litige_non_traite,transfert_non_repris');
  await pg.query(`insert into public.payment_alert_ignored (kind, ref) select kind, ref from public.payment_anomalies()`);
  check('point marqué réglé à la main : silence', (await kinds()) === '');
  const report = buildReport(r, ['base : panne']);
  check('courriel : compte et panne du contrôle visibles', report.count === 5 && report.subject.includes('5 point') && report.text.includes('LE CONTRÔLE A ÉCHOUÉ'));
  check('sans anomalie : « rien à signaler »', buildReport([]).subject.endsWith('rien à signaler'));
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
