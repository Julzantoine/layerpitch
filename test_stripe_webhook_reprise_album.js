// Audit paiements (8/12) : renvoyer l'événement d'un achat d'album refait seulement les versements et documents manquants,
// jamais deux fois. Vrai code du webhook, faux Stripe, fausse base.
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
(async () => {
  const { fakeDb, loadWebhook } = await import('./scripts/stripe-webhook-harness.mjs');
  const seller = n => ({ id: `composer-${n}`, profile_id: `u${n}`, stripe_connect_account_id: `acct_${n}`, billing_status: 'professionnel', billing_legal_name: `N${n}`, billing_vat_applicable: false });
  const db = fakeDb({ composer_profiles: [seller(1), seller(2)], albums: [{ id: 'al', title: 'Album' }] });
  const sent = []; let outage = true, refuse = null;
  const stripe = {
    paymentIntents: { retrieve: async () => { if (outage) throw new Error('panne'); return { latest_charge: 'ch' }; } },
    transfers: {
      list: async ({ transfer_group }) => ({ data: sent.filter(t => t.transfer_group === transfer_group) }),
      create: async p => { if (p.destination === refuse) throw new Error('compte restreint'); const t = { id: `tr_${sent.length + 1}`, ...p }; sent.push(t); return t; },
    },
  };
  const { send } = await loadWebhook({ db, stripe });
  const event = { type: 'checkout.session.completed', data: { object: { id: 'cs', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_a', amount_total: 1000, client_reference_id: 'fan', metadata: { kind: 'album', albumId: 'al', buyerId: 'fan', split: 'u1|c|7000;u2|c|3000', commissionBps: '1000', transferGroup: 'g1' } } } };
  const payouts = () => db.tables.album_payouts || [];
  const invoices = () => db.tables.invoices || [];
  let r = await send(event);
  check('panne après l\'achat : 500 (Stripe réessaie), achat gardé, rien versé', r.status === 500 && db.tables.album_purchases.length === 1 && !sent.length);
  outage = false; refuse = 'acct_2';
  r = await send(event);
  check('nouvel essai : le vendeur est payé', r.status === 200 && sent.length === 1 && sent[0].amount === 630);
  check('co-auteur refusé par Stripe : noté « failed »', payouts().find(p => p.beneficiary_profile_id === 'u2').status === 'failed');
  check('deux documents émis', invoices().length === 2);
  refuse = null;
  await send(event);
  check('renvoi : seul le versement manquant part', sent.length === 2 && sent[1].amount === 270 && payouts().every(p => p.status === 'transferred'));
  await send(event);
  check('renvoi complet : rien en double', sent.length === 2 && invoices().length === 2 && payouts().length === 2 && db.tables.album_purchases.length === 1);
  // Transfert parti mais jamais noté (écriture perdue) : retrouvé chez Stripe, pas de second envoi.
  Object.assign(payouts()[0], { status: 'pending', stripe_transfer_id: null });
  await send(event);
  check('transfert retrouvé chez Stripe : pas de double versement', sent.length === 2 && payouts()[0].stripe_transfer_id === 'tr_1');
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
