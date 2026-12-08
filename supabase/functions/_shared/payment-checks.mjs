// Rapprochement Stripe <-> base et texte du courriel de contrôle des paiements (utilisé par payment-watch). Lecture seule.
// Module sans dépendance, pour être testé hors Deno. Aucune donnée personnelle : des identifiants et des montants.

const GRACE = 3600; // une heure : le temps normal de traitement
const DAYS = 21; // un paiement différé peut être confirmé jusqu'à deux semaines plus tard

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
  const since = { gte: nowSeconds - DAYS * 86400 };
  const read = async query => { const { data, error } = await query; if (error) throw new Error(error.message); return data; };
  const purchaseOf = async paymentIntent => {
    for (const table of ['pack_purchases', 'album_purchases']) {
      const row = await read(db.from(table).select('id, price_paid, revoked_at, revoked_reason').eq('stripe_payment_intent_id', paymentIntent).maybeSingle());
      if (row) return row;
    }
    return null;
  };
  // Chaque contrôle est indépendant : une panne est signalée sans effacer ce que les autres ont trouvé.
  const section = async (name, run) => {
    try { await run(); } catch (e) { add('controle', name, `contrôle « ${name} » interrompu : ${e.message}`); }
  };
  const listed = async (name, list, params) => {
    const res = await all(list, params);
    if (res.truncated) add('controle', name, `trop de ${name} pour tout vérifier`);
    return res.items;
  };

  // 1. Argent encaissé par Stripe, aucun achat enregistré (webhook en panne, événement non coché…).
  await section('paiements', async () => {
    for (const s of await listed('paiements', p => stripe.checkout.sessions.list(p), { created: since, status: 'complete' })) {
      if (s.mode !== 'payment' || s.payment_status !== 'paid' || !s.payment_intent || s.created > nowSeconds - GRACE) continue;
      const row = await purchaseOf(s.payment_intent);
      if (!row) {
        const intent = await stripe.paymentIntents.retrieve(s.payment_intent, { expand: ['latest_charge.transfer'] });
        const charge = intent.latest_charge;
        if (!charge?.refunded) add('achat_manquant', s.payment_intent, `payé ${(s.amount_total / 100).toFixed(2)} € chez Stripe, absent de la base`);
        else if (charge.transfer && charge.transfer.amount_reversed < charge.transfer.amount) add('transfert_non_repris', s.payment_intent, 'remboursé, mais le vendeur a encore sa part');
      } else if (Math.round(Number(row.price_paid) * 100) !== s.amount_total) {
        add('montant', s.payment_intent, `Stripe ${(s.amount_total / 100).toFixed(2)} €, base ${Number(row.price_paid).toFixed(2)} €`);
      }
    }
  });

  // 2. Remboursements et litiges que la base n'a pas pris en compte.
  await section('remboursements', async () => {
    for (const r of await listed('remboursements', p => stripe.refunds.list(p), { created: since, expand: ['data.charge'] })) {
      if (!r.charge?.refunded || !r.payment_intent || r.created > nowSeconds - GRACE) continue;
      const row = await purchaseOf(r.payment_intent);
      if (row && !row.revoked_at) add('remboursement_non_traite', r.payment_intent, 'remboursé chez Stripe, accès toujours ouvert');
    }
  });
  await section('litiges', async () => {
    for (const d of await listed('litiges', p => stripe.disputes.list(p), { created: since })) {
      if (d.status === 'won' || d.status.startsWith('warning_') || !d.payment_intent || d.created > nowSeconds - GRACE) continue;
      const row = await purchaseOf(d.payment_intent);
      if (row && !row.revoked_at) add('litige_non_traite', d.payment_intent, `litige ${d.status}, accès toujours ouvert`);
    }
  });

  // 3. Abonnements : deux en cours pour le même compte (double débit), ou impayés.
  await section('abonnements', async () => {
    const byOwner = new Map();
    for (const sub of await listed('abonnements', p => stripe.subscriptions.list(p), { status: 'all' })) {
      if (!['active', 'trialing', 'past_due', 'unpaid'].includes(sub.status)) continue;
      const studio = sub.metadata?.studioId, composer = sub.metadata?.composerAuthId;
      if (!studio && !composer) continue;
      const owner = studio ? `studio ${studio}` : `compositeur ${composer}`;
      const entry = byOwner.get(owner) || { ids: [], table: studio ? 'studio_profiles' : 'composer_profiles', column: studio ? 'id' : 'profile_id', value: studio || composer };
      entry.ids.push(sub.id);
      byOwner.set(owner, entry);
      if (sub.status === 'past_due' || sub.status === 'unpaid') add('impaye', sub.id, `${owner} : ${sub.status}`);
    }
    for (const [owner, e] of byOwner) {
      if (e.ids.length < 2) continue;
      const row = await read(db.from(e.table).select('stripe_subscription_id').eq(e.column, e.value).maybeSingle());
      add('double_abonnement', e.ids.join(' + '), `${owner} (enregistré : ${row?.stripe_subscription_id || 'aucun'}, annuler l'autre)`);
    }
  });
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
  restitution_pack: 'Part non reversée après un litige gagné (pack)',
  restitution_album: 'Part non reversée après un litige gagné (album)',
  transfert_non_repris: 'Vente remboursée, part non reprise',
  remboursement_non_traite: 'Remboursement non pris en compte',
  litige_non_traite: 'Litige non pris en compte',
};

export function buildReport(anomalies, errors = []) {
  const count = anomalies.length + errors.length;
  const subject = count ? `LayerPitch paiements : ${count} point(s) à regarder` : 'LayerPitch paiements : rien à signaler';
  const lines = [
    ...errors.map(e => `- LE CONTRÔLE A ÉCHOUÉ : ${e}`),
    ...anomalies.map(a => `- ${LABELS[a.kind] || a.kind} — ${a.detail} [${a.kind} · ${a.ref}]`),
  ];
  const text = (lines.length ? lines.join('\n') : 'Contrôle hebdomadaire : base et Stripe concordent sur les 21 derniers jours.') +
    '\n\nCe message vient du contrôle automatique des paiements. Rien n\'a été modifié.';
  return { count, subject, text };
}
