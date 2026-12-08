// payment-watch — LayerPitch, contrôle quotidien des paiements (8/12). Lit la base (payment_anomalies) et Stripe, compare,
// envoie un courriel s'il y a quelque chose, ou chaque lundi « rien à signaler » (pour que le silence se remarque).
// LECTURE SEULE : ne paie, ne reprend et ne modifie rien.
// Qui peut l'appeler : la tâche planifiée (en-tête x-cron-secret = secret CRON_SECRET). Déployée avec --no-verify-jwt :
// supabase functions deploy payment-watch --no-verify-jwt
// Secrets : STRIPE_SECRET_KEY, RESEND_API_KEY, RESEND_FROM_ADDRESS, CRON_SECRET, ALERT_EMAIL (destinataire, sinon contact@).
import Stripe from 'npm:stripe@22.6.0';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { buildReport, stripeAnomalies } from '../_shared/payment-checks.mjs';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non permise.' }, 405);
  const cronSecret = Deno.env.get('CRON_SECRET') || '';
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) return json({ error: 'Accès refusé.' }, 403);

  const anomalies: Array<{ kind: string; ref: string; detail: string }> = [];
  const errors: string[] = [];
  // Les deux contrôles sont indépendants : la panne de l'un est signalée et n'empêche pas l'autre.
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  try {
    const { data, error } = await db.rpc('payment_anomalies');
    if (error) throw new Error(error.message);
    anomalies.push(...(data || []));
  } catch (e) { errors.push(`base : ${(e as Error).message}`); }
  try {
    const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2025-03-31.basil' });
    const found = await stripeAnomalies(stripe, db);
    const { data: ignored } = await db.from('payment_alert_ignored').select('kind, ref');
    anomalies.push(...found.filter((a: { kind: string; ref: string }) => !(ignored || []).some((x) => x.kind === a.kind && x.ref === a.ref)));
  } catch (e) { errors.push(`Stripe : ${(e as Error).message}`); }

  const report = buildReport(anomalies, errors);
  if (!report.count && new Date().getUTCDay() !== 1) return json({ ok: true, count: 0, sent: false });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('RESEND_FROM_ADDRESS'), to: Deno.env.get('ALERT_EMAIL') || 'contact@layerpitch.com', subject: report.subject, text: report.text }),
  });
  if (!res.ok) {
    console.error('payment-watch : courriel refusé', res.status, report.text);
    return json({ error: 'Courriel non envoyé.', count: report.count }, 502);
  }
  return json({ ok: true, count: report.count, sent: true });
});
