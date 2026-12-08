// supabase/functions/stripe-webhook/index.ts — LayerPitch, étape 4 (achat unitaire) + Stripe
// Billing compositeur (chantier 4b) + Stripe Connect/facturation légale (chantier 4 septembre).
//
// Reçoit les événements Stripe (paiement/abonnement confirmé côté Stripe, pas côté client — un
// client ne doit jamais pouvoir déclarer lui-même "j'ai payé"). Écrit avec la clé service_role
// (aucun contexte utilisateur dans un appel webhook).
//
// Vérification de signature : deux secrets possibles, l'un après l'autre. Stripe ne permet pas de
// recevoir les événements "sur le compte" (checkout.session.completed, customer.subscription.*) et
// les événements "Connect" (account.updated) sur un seul endpoint configuré -- il faut deux entrées
// d'endpoint côté dashboard Stripe (portées différentes), chacune avec son propre secret de
// signature, mais rien n'empêche les deux de pointer vers cette même URL/ce même fichier.
//
// Quatre cas distincts, tous idempotents par construction :
// - checkout.session.completed en mode 'payment' (packId/studioId dans les metadata) : achat
//   unitaire studio, upsert dans pack_purchases sur stripe_payment_intent_id (unique côté Stripe),
//   puis génération de la facture/attestation de vente (voir generateInvoiceForPurchase) --
//   seulement si l'upsert a réellement inséré une nouvelle ligne (pas un renvoi Stripe du même
//   événement), pour ne jamais générer deux factures pour un même achat.
// - checkout.session.completed en mode 'subscription' (composerAuthId/plan dans les metadata) :
//   Stripe Billing compositeur, écrit composer_profiles.plan -- idempotent par nature (un même
//   composer_profile ne peut avoir qu'un seul plan, un renvoi du même événement écrit deux fois la
//   même valeur, sans conséquence).
// - customer.subscription.deleted : annulation d'abonnement (y compris échec de paiement après
//   plusieurs tentatives côté Stripe) -- repli sur plan = 'free'. Scope volontairement simple pour
//   ce premier passage, pas de gestion fine de l'état 'past_due'.
// - account.updated (Stripe Connect) : synchronise stripe_connect_charges_enabled/payouts_enabled
//   sur composer_profiles ET studio_profiles (28/09) -- seul écrivain de ces colonnes (voir migration 20260904120000).
// - checkout.session.completed avec metadata.kind = 'album' (28/09) : achat d'album partagé -- voir handleAlbumPurchase.

import Stripe from 'npm:stripe@22.6.0';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { parseLookupKey, SELF_SERVE } from '../_shared/stripe-plans.ts';

// ---- Facturation légale : calcul TVA. Depuis le 10 septembre, hybride : Stripe Tax pour les
// compositeurs assujettis (voir resolveStripeComputedVat plus bas), franchise en base gérée à part
// pour les autres -- remplace l'ancien calcul EU/autoliquidation fait main (jamais validé par un
// expert-comptable, conservé nulle part, voir git history si besoin de le retrouver). ----

// Franchise en base (art. 293 B du CGI) : jamais de TVA, quel que soit l'acheteur -- décision
// déclarée par le compositeur lui-même (composer_profiles.billing_vat_applicable), indépendante de
// Stripe Tax (voir plus bas, hybride acté le 10 septembre).
function franchiseEnBaseVat() {
  return { rate: null as number | null, mention: 'TVA non applicable, art. 293 B du CGI (franchise en base)' };
}

// Compositeur assujetti à la TVA : lit le calcul déjà fait par Stripe Tax (automatic_tax, activé
// côté create-checkout-session UNIQUEMENT pour ces compositeurs-là) plutôt que de le refaire à la
// main -- remplace l'ancien computeVat() (règles EU/autoliquidation approximatives, jamais validées
// par un comptable). total_details.breakdown n'est pas inclus par défaut dans la charge utile du
// webhook, d'où le rechargement explicite avec expand.
//
// À VÉRIFIER avec un vrai achat test Stripe avant mise en production réelle (comme le reste de ce
// chantier) : la forme exacte de rate/taxability_reason ci-dessous est écrite d'après
// la documentation Stripe, pas rejouée contre un vrai événement reçu par ce projet. Le repli
// (breakdown absent/vide, ou taxability_reason non reconnu) affiche la TVA telle que Stripe l'a
// calculée sans mention légale particulière plutôt que de deviner -- à corriger si un vrai test
// révèle une valeur non couverte ici.
async function resolveStripeComputedVat(stripe: Stripe, sessionId: string): Promise<{ rate: number | null; mention: string | null }> {
  const expanded = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['total_details.breakdown'] });
  // deno-lint-ignore no-explicit-any -- forme exacte non garantie par les types du SDK stripe npm
  // pour ce champ imbriqué (total_details.breakdown.taxes[]), voir note ci-dessus sur la
  // vérification à faire contre un vrai événement.
  const tax = (expanded.total_details as any)?.breakdown?.taxes?.[0] as
    { amount: number; rate?: { percentage?: number | null }; taxability_reason?: string } | undefined;
  if (!tax || !tax.rate) {
    console.warn('stripe-webhook : aucune TVA calculée par Stripe pour la session', sessionId, '(à vérifier si inattendu)');
    return { rate: 0, mention: null };
  }
  // Checkout Session : chaque ligne de total_details.breakdown.taxes porte l'objet « rate » (documentation Stripe de la
  // session). L'ancien champ lu ici (tax_rate_details) n'y existe pas : toute facture sortait à 0 % (audit paiements, 8/12).
  const rate = Number(tax.rate.percentage || 0) / 100;
  const reason = tax.taxability_reason || '';
  if (reason === 'reverse_charge') {
    return { rate: 0, mention: 'Autoliquidation par le preneur — art. 283-2 du CGI (livraison intracommunautaire B2B)' };
  }
  if (reason === 'not_collecting') {
    // Pays sans immatriculation dans Stripe Tax (la France comprise si elle manque) : surtout ne rien affirmer.
    console.warn('stripe-webhook : TVA non collectée (immatriculation Stripe Tax absente ?) pour la session', sessionId);
    return { rate: 0, mention: null };
  }
  if (['zero_rated', 'not_subject_to_tax', 'product_exempt', 'customer_exempt'].includes(reason)) {
    return { rate: 0, mention: 'Exonération de TVA (calcul Stripe Tax — hors Union européenne ou cas assimilé)' };
  }
  return { rate, mention: null };
}

// ---- Facturation légale : génération du PDF (mentions minimales art. 242 nonies A CGI annexe
// II : numéro, date, identité vendeur/acheteur, description, montants HT/TVA/TTC). ----
async function buildInvoicePdf(params: {
  documentType: 'facture' | 'attestation_vente';
  invoiceNumber: string;
  packTitle: string;
  seller: { legalName: string; address: string | null; siret: string | null; vatNumber: string | null };
  buyer: { name: string | null; email: string | null; address: string | null; vatNumber: string | null };
  amountHt: number | null;
  vatRate: number | null;
  vatMention: string | null;
  amountVat: number | null;
  amountTtc: number;
}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]); // A4
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let y = 800;
  const line = (text: string, opts: { size?: number; f?: typeof font; gap?: number } = {}) => {
    page.drawText(text, { x: 50, y, size: opts.size || 11, font: opts.f || font, color: rgb(0.1, 0.1, 0.1) });
    y -= opts.gap || 18;
  };

  line(params.documentType === 'facture' ? 'FACTURE' : 'ATTESTATION DE VENTE', { size: 18, f: bold, gap: 28 });
  line(`Numéro : ${params.invoiceNumber}`, { gap: 16 });
  line(`Date : ${new Date().toLocaleDateString('fr-FR')}`, { gap: 28 });

  line('Vendeur (mandant)', { f: bold, gap: 16 });
  line(params.seller.legalName, { gap: 14 });
  if (params.seller.address) line(params.seller.address, { gap: 14 });
  if (params.seller.siret) line(`SIRET : ${params.seller.siret}`, { gap: 14 });
  if (params.seller.vatNumber) line(`N° TVA : ${params.seller.vatNumber}`, { gap: 14 });
  y -= 10;

  line('Émis par (mandataire)', { f: bold, gap: 16 });
  line('LayerPitch, pour le compte du vendeur ci-dessus (mandat de facturation, art. 289 du CGI)', { size: 9, gap: 20 });

  line('Acheteur', { f: bold, gap: 16 });
  if (params.buyer.name) line(params.buyer.name, { gap: 14 });
  if (params.buyer.email) line(params.buyer.email, { gap: 14 });
  if (params.buyer.address) line(params.buyer.address, { gap: 14 });
  if (params.buyer.vatNumber) line(`N° TVA : ${params.buyer.vatNumber}`, { gap: 14 });
  y -= 16;

  line('Désignation', { f: bold, gap: 16 });
  line(params.packTitle, { gap: 24 });

  if (params.amountHt != null) line(`Montant HT : ${params.amountHt.toFixed(2)} €`, { gap: 16 });
  if (params.vatRate != null) {
    line(`TVA (${String(Number((params.vatRate * 100).toFixed(2))).replace('.', ',')} %) : ${(params.amountVat || 0).toFixed(2)} €`, { gap: 16 });
  }
  // Mention légale (franchise en base, autoliquidation, exonération) : imprimée aussi quand un taux (0 %) est affiché.
  if (params.vatMention) line(params.vatMention, { size: 9, gap: 16 });
  line(`Total TTC : ${params.amountTtc.toFixed(2)} €`, { f: bold, size: 13, gap: 20 });

  return await doc.save();
}

// ---- Facturation légale : upload R2 (mêmes identifiants que le bucket layerpitch-media déjà en
// place, mais séparés en secrets Edge Function -- le backstage les saisit côté navigateur en
// localStorage, jamais accessibles depuis un contexte serveur). aws4fetch : signature SigV4
// minimale, sans dépendance système, cohérent avec un environnement Deno Edge Function. ----
async function uploadInvoiceToR2(pdfBytes: Uint8Array, storagePath: string) {
  const accountId = Deno.env.get('R2_ACCOUNT_ID')!;
  const client = new AwsClient({
    accessKeyId: Deno.env.get('R2_ACCESS_KEY_ID')!,
    secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY')!,
    service: 's3',
    region: 'auto',
  });
  // Seau PRIVÉ réservé aux factures (27/09), jamais R2_BUCKET : ce dernier est servi publiquement sur
  // media.layerpitch.com, et le chemin d'une facture se devine (id public du compositeur + numéro qui se suit).
  // Pas de repli sur le seau public si le secret manque : la facture échoue (achat gardé, voir plus bas).
  const bucket = Deno.env.get('R2_INVOICES_BUCKET');
  if (!bucket) throw new Error('Secret R2_INVOICES_BUCKET absent : facture non enregistrée (jamais dans le seau public).');
  const url = `https://${accountId}.r2.cloudflarestorage.com/${bucket}/${storagePath}`;
  const res = await client.fetch(url, { method: 'PUT', body: pdfBytes, headers: { 'Content-Type': 'application/pdf' } });
  if (!res.ok) throw new Error(`Upload R2 échoué (${res.status}) : ${await res.text()}`);
}

// ---- Orchestration : appelée après un upsert pack_purchases réussi qui a réellement inséré une
// nouvelle ligne (jamais sur un renvoi Stripe du même événement). N'échoue jamais le webhook --
// le paiement a eu lieu, l'achat est acquis même si la facture doit être régénérée manuellement
// plus tard (pas construit dans ce chantier, juste ne pas fermer la porte -- voir le plan). ----
async function generateInvoiceForPurchase(
  adminClient: ReturnType<typeof createClient>,
  purchase: { id: string; pack_id: string; price_paid: number },
  session: Stripe.Checkout.Session,
  stripe: Stripe,
) {
  const { data: pack, error: packError } = await adminClient
    .from('packs')
    .select(`
      title, owner_id,
      composer_profiles ( id, billing_status, billing_legal_name, billing_address, billing_siret, billing_vat_number, billing_vat_applicable )
    `)
    .eq('id', purchase.pack_id)
    .maybeSingle();
  if (packError || !pack) throw new Error(packError?.message || 'Pack introuvable pour la génération de facture.');
  const seller = pack.composer_profiles as {
    id: string; billing_status: string | null; billing_legal_name: string | null; billing_address: string | null;
    billing_siret: string | null; billing_vat_number: string | null; billing_vat_applicable: boolean | null;
  } | null;
  if (!seller || !seller.billing_status || !seller.billing_legal_name) {
    throw new Error('Profil de facturation compositeur incomplet — devrait être impossible (bloqué à la création de la session).');
  }

  const buyerDetails = session.customer_details;
  const buyerVatId = (buyerDetails?.tax_ids || []).find((t) => t.value)?.value || null;
  // Hybride (10 septembre) : Stripe Tax uniquement pour un compositeur assujetti (automatic_tax
  // activé côté create-checkout-session seulement dans ce cas) -- la franchise en base reste gérée
  // indépendamment de Stripe, jamais influencée par le pays/statut de l'acheteur.
  const vat = seller.billing_vat_applicable
    ? await resolveStripeComputedVat(stripe, session.id)
    : franchiseEnBaseVat();

  const amountTtc = purchase.price_paid;
  const amountHt = vat.rate != null ? amountTtc / (1 + vat.rate) : null;
  const amountVat = amountHt != null && vat.rate != null ? amountTtc - amountHt : null;

  const { data: invoiceNumberRaw, error: numberError } = await adminClient.rpc('next_invoice_number', { p_composer_id: seller.id });
  if (numberError || invoiceNumberRaw == null) throw new Error(numberError?.message || 'Échec de numérotation de facture.');
  const invoiceNumber = `LP-${seller.id.slice(0, 8)}-${String(invoiceNumberRaw).padStart(5, '0')}`;
  const documentType: 'facture' | 'attestation_vente' = seller.billing_status === 'professionnel' ? 'facture' : 'attestation_vente';

  const pdfBytes = await buildInvoicePdf({
    documentType,
    invoiceNumber,
    packTitle: pack.title,
    seller: {
      legalName: seller.billing_legal_name,
      address: seller.billing_address,
      siret: seller.billing_siret,
      vatNumber: seller.billing_vat_number,
    },
    buyer: {
      name: buyerDetails?.name || null,
      email: buyerDetails?.email || null,
      address: buyerDetails?.address
        ? [buyerDetails.address.line1, buyerDetails.address.postal_code, buyerDetails.address.city, buyerDetails.address.country].filter(Boolean).join(', ')
        : null,
      vatNumber: buyerVatId,
    },
    amountHt, vatRate: vat.rate, vatMention: vat.mention, amountVat, amountTtc,
  });

  const storagePath = `invoices/${seller.id}/${invoiceNumber}.pdf`;
  await uploadInvoiceToR2(pdfBytes, storagePath);

  const { data: invoiceRow, error: invoiceError } = await adminClient
    .from('invoices')
    .insert({
      purchase_id: purchase.id,
      composer_id: seller.id,
      invoice_number: invoiceNumber,
      document_type: documentType,
      pdf_storage_path: storagePath,
      seller_snapshot: seller,
      buyer_snapshot: buyerDetails,
      amount_ht: amountHt,
      vat_rate: vat.rate,
      amount_vat: amountVat,
      amount_ttc: amountTtc,
    })
    .select('id')
    .single();
  if (invoiceError || !invoiceRow) throw new Error(invoiceError?.message || 'Échec d\'insertion de la facture.');

  await adminClient.from('pack_purchases').update({ invoice_id: invoiceRow.id }).eq('id', purchase.id);
}

// ---- Bundle compositeur + studio (D19, 28/09) ----
// Studio payant activé : chaque compte de l'équipe qui a un abonnement compositeur reçoit la réduction (coupon
// STRIPE_BUNDLE_COUPON_ID). Studio résilié : la réduction est retirée. Échecs journalisés, jamais bloquants.
async function applyBundleForStudio(adminClient: ReturnType<typeof createClient>, stripe: Stripe, studioId: string, active: boolean) {
  const coupon = Deno.env.get('STRIPE_BUNDLE_COUPON_ID');
  if (!coupon) return;
  const { data: accounts } = await adminClient.rpc('studio_accounts', { p_studio_id: studioId });
  const ids = (accounts || []).map((a: { profile_id: string }) => a.profile_id);
  if (!ids.length) return;
  const { data: composers } = await adminClient.from('composer_profiles')
    .select('id, profile_id, stripe_subscription_id, bundle_discount_active').in('profile_id', ids).eq('subscription_status', 'active').not('stripe_subscription_id', 'is', null);
  for (const c of composers || []) {
    if (!!c.bundle_discount_active === active) continue;
    // Retrait : un autre studio payant ne peut pas exister pour ce compte (un compte = un seul studio), on retire donc.
    await stripe.subscriptions.update(c.stripe_subscription_id, { discounts: active ? [{ coupon }] : [] });
    await adminClient.from('composer_profiles').update({ bundle_discount_active: active }).eq('id', c.id);
  }
}

// ---- Achat d'album partagé (chantier profils et permissions, étape 4b, 28/09) ----
// Session créée par create-album-checkout-session (metadata.kind = 'album', instantané de la répartition dans
// metadata.split = « profil|c ou s|parts ; … », commission du palier du vendeur dans metadata.commissionBps).
// Le compte paie-t-il déjà un AUTRE abonnement encore en cours chez Stripe ? (deux onglets de paiement). Vérifié chez Stripe :
// la base seule pourrait avoir manqué une résiliation. En cas de doute, le nouvel abonnement est enregistré.
async function paysAnotherSubscription(stripe: Stripe, existing: string | null | undefined, incoming: string): Promise<boolean> {
  if (!existing || existing === incoming) return false;
  try { return ['active', 'trialing', 'past_due'].includes((await stripe.subscriptions.retrieve(existing)).status); }
  catch (_e) { return false; }
}

// Vérification de confort : si Stripe ne répond pas, le traitement normal continue.
async function alreadyTakenBack(stripe: Stripe, paymentIntent: string): Promise<boolean> {
  try {
    const intent = await stripe.paymentIntents.retrieve(paymentIntent, { expand: ['latest_charge'] });
    const charge = intent.latest_charge as Stripe.Charge | null;
    if (charge?.refunded) return true;
    if (!charge?.disputed) return false;
    const disputes = await stripe.disputes.list({ payment_intent: paymentIntent, limit: 10 });
    return disputes.data.some((d) => d.status !== 'won' && !d.status.startsWith('warning_'));
  } catch (_e) { return false; }
}

// Reprend au vendeur ce qu'il détient encore sur un paiement « à destination » (pack) : le transfert d'origine et sa
// commission, puis les éventuels reversements d'après litige (transfer_group « restore_… »). Sans effet sur un paiement sans
// transfert (abonnement, album). keep() reçoit, AVANT toute reprise, la somme nette qui va être reprise.
async function takeBackDestination(stripe: Stripe, paymentIntent: string, keep?: (cents: number) => Promise<void>) {
  const intent = await stripe.paymentIntents.retrieve(paymentIntent, { expand: ['latest_charge'] });
  const charge = intent.latest_charge as Stripe.Charge | null;
  const transferId = typeof charge?.transfer === 'string' ? charge.transfer : charge?.transfer?.id;
  if (!transferId) return;
  const transfer = await stripe.transfers.retrieve(transferId);
  const feeId = typeof charge?.application_fee === 'string' ? charge.application_fee : charge?.application_fee?.id;
  const fee = feeId ? await stripe.applicationFees.retrieve(feeId) : null;
  const feeHeld = fee ? fee.amount - fee.amount_refunded : (charge?.application_fee_amount || 0);
  const restored = (await stripe.transfers.list({ transfer_group: `restore_${paymentIntent}`, limit: 100 })).data;
  const originalHeld = transfer.amount - transfer.amount_reversed;
  const held = Math.max(0, originalHeld > 0 ? originalHeld - feeHeld : 0) + restored.reduce((n, t) => n + t.amount - t.amount_reversed, 0);
  if (keep && held > 0) await keep(held);
  if (originalHeld > 0) {
    await stripe.transfers.createReversal(transferId, { refund_application_fee: true }, { idempotencyKey: `revoke_${transferId}_${transfer.amount_reversed}` });
  } else if (feeId && feeHeld > 0) {
    // Transfert déjà annulé à la main : la commission doit l'être aussi, sinon le vendeur est débité du prix entier.
    await stripe.applicationFees.createRefund(feeId, {}, { idempotencyKey: `revoke_fee_${feeId}` });
  }
  for (const t of restored) {
    if (t.amount_reversed < t.amount) await stripe.transfers.createReversal(t.id, {}, { idempotencyKey: `revoke_${t.id}_${t.amount_reversed}` });
  }
}

// REMBOURSEMENT ou LITIGE (audit paiements du 8/12 ; règle : l'accès est retiré et la part du vendeur reprise). L'achat et ses
// factures restent en base, marqués revoked_at. Chaque reprise vérifie d'abord ce qui l'a déjà été (case « annuler le
// transfert » du tableau de bord, renvoi de l'événement). Un échec Stripe remonte : réponse 500, Stripe réessaie.
// deno-lint-ignore no-explicit-any
async function revokePurchase(adminClient: any, stripe: Stripe, paymentIntent: string, reason: 'refund' | 'dispute') {
  const mark = { revoked_at: new Date().toISOString(), revoked_reason: reason };
  const { data: pack, error: packError } = await adminClient.from('pack_purchases').select('id, revoked_at, reversed_cents').eq('stripe_payment_intent_id', paymentIntent).maybeSingle();
  if (packError) throw new Error(packError.message);
  if (pack) {
    if (!pack.revoked_at) {
      const { error } = await adminClient.from('pack_purchases').update(mark).eq('id', pack.id);
      if (error) throw new Error(error.message);
    }
    try {
      await takeBackDestination(stripe, paymentIntent, async (cents) => {
        if (pack.reversed_cents) return; // un nouvel essai ne doit pas écraser la somme notée la première fois
        const { error } = await adminClient.from('pack_purchases').update({ reversed_cents: cents }).eq('id', pack.id);
        if (error) throw new Error(error.message);
      });
      await adminClient.from('pack_purchases').update({ revoke_error: null, restore_error: null }).eq('id', pack.id);
    } catch (err) {
      // Trace durable : Stripe abandonne ses essais après environ 3 jours.
      await adminClient.from('pack_purchases').update({ revoke_error: String((err as Error)?.message || err).slice(0, 500) }).eq('id', pack.id);
      throw err;
    }
    return;
  }
  const { data: album, error: albumError } = await adminClient.from('album_purchases').select('id, revoked_at').eq('stripe_payment_intent_id', paymentIntent).maybeSingle();
  if (albumError) throw new Error(albumError.message);
  if (!album) {
    // Abonnement, ou achat jamais enregistré (webhook en retard) : un vendeur peut quand même avoir été payé.
    await takeBackDestination(stripe, paymentIntent);
    console.warn('stripe-webhook : remboursement ou litige sans achat enregistré', paymentIntent);
    return;
  }
  if (!album.revoked_at) {
    const { error } = await adminClient.from('album_purchases').update(mark).eq('id', album.id);
    if (error) throw new Error(error.message);
  }
  const { data: payouts, error: payoutsError } = await adminClient.from('album_payouts').select('id, status, stripe_transfer_id, beneficiary_profile_id, beneficiary_role, reversed_cents').eq('album_purchase_id', album.id);
  if (payoutsError) throw new Error(payoutsError.message);
  const failures: string[] = [];
  for (const payout of payouts || []) {
    if (payout.status === 'reversed') continue;
    try {
      let transferId = payout.stripe_transfer_id;
      if (!transferId) {
        // Versement parti chez Stripe mais jamais noté ici : le retrouver avant de le déclarer repris.
        const intent = await stripe.paymentIntents.retrieve(paymentIntent, { expand: ['latest_charge'] });
        const group = (intent.latest_charge as Stripe.Charge | null)?.transfer_group;
        const sent = group ? await stripe.transfers.list({ transfer_group: group, limit: 100 }) : { data: [] };
        transferId = sent.data.find((t) => t.metadata?.beneficiary === payout.beneficiary_profile_id && t.metadata?.role === payout.beneficiary_role)?.id || null;
      }
      if (transferId) {
        const transfer = await stripe.transfers.retrieve(transferId);
        const held = transfer.amount - transfer.amount_reversed;
        if (held > 0) {
          if (!payout.reversed_cents) {
            const { error } = await adminClient.from('album_payouts').update({ reversed_cents: held }).eq('id', payout.id);
            if (error) throw new Error(error.message);
          }
          await stripe.transfers.createReversal(transferId, {}, { idempotencyKey: `revoke_${transferId}_${transfer.amount_reversed}` });
        }
      }
      const { error } = await adminClient.from('album_payouts').update({ status: 'reversed', error: null, ...(transferId ? { stripe_transfer_id: transferId } : {}) }).eq('id', payout.id);
      if (error) throw new Error(error.message);
    } catch (err) {
      failures.push(String((err as Error)?.message || err));
    }
  }
  if (failures.length) throw new Error(`reprise incomplète : ${failures.join(' ; ')}`);
}

// Litige GAGNÉ. L'accès revient D'ABORD (revoked_reason reste 'dispute' tant que l'argent n'est pas reversé : un nouvel essai
// reprend là). Chaque échec laisse une trace lue par le contrôle quotidien. Seul ce que le litige avait repris est rendu.
// Un achat remboursé, lui, ne revient jamais.
// deno-lint-ignore no-explicit-any
async function restorePurchase(adminClient: any, stripe: Stripe, paymentIntent: string) {
  const must = <T>(res: { data: T; error: { message: string } | null }): T => { if (res.error) throw new Error(res.error.message); return res.data; };
  const pack = must<any>(await adminClient.from('pack_purchases').select('id, revoked_reason, reversed_cents').eq('stripe_payment_intent_id', paymentIntent).maybeSingle());
  if (pack?.revoked_reason === 'dispute') {
    must(await adminClient.from('pack_purchases').update({ revoked_at: null, revoke_error: null }).eq('id', pack.id));
    try {
      const intent = await stripe.paymentIntents.retrieve(paymentIntent, { expand: ['latest_charge'] });
      const charge = intent.latest_charge as Stripe.Charge | null;
      const transferId = typeof charge?.transfer === 'string' ? charge.transfer : charge?.transfer?.id;
      if (transferId && pack.reversed_cents > 0) {
        const transfer = await stripe.transfers.retrieve(transferId);
        const previous = (await stripe.transfers.list({ transfer_group: `restore_${paymentIntent}`, limit: 100 })).data;
        if (!previous.some((t) => t.amount_reversed < t.amount)) {
          await stripe.transfers.create({ amount: pack.reversed_cents, currency: 'eur', destination: transfer.destination as string, transfer_group: `restore_${paymentIntent}`, metadata: { restoredFrom: transferId } },
            { idempotencyKey: `restore_${paymentIntent}_${previous.length}` });
        }
      }
    } catch (err) {
      await adminClient.from('pack_purchases').update({ restore_error: String((err as Error)?.message || err).slice(0, 500) }).eq('id', pack.id);
      throw err;
    }
    must(await adminClient.from('pack_purchases').update({ revoked_reason: null, reversed_cents: null, restore_error: null }).eq('id', pack.id));
    return;
  }
  const album = must<any>(await adminClient.from('album_purchases').select('id, revoked_reason').eq('stripe_payment_intent_id', paymentIntent).maybeSingle());
  if (album?.revoked_reason !== 'dispute') return;
  must(await adminClient.from('album_purchases').update({ revoked_at: null }).eq('id', album.id));
  const payouts = must<any[]>(await adminClient.from('album_payouts').select('id, status, amount_cents, stripe_account_id, stripe_transfer_id, reversed_cents').eq('album_purchase_id', album.id));
  const failures: string[] = [];
  for (const payout of payouts || []) {
    if (payout.status !== 'reversed') continue;
    try {
      let transferId = payout.stripe_transfer_id;
      // Déjà versée avant le litige : on rend ce qui a été repris. Jamais versée : sa part entière, tout de suite (un litige
      // dure trop longtemps pour compter sur le bouton « Renvoyer » de Stripe).
      const amount = transferId ? (payout.reversed_cents || 0) : payout.amount_cents;
      const destination = transferId ? (await stripe.transfers.retrieve(transferId)).destination as string : payout.stripe_account_id;
      if (amount > 0 && destination) {
        const transfer = await stripe.transfers.create({ amount, currency: 'eur', destination, metadata: { restoredFrom: transferId || '', payout: payout.id } },
          { idempotencyKey: `restore_${payout.id}_${transferId || 'first'}` });
        transferId = transfer.id;
      }
      must(await adminClient.from('album_payouts').update({ status: transferId ? 'transferred' : 'failed', stripe_transfer_id: transferId, reversed_cents: null, error: null }).eq('id', payout.id));
    } catch (err) {
      const message = String((err as Error)?.message || err);
      // Reste « reversed » sur un achat redevenu actif : le contrôle quotidien le signale.
      await adminClient.from('album_payouts').update({ error: `reversement après litige : ${message}`.slice(0, 500) }).eq('id', payout.id);
      failures.push(message);
    }
  }
  if (failures.length) throw new Error(`restitution incomplète : ${failures.join(' ; ')}`);
  must(await adminClient.from('album_purchases').update({ revoked_reason: null }).eq('id', album.id));
}

// 1. album_purchases (idempotent sur stripe_payment_intent_id) ; 2. pour chaque bénéficiaire, seulement ce qui MANQUE : un transfert
// Stripe par bénéficiaire (source_transaction = le paiement, clé d'idempotence par bénéficiaire), tracé dans
// album_payouts ; 3. un document (facture ou attestation) par bénéficiaire, pour SA part du prix payé.
// Un transfert ou une facture qui échoue ne fait pas échouer le webhook (l'achat est acquis) : l'échec est noté dans
// album_payouts.status = 'failed'.
// REPRISE (audit paiements, 8/12) : renvoyer l'événement (bouton « Renvoyer » dans Stripe, ou nouvel essai automatique après
// une panne) refait uniquement les transferts et documents absents. Rien n'est versé deux fois : statut en base, recherche du
// transfert chez Stripe (transfer_group), puis clé d'idempotence.
type SplitEntry = { profileId: string; role: 'composer' | 'studio'; shareBps: number };
function parseSplit(raw: string | undefined): SplitEntry[] {
  return String(raw || '').split(';').filter(Boolean).map(x => {
    const [profileId, r, bps] = x.split('|');
    return { profileId, role: r === 's' ? 'studio' : 'composer', shareBps: Number(bps) } as SplitEntry;
  }).filter(e => e.profileId && e.shareBps > 0);
}
// Montants en centimes : commission sur le total, reste partagé selon les parts ; les centimes d'arrondi vont au vendeur
// (première entrée de l'instantané).
function splitAmounts(totalCents: number, commissionBps: number, split: SplitEntry[]) {
  const commission = Math.round(totalCents * commissionBps / 10000);
  const distributable = totalCents - commission;
  const amounts = split.map(e => Math.floor(distributable * e.shareBps / 10000));
  const rest = distributable - amounts.reduce((a, b) => a + b, 0);
  if (amounts.length) amounts[0] += rest;
  return { commission, amounts };
}
async function beneficiaryProfile(adminClient: ReturnType<typeof createClient>, e: SplitEntry) {
  const table = e.role === 'studio' ? 'studio_profiles' : 'composer_profiles';
  const { data } = await adminClient.from(table)
    .select('id, stripe_connect_account_id, billing_status, billing_legal_name, billing_address, billing_siret, billing_vat_number, billing_vat_applicable')
    .eq('profile_id', e.profileId).maybeSingle();
  return data as null | { id: string; stripe_connect_account_id: string | null; billing_status: string | null; billing_legal_name: string | null;
    billing_address: string | null; billing_siret: string | null; billing_vat_number: string | null; billing_vat_applicable: boolean | null };
}
async function handleAlbumPurchase(adminClient: ReturnType<typeof createClient>, stripe: Stripe, session: Stripe.Checkout.Session): Promise<Response | null> {
  const md = session.metadata || {};
  const albumId = md.albumId;
  let buyerId = md.buyerId || session.client_reference_id;
  // Visiteur sans compte (29/09) : l'achat est rattaché au compte de son adresse, créé au besoin (sans mot de passe) ; un lien
  // de connexion lui est envoyé pour retrouver l'album. Une erreur d'envoi ne défait pas la vente (l'argent est déjà pris).
  if (!buyerId && md.buyerEmail) {
    const { data: existing } = await adminClient.rpc('user_id_by_email', { p_email: md.buyerEmail });
    if (existing) buyerId = existing as string;
    else {
      const { data: created, error: createError } = await adminClient.auth.admin.createUser({ email: md.buyerEmail, email_confirm: true });
      if (createError || !created?.user) { console.error('album guest account creation failed:', createError?.message); return new Response(JSON.stringify({ error: 'account creation failed' }), { status: 500, headers: { 'Content-Type': 'application/json' } }); }
      buyerId = created.user.id;
    }
  }
  if (!albumId || !buyerId) return null;
  const totalCents = session.amount_total || 0;
  const { data: rows, error: insertError } = await adminClient.from('album_purchases').upsert({
    buyer_id: buyerId, album_id: albumId, price_paid: totalCents / 100,
    stripe_payment_intent_id: session.payment_intent as string, is_test: false,
  }, { onConflict: 'stripe_payment_intent_id', ignoreDuplicates: true }).select('id');
  if (insertError) {
    console.error('album_purchases upsert failed:', insertError.message);
    return new Response(JSON.stringify({ error: insertError.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
  let purchase = rows && rows[0];
  if (purchase && !md.buyerId && !session.client_reference_id && md.buyerEmail) {
    // Lien de connexion du visiteur : à la première réception seulement.
    try { await adminClient.auth.signInWithOtp({ email: md.buyerEmail, options: { emailRedirectTo: 'https://beta.layerpitch.com/mes-albums.html?purchased=1' } }); }
    catch (e) { console.error('album guest login link failed:', (e as Error).message); }
  }
  if (!purchase) {
    // Achat déjà enregistré : on reprend là où le traitement s'était arrêté.
    const { data: existingPurchase, error: readError } = await adminClient.from('album_purchases').select('id, revoked_at')
      .eq('stripe_payment_intent_id', session.payment_intent as string).maybeSingle();
    if (readError || !existingPurchase) {
      return new Response(JSON.stringify({ error: readError?.message || 'purchase not found' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
    if (existingPurchase.revoked_at) return null; // remboursé ou contesté : plus aucun versement
    purchase = existingPurchase;
  }

  const split = parseSplit(md.split);
  const { amounts } = splitAmounts(totalCents, Number(md.commissionBps || 0), split);
  const pi = await stripe.paymentIntents.retrieve(session.payment_intent as string);
  const chargeId = typeof pi.latest_charge === 'string' ? pi.latest_charge : pi.latest_charge?.id;
  const { data: album } = await adminClient.from('albums').select('title').eq('id', albumId).maybeSingle();
  const vatFromStripe = session.automatic_tax?.enabled ? await resolveStripeComputedVat(stripe, session.id).catch(() => null) : null;

  for (let i = 0; i < split.length; i++) {
    const e = split[i];
    const amount = amounts[i];
    const profile = await beneficiaryProfile(adminClient, e);
    const base = { album_purchase_id: purchase.id, beneficiary_profile_id: e.profileId, beneficiary_role: e.role, share_bps: e.shareBps, amount_cents: amount, stripe_account_id: profile?.stripe_connect_account_id || null };
    const { error: payoutError } = await adminClient.from('album_payouts').upsert(base, { onConflict: 'album_purchase_id,beneficiary_profile_id,beneficiary_role', ignoreDuplicates: true });
    const { data: payout, error: payoutReadError } = await adminClient.from('album_payouts').select('id, status')
      .eq('album_purchase_id', purchase.id).eq('beneficiary_profile_id', e.profileId).eq('beneficiary_role', e.role).maybeSingle();
    // Sans trace en base, aucun argent ne part : 500, Stripe réessaiera.
    if (payoutError || payoutReadError || !payout) throw new Error(payoutError?.message || payoutReadError?.message || 'versement non enregistré');
    if (payout.status !== 'transferred') {
      try {
        if (!profile?.stripe_connect_account_id) throw new Error('compte Stripe du bénéficiaire introuvable');
        if (!chargeId) throw new Error('paiement Stripe introuvable');
        let transferId: string | null = null;
        if (amount > 0) {
          // Déjà parti chez Stripe mais pas noté ici ? (la clé d'idempotence ne dure que 24 h)
          const sent = md.transferGroup ? await stripe.transfers.list({ transfer_group: md.transferGroup, limit: 100 }) : { data: [] };
          const already = sent.data.find((t) => t.metadata?.beneficiary === e.profileId && t.metadata?.role === e.role);
          const transfer = already || await stripe.transfers.create({
            amount, currency: 'eur', destination: profile.stripe_connect_account_id, source_transaction: chargeId,
            transfer_group: md.transferGroup || undefined,
            metadata: { albumId, albumPurchaseId: purchase.id, beneficiary: e.profileId, role: e.role },
          }, { idempotencyKey: `album_${session.payment_intent}_${e.profileId}_${e.role}` });
          transferId = transfer.id;
        }
        const { error: noteError } = await adminClient.from('album_payouts')
          .update({ stripe_transfer_id: transferId, stripe_account_id: profile.stripe_connect_account_id, status: 'transferred', error: null }).eq('id', payout.id);
        if (noteError) throw new Error(noteError.message);
      } catch (err) {
        console.error('album transfer failed:', (err as Error)?.message || err);
        await adminClient.from('album_payouts').update({ status: 'failed', error: String((err as Error)?.message || err).slice(0, 500) }).eq('id', payout.id).neq('status', 'transferred');
      }
    }
    // Document du bénéficiaire pour SA part du prix payé (avant commission : la commission est la rémunération du
    // mandataire, facturée à part). TVA : calcul Stripe si le bénéficiaire est assujetti, sinon franchise en base.
    try {
      if (!profile || !profile.billing_status || !profile.billing_legal_name) throw new Error('profil de facturation incomplet');
      const { data: issued, error: issuedError } = await adminClient.from('invoices').select('id')
        .eq('album_purchase_id', purchase.id).eq(e.role === 'studio' ? 'studio_id' : 'composer_id', profile.id).maybeSingle();
      if (issuedError) throw new Error(issuedError.message);
      if (issued) continue; // document déjà émis : pas de second numéro
      const shareTtc = Math.round(totalCents * e.shareBps / 10000) / 100;
      const vat = profile.billing_vat_applicable && vatFromStripe ? vatFromStripe : franchiseEnBaseVat();
      const amountHt = vat.rate != null ? shareTtc / (1 + vat.rate) : null;
      const amountVat = amountHt != null && vat.rate != null ? shareTtc - amountHt : null;
      const rpcName = e.role === 'studio' ? 'next_studio_invoice_number' : 'next_invoice_number';
      const rpcArg = e.role === 'studio' ? { p_studio_id: profile.id } : { p_composer_id: profile.id };
      const { data: n, error: nError } = await adminClient.rpc(rpcName, rpcArg);
      if (nError || n == null) throw new Error(nError?.message || 'numérotation impossible');
      const invoiceNumber = `LP-${profile.id.slice(0, 8)}-${String(n).padStart(5, '0')}`;
      const documentType: 'facture' | 'attestation_vente' = profile.billing_status === 'professionnel' ? 'facture' : 'attestation_vente';
      const buyer = session.customer_details;
      const pdf = await buildInvoicePdf({
        documentType, invoiceNumber,
        packTitle: `Album « ${album?.title || albumId} » — part de ${(e.shareBps / 100).toLocaleString('fr-FR')} %`,
        seller: { legalName: profile.billing_legal_name, address: profile.billing_address, siret: profile.billing_siret, vatNumber: profile.billing_vat_number },
        buyer: {
          name: buyer?.name || null, email: buyer?.email || null,
          address: buyer?.address ? [buyer.address.line1, buyer.address.postal_code, buyer.address.city, buyer.address.country].filter(Boolean).join(', ') : null,
          vatNumber: (buyer?.tax_ids || []).find((t) => t.value)?.value || null,
        },
        amountHt, vatRate: vat.rate, vatMention: vat.mention, amountVat, amountTtc: shareTtc,
      });
      const storagePath = `invoices/${profile.id}/${invoiceNumber}.pdf`;
      await uploadInvoiceToR2(pdf, storagePath);
      const { error: invError } = await adminClient.from('invoices').insert({
        album_purchase_id: purchase.id, beneficiary_profile_id: e.profileId,
        composer_id: e.role === 'composer' ? profile.id : null, studio_id: e.role === 'studio' ? profile.id : null,
        invoice_number: invoiceNumber, document_type: documentType, pdf_storage_path: storagePath,
        seller_snapshot: profile, buyer_snapshot: buyer, amount_ht: amountHt, vat_rate: vat.rate, amount_vat: amountVat, amount_ttc: shareTtc,
      });
      if (invError) throw new Error(invError.message);
    } catch (err) {
      console.error('album invoice failed:', (err as Error)?.message || err);
    }
  }
  return null;
}

Deno.serve(async (req) => {
  const signature = req.headers.get('stripe-signature');
  const body = await req.text();

  // apiVersion explicite ≥ 2025-03-31.basil requis pour Managed Payments — voir
  // create-checkout-session pour le détail (le SDK stripe npm fige toujours une version par
  // défaut, ne pas la préciser ne suffit pas).
  const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2025-03-31.basil' });
  const platformSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')!;
  const connectSecret = Deno.env.get('STRIPE_CONNECT_WEBHOOK_SECRET'); // second endpoint côté
  // dashboard Stripe ("Listen to → Events on Connected accounts"), secret distinct -- Stripe ne
  // permet pas un seul endpoint pour les deux portées, mais les deux peuvent pointer vers cette
  // même URL.
  let event: Stripe.Event;
  let viaConnectEndpoint = false;
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature!, platformSecret);
  } catch (platformErr) {
    if (!connectSecret) {
      console.error('stripe-webhook: signature', platformErr); // M7 : détail en journal, pas dans la réponse
      return new Response('Signature invalide', { status: 400 });
    }
    try {
      event = await stripe.webhooks.constructEventAsync(body, signature!, connectSecret);
      viaConnectEndpoint = true;
    } catch (connectErr) {
      console.error('stripe-webhook: signature (Connect)', connectErr);
      return new Response('Signature invalide', { status: 400 });
    }
  }

  // Sécurité (audit 16/11, I2) : un événement venu du compte Stripe d'un compositeur (adresse « comptes connectés »,
  // ou event.account renseigné) se passe sur SON compte, pas sur celui de LayerPitch. Un compositeur pourrait sinon
  // créer chez lui une session de paiement portant nos métadonnées (abonnement, achat de pack…) et se faire créditer
  // par ce webhook. Seul account.updated (état de son compte Connect) nous concerne ; tout le reste est ignoré. Nos
  // propres ventes passent par des paiements « à destination » (create-checkout-session : transfer_data) et arrivent
  // donc sur l'adresse principale, sans event.account.
  if ((viaConnectEndpoint || event.account) && event.type !== 'account.updated') {
    return new Response(JSON.stringify({ received: true, ignored: 'connected-account event' }), { headers: { 'Content-Type': 'application/json' } });
  }

  const adminClient = createClient(
    Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  // Paiement différé (prélèvement, virement) : « completed » arrive AVANT l'encaissement, avec payment_status = 'unpaid'.
  // Rien n'est alors accordé ni versé ; Stripe envoie checkout.session.async_payment_succeeded quand l'argent est là (événement
  // à cocher sur l'adresse webhook principale). 'no_payment_required' (code promo à 100 %) reste accepté.
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.payment_status === 'unpaid') {
      return new Response(JSON.stringify({ received: true, ignored: 'payment pending' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (session.mode === 'subscription') {
      // Abonnement STUDIO (28/09, chantier profils et permissions) : palier, état, ids Stripe ; puis bundle (D19) pour
      // les comptes de l'équipe qui ont un abonnement compositeur. Les crédits sont donnés à invoice.paid (ci-dessous).
      if (session.metadata?.kind === 'studio') {
        const studioId = session.metadata.studioId;
        const plan = session.metadata.plan;
        const { data: registered } = studioId ? await adminClient.from('studio_profiles').select('stripe_subscription_id').eq('id', studioId).maybeSingle() : { data: null };
        if (await paysAnotherSubscription(stripe, registered?.stripe_subscription_id, session.subscription as string)) {
          console.error('stripe-webhook : second abonnement studio payé, à annuler dans Stripe', studioId, session.subscription);
        } else if (studioId && (plan === 'indie' || plan === 'aa')) {
          const { error: studioError } = await adminClient.from('studio_profiles').update({
            plan, subscription_status: 'active', stripe_subscription_id: session.subscription as string,
            stripe_customer_id: session.customer as string, subscription_cancel_at: null,
          }).eq('id', studioId);
          if (studioError) {
            console.error('studio_profiles plan update failed:', studioError.message);
            return new Response(JSON.stringify({ error: studioError.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
          }
          await applyBundleForStudio(adminClient, stripe, studioId, true).catch(e => console.error('bundle apply failed:', e?.message || e));
        }
        return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      const composerAuthId = session.metadata?.composerAuthId || session.client_reference_id;
      const plan = session.metadata?.plan;
      const { data: registered } = composerAuthId ? await adminClient.from('composer_profiles').select('stripe_subscription_id').eq('profile_id', composerAuthId).maybeSingle() : { data: null };
      if (await paysAnotherSubscription(stripe, registered?.stripe_subscription_id, session.subscription as string)) {
        console.error('stripe-webhook : second abonnement compositeur payé, à annuler dans Stripe', composerAuthId, session.subscription);
      } else if (composerAuthId && (plan === 'starter' || plan === 'pro')) {
        const { error: planError } = await adminClient
          .from('composer_profiles')
          .update({
            plan, stripe_subscription_id: session.subscription as string, bundle_discount_active: session.metadata?.bundle === '1',
            subscription_status: 'active', stripe_customer_id: session.customer as string, subscription_cancel_at: null,
          })
          .eq('profile_id', composerAuthId);
        if (planError) {
          console.error('composer_profiles.plan update failed:', planError.message);
          return new Response(JSON.stringify({ error: planError.message }), {
            status: 500, headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    // Remboursé AVANT que cet événement soit traité (nouvel essai tardif) : ne rien accorder ni verser.
    if (session.payment_intent && await alreadyTakenBack(stripe, session.payment_intent as string)) {
      return new Response(JSON.stringify({ received: true, ignored: 'already refunded or disputed' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    // Achat d'album (partagé entre plusieurs bénéficiaires, étape 4b du chantier profils et permissions, 28/09).
    if (session.metadata?.kind === 'album') {
      const albumResponse = await handleAlbumPurchase(adminClient, stripe, session);
      return albumResponse || new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    // Sinon : achat unitaire studio (mode 'payment').
    const packId = session.metadata?.packId;
    const studioId = session.metadata?.studioId || session.client_reference_id;

    if (packId && studioId) {
      // Idempotence : upsert sur la contrainte unique stripe_payment_intent_id (voir migration
      // 20260831120526) — Stripe peut renvoyer le même événement plusieurs fois, ignoreDuplicates
      // fait qu'un deuxième envoi du même paiement n'écrit rien de plus, sans race condition entre
      // un SELECT et un INSERT séparés. .select() ajouté : une ligne renvoyée = insertion réelle
      // (RETURNING ne renvoie rien sur un conflit ignoré) -- signal utilisé pour ne générer la
      // facture qu'une seule fois, jamais sur un renvoi du même événement.
      const { data: purchaseRows, error: insertError } = await adminClient.from('pack_purchases').upsert({
        studio_id: studioId,
        pack_id: packId,
        price_paid: (session.amount_total || 0) / 100,
        stripe_payment_intent_id: session.payment_intent as string,
      }, { onConflict: 'stripe_payment_intent_id', ignoreDuplicates: true }).select('id, pack_id, price_paid');
      // Ne jamais avaler silencieusement une erreur d'écriture ici (trouvé en test réel : un achat
      // payé chez Stripe mais jamais enregistré côté LayerPitch, sans aucune trace). 500 fait que
      // Stripe considère la livraison échouée et réessaie automatiquement (garanti "at least once").
      if (insertError) {
        console.error('pack_purchases upsert failed:', insertError.message);
        return new Response(JSON.stringify({ error: insertError.message }), {
          status: 500, headers: { 'Content-Type': 'application/json' },
        });
      }
      const newPurchase = purchaseRows && purchaseRows[0];
      if (newPurchase) {
        try {
          await generateInvoiceForPurchase(adminClient, newPurchase, session, stripe);
        } catch (invoiceErr) {
          // Ne fait volontairement PAS échouer le webhook : le paiement a eu lieu, l'achat est
          // acquis même si la facture doit être régénérée manuellement plus tard (mécanisme de
          // reprise pas construit dans ce chantier, juste pas fermé). Loggé distinctement pour
          // rester repérable.
          console.error('generateInvoiceForPurchase failed:', invoiceErr && (invoiceErr as Error).message || invoiceErr);
        }
      }
    }
  }

  // Période payée d'un abonnement STUDIO (première et suivantes) : dotation de crédits (idempotente par période, D18) et
  // fin de période enregistrée (sert à l'expiration des crédits 28 jours après une résiliation).
  if (event.type === 'invoice.paid') {
    const invoice = event.data.object as Stripe.Invoice;
    // deno-lint-ignore no-explicit-any -- l'emplacement de l'id d'abonnement varie selon la version de l'API
    const subId = (invoice as any).subscription || (invoice as any).parent?.subscription_details?.subscription;
    if (subId) {
      let { data: studio } = await adminClient.from('studio_profiles').select('id').eq('stripe_subscription_id', subId).maybeSingle();
      if (!studio) {
        // Stripe ne garantit pas l'ordre des événements : la facture de la PREMIÈRE période peut arriver avant
        // checkout.session.completed, qui relie l'abonnement au studio. On lit alors les métadonnées de l'abonnement
        // (posées par create-subscription-checkout-session) et on enregistre palier + ids ici, sinon la dotation du
        // premier mois serait perdue (le nombre de crédits dépend du palier). checkout.session.completed réécrit ensuite
        // les mêmes valeurs, sans effet.
        const sub = await stripe.subscriptions.retrieve(subId as string);
        const studioId = sub.metadata?.kind === 'studio' ? sub.metadata.studioId : null;
        const plan = sub.metadata?.plan;
        const { data: linked } = studioId
          ? await adminClient.from('studio_profiles').select('stripe_subscription_id, subscription_status').eq('id', studioId).maybeSingle()
          : { data: null };
        // Le studio paie déjà un autre abonnement : cette facture vient d'un doublon, elle ne prend pas sa place.
        const duplicate = !!linked?.stripe_subscription_id && linked.subscription_status === 'active' && linked.stripe_subscription_id !== subId;
        if (duplicate) console.error('stripe-webhook : second abonnement studio payé, à annuler dans Stripe', studioId, subId);
        if (!duplicate && studioId && (plan === 'indie' || plan === 'aa')) {
          const { error: linkError } = await adminClient.from('studio_profiles').update({
            plan, subscription_status: 'active', stripe_subscription_id: subId, stripe_customer_id: sub.customer as string,
          }).eq('id', studioId);
          if (linkError) {
            console.error('studio_profiles link (invoice.paid) failed:', linkError.message);
            return new Response(JSON.stringify({ error: linkError.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
          }
          studio = { id: studioId };
        }
      }
      if (studio) {
        // La ligne de l'abonnement, pas une ligne de prorata.
        // deno-lint-ignore no-explicit-any
        const line = (invoice.lines?.data as any[] | undefined)?.find((l) => !(l.proration || l.parent?.subscription_item_details?.proration)) || invoice.lines?.data?.[0];
        const periodStart = line?.period?.start ? new Date(line.period.start * 1000) : new Date();
        const periodEnd = line?.period?.end ? new Date(line.period.end * 1000) : null;
        const reason = (invoice as { billing_reason?: string }).billing_reason;
        // Facture de changement : les dates viennent de l'abonnement (plus bas), pas de la ligne de prorata.
        await adminClient.from('studio_profiles').update({ subscription_status: 'active', ...(reason === 'subscription_update' ? {} : { subscription_period_end: periodEnd?.toISOString() || null }) }).eq('id', studio.id);
        // Dotation complète seulement aux vraies échéances (souscription, renouvellement). Une montée de palier dans le portail
        // produit une facture de prorata : ses crédits sont donnés ICI, une fois le paiement confirmé, au prorata (règle du 8/12).
        if (reason === 'subscription_update') {
          const sub = await stripe.subscriptions.retrieve(subId as string);
          const item = sub.items?.data?.[0];
          // deno-lint-ignore no-explicit-any -- l'emplacement des dates de période varie selon la version de l'API
          const anySub = sub as any, anyItem = item as any;
          const start = anyItem?.current_period_start ?? anySub.current_period_start;
          const end = anyItem?.current_period_end ?? anySub.current_period_end;
          const parsed = parseLookupKey(item?.price?.lookup_key);
          const plan = parsed && parsed.kind === 'studio' && SELF_SERVE.studio.includes(parsed.code) ? parsed.code : null;
          const { data: before } = await adminClient.from('studio_profiles').select('subscription_period_start').eq('id', studio.id).maybeSingle();
          // Passage mensuel <-> annuel : Stripe redémarre le cycle. C'est une nouvelle échéance, pas une simple montée.
          const restarted = !!(start && before?.subscription_period_start && Math.abs(new Date(before.subscription_period_start).getTime() - start * 1000) > 86400000);
          const dates = start && end ? { subscription_period_start: new Date(start * 1000).toISOString(), subscription_period_end: new Date(end * 1000).toISOString() } : null;
          if (dates && !restarted) await adminClient.from('studio_profiles').update(dates).eq('id', studio.id);
          if (plan) {
            // deno-lint-ignore no-explicit-any
            const at = (invoice as any).created ? new Date((invoice as any).created * 1000) : new Date();
            const { error: upError } = restarted
              ? await adminClient.rpc('grant_studio_cycle_restart_credits', { p_studio_id: studio.id, p_to_plan: plan, p_at: new Date(start * 1000).toISOString() })
              : await adminClient.rpc('grant_studio_upgrade_credits_prorata', { p_studio_id: studio.id, p_to_plan: plan, p_at: at.toISOString() });
            if (upError) {
              console.error('crédits de changement d\'abonnement :', upError.message);
              return new Response(JSON.stringify({ error: upError.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
            }
          }
          if (dates && restarted) await adminClient.from('studio_profiles').update(dates).eq('id', studio.id);
        }
        if (reason && reason !== 'subscription_create' && reason !== 'subscription_cycle') {
          return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        // Rétrogradation programmée : la facture peut arriver avant customer.subscription.updated. Le palier se lit sur Stripe.
        if (reason === 'subscription_cycle') {
          const renewed = await stripe.subscriptions.retrieve(subId as string).catch(() => null);
          const price = parseLookupKey(renewed?.items?.data?.[0]?.price?.lookup_key);
          if (price && price.kind === 'studio' && SELF_SERVE.studio.includes(price.code)) {
            await adminClient.from('studio_profiles').update({ plan: price.code }).eq('id', studio.id);
          }
        }
        // Nouvelle période payée : son début (sert aux crédits mensuels des abonnements annuels) et le palier payé.
        const { data: current } = await adminClient.from('studio_profiles').select('plan').eq('id', studio.id).maybeSingle();
        await adminClient.from('studio_profiles').update({ subscription_period_start: periodStart.toISOString(), credits_paid_plan: current?.plan || null }).eq('id', studio.id);
        const { error: grantError } = await adminClient.rpc('grant_studio_credits', { p_studio_id: studio.id, p_period: periodStart.toISOString().slice(0, 10) });
        if (grantError) {
          console.error('grant_studio_credits failed:', grantError.message);
          return new Response(JSON.stringify({ error: grantError.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
        }
      }
    }
  }

  // Changement fait dans le portail client (28/09) : palier (prix LayerPitch repéré par sa lookup_key) et résiliation
  // programmée (l'abonnement reste actif jusqu'à la fin de la période payée, puis customer.subscription.deleted).
  if (event.type === 'customer.subscription.updated') {
    const sub = event.data.object as Stripe.Subscription;
    const item = sub.items?.data?.[0];
    const kind = sub.metadata?.kind === 'studio' ? 'studio' : sub.metadata?.composerAuthId ? 'composer' : null;
    const parsed = parseLookupKey(item?.price?.lookup_key);
    const newPlan = kind && parsed && parsed.kind === kind && SELF_SERVE[kind].includes(parsed.code) ? parsed.code : null;
    const live = ['active', 'trialing', 'past_due'].includes(sub.status);
    // deno-lint-ignore no-explicit-any -- l'emplacement des dates de période varie selon la version de l'API
    const anySub = sub as any;
    const periodEnd = item?.current_period_end ?? anySub.current_period_end;
    const periodStart = item?.current_period_start ?? anySub.current_period_start;
    const cancelAtSec = sub.cancel_at || (sub.cancel_at_period_end ? periodEnd : null);
    const cancelAt = cancelAtSec ? new Date(cancelAtSec * 1000).toISOString() : null;
    const fail = (what: string, message: string) => {
      console.error(`${what} (subscription.updated) failed:`, message);
      return new Response(JSON.stringify({ error: message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    };
    if (kind === 'studio') {
      const { data: sp } = await adminClient.from('studio_profiles').select('id, plan, subscription_status, stripe_subscription_id')
        .eq('id', sub.metadata.studioId).maybeSingle();
      // Un autre abonnement que celui enregistré (doublon, ancien) ne touche pas au palier.
      if (sp && (!sp.stripe_subscription_id || sp.stripe_subscription_id === sub.id)) {
        const { error } = await adminClient.from('studio_profiles').update({
          subscription_cancel_at: cancelAt, ...(newPlan && live ? { plan: newPlan } : {}),
        }).eq('id', sp.id);
        if (error) return fail('studio_profiles', error.message);
        // Les crédits d'une montée de palier sont donnés à invoice.paid (paiement confirmé), jamais ici.
      }
    } else if (kind === 'composer') {
      const { error } = await adminClient.from('composer_profiles').update({
        subscription_cancel_at: cancelAt, ...(newPlan && live ? { plan: newPlan } : {}),
      }).eq('profile_id', sub.metadata.composerAuthId).or(`stripe_subscription_id.eq.${sub.id},stripe_subscription_id.is.null`);
      if (error) return fail('composer_profiles', error.message);
    }
    return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  if (event.type === 'customer.subscription.deleted') {
    const subscription = event.data.object as Stripe.Subscription;
    // Abonnement STUDIO résilié : retour à SoloDev, état « résilié » (les crédits expirent 28 jours après la fin de la
    // dernière période payée, tâche quotidienne), réduction du bundle retirée aux comptes de l'équipe.
    if (subscription.metadata?.kind === 'studio' && subscription.metadata?.studioId) {
      // deno-lint-ignore no-explicit-any
      const end = (subscription as any).current_period_end || (subscription as any).items?.data?.[0]?.current_period_end;
      // Seulement si c'est bien l'abonnement enregistré : la fin d'un doublon ne doit pas couper celui qui est encore payé.
      const { data: ended, error: studioCancelError } = await adminClient.from('studio_profiles').update({
        plan: 'solodev', subscription_status: 'canceled', subscription_cancel_at: null, subscription_period_end: end ? new Date(end * 1000).toISOString() : new Date().toISOString(),
      }).eq('id', subscription.metadata.studioId).or(`stripe_subscription_id.eq.${subscription.id},stripe_subscription_id.is.null`).select('id');
      if (studioCancelError) {
        console.error('studio_profiles cancel failed:', studioCancelError.message);
        return new Response(JSON.stringify({ error: studioCancelError.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
      if (ended?.length) await applyBundleForStudio(adminClient, stripe, subscription.metadata.studioId, false).catch(e => console.error('bundle remove failed:', e?.message || e));
      return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const composerAuthId = subscription.metadata?.composerAuthId;
    if (composerAuthId) {
      const { error: cancelError } = await adminClient
        .from('composer_profiles')
        .update({ plan: 'free', subscription_status: 'canceled', subscription_cancel_at: null, bundle_discount_active: false })
        .eq('profile_id', composerAuthId)
        .or(`stripe_subscription_id.eq.${subscription.id},stripe_subscription_id.is.null`);
      if (cancelError) {
        console.error('composer_profiles plan reset failed:', cancelError.message);
        return new Response(JSON.stringify({ error: cancelError.message }), {
          status: 500, headers: { 'Content-Type': 'application/json' },
        });
      }
    }
  }

  // Remboursement total, litige, litige gagné. Un remboursement PARTIEL (geste commercial) ne retire rien. Une simple demande
  // d'information de la banque (statut « warning_… ») non plus : aucun argent n'a été repris.
  if (['charge.refunded', 'charge.dispute.created', 'charge.dispute.funds_withdrawn', 'charge.dispute.closed'].includes(event.type)) {
    // deno-lint-ignore no-explicit-any
    const object = event.data.object as any;
    const paymentIntent = typeof object.payment_intent === 'string' ? object.payment_intent : object.payment_intent?.id;
    if (paymentIntent) {
      if (event.type === 'charge.refunded' && object.refunded) await revokePurchase(adminClient, stripe, paymentIntent, 'refund');
      // funds_withdrawn : une demande d'information devenue litige. Un événement rejoué après un litige gagné est ignoré.
      const opened = (event.type === 'charge.dispute.created' && !String(object.status).startsWith('warning_')) || event.type === 'charge.dispute.funds_withdrawn';
      if (opened) {
        const current = await stripe.disputes.retrieve(object.id).catch(() => null);
        if (current?.status !== 'won') await revokePurchase(adminClient, stripe, paymentIntent, 'dispute');
      }
      if (event.type === 'charge.dispute.closed' && object.status === 'won') await restorePurchase(adminClient, stripe, paymentIntent);
    }
  }

  if (event.type === 'account.updated') {
    const account = event.data.object as Stripe.Account;
    // Compte Stripe d'un STUDIO (28/09) : même synchronisation (un même compte Stripe n'appartient qu'à un seul profil).
    const { error: studioConnectError } = await adminClient
      .from('studio_profiles')
      .update({ stripe_connect_charges_enabled: !!account.charges_enabled, stripe_connect_payouts_enabled: !!account.payouts_enabled })
      .eq('stripe_connect_account_id', account.id);
    if (studioConnectError) {
      console.error('studio_profiles stripe_connect update failed:', studioConnectError.message);
      return new Response(JSON.stringify({ error: studioConnectError.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
    const { error: connectError } = await adminClient
      .from('composer_profiles')
      .update({
        stripe_connect_charges_enabled: !!account.charges_enabled,
        stripe_connect_payouts_enabled: !!account.payouts_enabled,
      })
      .eq('stripe_connect_account_id', account.id);
    // Idempotent par construction (deux mêmes valeurs réécrites sans effet). Ne pas avaler
    // silencieusement une erreur d'écriture ici, même raison que pack_purchases plus haut : un
    // compte devenu réellement charges_enabled côté Stripe mais jamais reflété côté LayerPitch
    // bloquerait silencieusement toutes les ventes de ce compositeur.
    if (connectError) {
      console.error('composer_profiles stripe_connect update failed:', connectError.message);
      return new Response(JSON.stringify({ error: connectError.message }), {
        status: 500, headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
});
