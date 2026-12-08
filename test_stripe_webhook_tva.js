// Audit paiements (8/12) : la TVA calculée par Stripe est lue dans total_details.breakdown.taxes[].rate, et le taux imprimé
// garde ses décimales. Vrai code du webhook, faux Stripe et fausse base (aucune connexion).
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
(async () => {
  const { fakeDb, loadWebhook } = await import('./scripts/stripe-webhook-harness.mjs');
  async function sale(vatApplicable, taxes) {
    const db = fakeDb({ packs: [{ id: 'p1', title: 'Pack', composer_profiles: { id: 'composer-1', billing_status: 'professionnel', billing_legal_name: 'A', billing_vat_applicable: vatApplicable } }] });
    const stripe = { checkout: { sessions: { retrieve: async () => ({ total_details: { breakdown: { taxes } } }) } } };
    const { send, drawn } = await loadWebhook({ db, stripe });
    const res = await send({ type: 'checkout.session.completed', data: { object: { id: 'cs', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_1', amount_total: 2400, metadata: { packId: 'p1', studioId: 's1' } } } });
    return { res, invoice: (db.tables.invoices || [])[0], text: drawn.join('\n') };
  }
  let r = await sale(true, [{ amount: 400, rate: { percentage: 20 }, taxability_reason: 'standard_rated' }]);
  check('vendeur assujetti : 20 % lu', r.invoice && r.invoice.vat_rate === 0.2 && Math.abs(r.invoice.amount_vat - 4) < 1e-9);
  check('taux imprimé « 20 % »', r.text.includes('TVA (20 %) : 4.00 €'));
  r = await sale(true, [{ amount: 125, rate: { percentage: 5.5 }, taxability_reason: 'reduced_rated' }]);
  check('taux réduit imprimé « 5,5 % »', r.text.includes('TVA (5,5 %)'));
  r = await sale(true, [{ amount: 0, rate: { percentage: 0 }, taxability_reason: 'reverse_charge' }]);
  check('autoliquidation conservée', r.invoice.vat_rate === 0 && r.text.includes('TVA (0 %)'));
  check('mention d\'autoliquidation imprimée sur la facture', r.text.includes('Autoliquidation par le preneur'));
  r = await sale(false, [{ amount: 400, rate: { percentage: 20 } }]);
  check('franchise en base : aucune TVA, mention 293 B', r.invoice.vat_rate === null && r.text.includes('293 B'));
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
