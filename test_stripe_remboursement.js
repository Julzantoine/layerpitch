// Audit paiements (8/12) : remboursement total ou litige -> accès retiré (base + vraies fonctions SQL) et part reprise
// (vrai code du webhook, faux Stripe), sans reprise en double ; litige gagné -> tout revient.
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
(async () => {
  const { fakeDb, loadWebhook } = await import('./scripts/stripe-webhook-harness.mjs');
  const db = fakeDb({
    pack_purchases: [{ id: 'pp', stripe_payment_intent_id: 'pi_pack' }],
    album_purchases: [{ id: 'ap', stripe_payment_intent_id: 'pi_alb' }],
    album_payouts: [{ id: 'o1', album_purchase_id: 'ap', status: 'transferred', amount_cents: 630, stripe_account_id: 'acct_1', stripe_transfer_id: 'tr_1' },
                    { id: 'o2', album_purchase_id: 'ap', status: 'failed', amount_cents: 270, stripe_account_id: 'acct_2', stripe_transfer_id: null }],
  });
  const transfers = { tr_pack: { id: 'tr_pack', amount: 1000, amount_reversed: 0, destination: 'acct_p' }, tr_1: { id: 'tr_1', amount: 630, amount_reversed: 0, destination: 'acct_1' } };
  const reversals = [], created = [];
  let broken = false;
  const stripe = {
    disputes: { retrieve: async () => ({ status: 'needs_response' }) },
    paymentIntents: { retrieve: async id => ({ latest_charge: id === 'pi_pack' ? { transfer: 'tr_pack', application_fee_amount: 100 } : { id: 'ch' } }) },
    transfers: {
      retrieve: async id => transfers[id],
      createReversal: async (id, p) => { if (broken) throw new Error('solde insuffisant'); transfers[id].amount_reversed = transfers[id].amount; reversals.push([id, p]); },
      create: async p => { created.push(p); const t = { id: `tr_new${created.length}`, amount_reversed: 0, ...p }; transfers[t.id] = t; return t; },
      list: async ({ transfer_group }) => ({ data: Object.values(transfers).filter(t => t.transfer_group === transfer_group) }),
    },
  };
  const { send } = await loadWebhook({ db, stripe });
  const ev = (type, object) => send({ type, data: { object } });
  const pack = db.tables.pack_purchases[0], album = db.tables.album_purchases[0], [o1, o2] = db.tables.album_payouts;

  await ev('charge.refunded', { payment_intent: 'pi_pack', refunded: false });
  check('remboursement partiel : rien ne change', !pack.revoked_at && !reversals.length);
  await ev('charge.dispute.created', { payment_intent: 'pi_pack', status: 'warning_needs_response' });
  check('simple demande d\'information : rien ne change', !pack.revoked_at && !reversals.length);
  await ev('charge.refunded', { payment_intent: 'pi_pack', refunded: true });
  check('pack remboursé : accès retiré, part et commission reprises', pack.revoked_reason === 'refund' && reversals.length === 1 && reversals[0][1].refund_application_fee === true);
  await ev('charge.refunded', { payment_intent: 'pi_pack', refunded: true });
  check('événement renvoyé : pas de seconde reprise', reversals.length === 1);
  await ev('charge.dispute.closed', { payment_intent: 'pi_pack', status: 'won' });
  check('un achat remboursé ne revient pas', !!pack.revoked_at && !created.length);

  broken = true;
  let r = await ev('charge.dispute.created', { payment_intent: 'pi_alb', status: 'needs_response' });
  check('reprise refusée par Stripe : 500 (nouvel essai), accès déjà retiré', r.status === 500 && album.revoked_reason === 'dispute' && o1.status === 'transferred');
  broken = false;
  r = await ev('charge.dispute.created', { payment_intent: 'pi_alb', status: 'needs_response' });
  check('nouvel essai : parts reprises ou annulées', r.status === 200 && o1.status === 'reversed' && o2.status === 'reversed' && reversals.length === 2);
  await ev('charge.dispute.closed', { payment_intent: 'pi_alb', status: 'lost' });
  check('litige perdu : reste retiré', !!album.revoked_at);
  await ev('charge.dispute.closed', { payment_intent: 'pi_alb', status: 'won' });
  check('litige gagné : accès rendu, parts versées (même celle jamais partie)', !album.revoked_at && o1.status === 'transferred' && o2.status === 'transferred' && created.map(p => p.amount).join() === '630,270');
  stripe.disputes.retrieve = async () => ({ status: 'won' });
  await ev('charge.dispute.created', { id: 'dp', payment_intent: 'pi_alb', status: 'needs_response' });
  check('ancien litige rejoué après victoire : rien n\'est retiré', !album.revoked_at);
  stripe.disputes.retrieve = async () => ({ status: 'needs_response' });

  // Pack : litige gagné puis remboursement -> la part reversée est reprise aussi.
  Object.assign(pack, { revoked_at: null, revoked_reason: null });
  transfers.tr_pack.amount_reversed = 0; created.length = 0;
  await ev('charge.dispute.created', { payment_intent: 'pi_pack', status: 'needs_response' });
  await ev('charge.dispute.closed', { payment_intent: 'pi_pack', status: 'won' });
  await ev('charge.dispute.closed', { payment_intent: 'pi_pack', status: 'won' });
  check('litige gagné : 9 € reversés une seule fois', created.length === 1 && created[0].amount === 900 && !pack.revoked_at);
  await ev('charge.refunded', { payment_intent: 'pi_pack', refunded: true });
  check('puis remboursement : le reversement est repris', transfers.tr_new1.amount_reversed === 900);

  // Remboursement partiel déjà fait, puis litige gagné : seul ce que le litige a repris est rendu.
  Object.assign(pack, { revoked_at: null, revoked_reason: null, reversed_cents: null });
  Object.assign(transfers.tr_pack, { amount_reversed: 300 });
  for (const id of Object.keys(transfers)) if (id.startsWith('tr_new')) delete transfers[id];
  created.length = 0;
  await ev('charge.dispute.created', { payment_intent: 'pi_pack', status: 'needs_response' });
  const create = stripe.transfers.create;
  stripe.transfers.create = async () => { throw new Error('solde insuffisant'); };
  r = await ev('charge.dispute.closed', { payment_intent: 'pi_pack', status: 'won' });
  check('reversement impossible : accès rendu quand même, échec tracé, nouvel essai', r.status === 500 && !pack.revoked_at && pack.restore_error === 'solde insuffisant');
  stripe.transfers.create = create;
  await ev('charge.dispute.closed', { payment_intent: 'pi_pack', status: 'won' });
  check('nouvel essai : seulement la part reprise (600), trace effacée', created.length === 1 && created[0].amount === 600 && !pack.restore_error && !pack.revoked_reason);

  // Remboursé avant que l'achat soit enregistré : le vendeur est quand même repris.
  transfers.tr_pack.amount_reversed = 0;
  const kept = db.tables.pack_purchases.splice(0);
  for (const id of Object.keys(transfers)) if (id.startsWith('tr_new')) delete transfers[id];
  await ev('charge.refunded', { payment_intent: 'pi_pack', refunded: true });
  check('achat jamais enregistré : transfert repris', transfers.tr_pack.amount_reversed === 1000);
  db.tables.pack_purchases.push(...kept);

  // Côté base : un achat retiré ne donne plus accès.
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const pg = await freshDb();
  const U = n => `00000000-0000-0000-0000-00000000000${n}`;
  for (const n of [1, 2]) {
    await pg.query(`insert into auth.users (id, email) values ($1, $2)`, [U(n), `u${n}@x.test`]);
    await pg.query(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
  }
  const c = (await pg.query(`insert into public.composer_profiles (profile_id, plan) values ($1, 'starter') returning id`, [U(1)])).rows[0].id;
  await pg.query(`insert into public.packs (id, owner_id, title) values ('k', $1, 'k')`, [c]);
  await pg.query(`insert into public.pack_purchases (studio_id, pack_id, price_paid) values ($1, 'k', 10)`, [U(2)]);
  await pg.query(`select set_config('test.uid', $1, false)`, [U(2)]);
  const owns = async () => (await pg.query(`select public.team_owns_pack('k') v`)).rows[0].v;
  check('base : achat normal -> accès', (await owns()) === true);
  await pg.query(`update public.pack_purchases set revoked_at = now(), revoked_reason = 'refund'`);
  check('base : achat retiré -> plus d\'accès ni de bibliothèque', (await owns()) === false && (await pg.query(`select public.my_team_purchases() v`)).rows[0].v.length === 0);
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
