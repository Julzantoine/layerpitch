// Rapprochement Stripe <-> base et texte du courriel de contrôle des paiements (utilisé par payment-watch). Lecture seule.
// Module sans dépendance, pour être testé hors Deno. Aucune donnée personnelle : des identifiants et des montants.

const GRACE = 3600; // une heure : le temps normal de traitement
const DAYS = 7;

async function all(list, params) {
  const out = [];
  let startingAfter;
  for (let page = 0; page < 20; page++) {
    const res = await list({ ...params, limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) });
    out.push(...res.data);
    if (!res.has_more) return { items: out, truncated: false };
    startingAfter = res.data[res.data.length - 1].id;
  }
  return { items: out, truncated: true };
}

export async function stripeAnomalies(stripe, db, nowSeconds = Math.floor(Date.now() / 1000)) {
  const found = [];
  const add = (kind, ref, detail) => found.push({ kind, ref, detail });

  // 1. Argent encaissé par Stripe, aucun achat enregistré (webhook en panne, événement non coché…).
  const sessions = await all(p => stripe.checkout.sessions.list(p), { created: { gte: nowSeconds - DAYS * 86400 }, status: 'complete' });
  if (sessions.truncated) add('controle', 'sessions', 'trop de paiements pour tout vérifier');
  for (const s of sessions.items) {
    if (s.mode !== 'payment' || s.payment_status !== 'paid' || !s.payment_intent || s.created > nowSeconds - GRACE) continue;
    const table = s.metadata?.kind === 'album' ? 'album_purchases' : 'pack_purchases';
    const { data, error } = await db.from(table).select('id, price_paid').eq('stripe_payment_intent_id', s.payment_intent).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      const intent = await stripe.paymentIntents.retrieve(s.payment_intent, { expand: ['latest_charge'] });
      if (!intent.latest_charge?.refunded) add('achat_manquant', s.payment_intent, `payé ${(s.amount_total / 100).toFixed(2)} € chez Stripe, absent de la base`);
    } else if (Math.round(Number(data.price_paid) * 100) !== s.amount_total) {
      add('montant', s.payment_intent, `Stripe ${(s.amount_total / 100).toFixed(2)} €, base ${Number(data.price_paid).toFixed(2)} €`);
    }
  }

  // 2. Abonnements : deux en cours pour le même compte (double débit), ou impayés.
  const subs = await all(p => stripe.subscriptions.list(p), { status: 'all' });
  if (subs.truncated) add('controle', 'abonnements', 'trop d\'abonnements pour tout vérifier');
  const byOwner = new Map();
  for (const sub of subs.items) {
    if (!['active', 'trialing', 'past_due', 'unpaid'].includes(sub.status)) continue;
    const owner = sub.metadata?.studioId ? `studio ${sub.metadata.studioId}` : sub.metadata?.composerAuthId ? `compositeur ${sub.metadata.composerAuthId}` : null;
    if (!owner) continue;
    byOwner.set(owner, [...(byOwner.get(owner) || []), sub.id]);
    if (sub.status === 'past_due' || sub.status === 'unpaid') add('impaye', sub.id, `${owner} : ${sub.status}`);
  }
  for (const [owner, ids] of byOwner) if (ids.length > 1) add('double_abonnement', ids.join(' + '), owner);
  return found;
}

const LABELS = {
  versement_album: 'Versement d\'album en échec ou bloqué',
  versement_credits: 'Versement de crédits en échec ou en retard',
  reprise_pack: 'Part non reprise après remboursement (pack)',
  reprise_album: 'Part non reprise après remboursement (album)',
  facture_pack: 'Facture de pack manquante',
  facture_album: 'Document d\'album manquant',
  achat_manquant: 'Paiement encaissé mais achat absent',
  montant: 'Montant différent entre Stripe et la base',
  double_abonnement: 'Deux abonnements pour un même compte',
  impaye: 'Abonnement impayé',
  controle: 'Contrôle incomplet',
};

export function buildReport(anomalies, errors = []) {
  const count = anomalies.length + errors.length;
  const subject = count ? `LayerPitch paiements : ${count} point(s) à regarder` : 'LayerPitch paiements : rien à signaler';
  const lines = [
    ...errors.map(e => `- LE CONTRÔLE A ÉCHOUÉ : ${e}`),
    ...anomalies.map(a => `- ${LABELS[a.kind] || a.kind} — ${a.detail} (${a.ref})`),
  ];
  const text = (lines.length ? lines.join('\n') : 'Contrôle hebdomadaire : base et Stripe concordent sur les 7 derniers jours.') +
    '\n\nCe message vient du contrôle automatique des paiements. Rien n\'a été modifié.';
  return { count, subject, text };
}
