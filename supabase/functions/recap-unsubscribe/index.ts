// recap-unsubscribe — LayerPitch, « ne plus recevoir les récapitulatifs par e-mail » (lot R2, relecture du 18/12).
// Déployée avec --no-verify-jwt : le lien de l'e-mail n'a aucune session. La preuve est la signature du lien (jeton signé par
// CRON_SECRET, _shared/unsubscribe.ts) : impossible de fabriquer un lien pour le compte d'un autre.
//   * POST ?t=<jeton> (corps « List-Unsubscribe=One-Click », envoyé par le bouton « Se désabonner » de la messagerie, RFC 8058)
//     ou POST JSON { token, enabled? } (page desabonnement.html ; enabled:true = se réabonner) : applique le réglage (profiles.recap_emails)
//     pour TOUS les Projets via apply_recap_emails, puis répond { ok, enabled }.
//   * GET ?t=<jeton> : renvoie vers la page desabonnement.html (le jeton y est après « # »). Aucun changement par un simple GET :
//     les analyseurs de liens des messageries ouvrent les adresses sans que la personne l'ait demandé.
// Ne concerne pas les e-mails d'invitation. La réponse ne dit rien sur le compte (ni adresse, ni existence).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { readUnsubscribeToken, UNSUBSCRIBE_PAGE_URL } from '../_shared/unsubscribe.ts';

const ALLOWED_ORIGINS = new Set(['https://beta.layerpitch.com', 'https://layerpitch.com', 'https://www.layerpitch.com', 'http://localhost:8420']);

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') || '';
  const cors = {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://beta.layerpitch.com',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  if (req.method === 'GET') {
    const t = url.searchParams.get('t') || '';
    return new Response(null, { status: 302, headers: { Location: /^[0-9a-f-]{36}\.[0-9a-f]{64}$/.test(t) ? `${UNSUBSCRIBE_PAGE_URL}#t=${t}` : UNSUBSCRIBE_PAGE_URL } });
  }
  if (req.method !== 'POST') return json({ error: 'Méthode non permise.' }, 405);
  try {
    let token = url.searchParams.get('t');
    let enabled = false;
    const type = req.headers.get('content-type') || '';
    if (type.includes('application/json')) {
      const body = await req.json().catch(() => ({}));
      token = token || body.token;
      enabled = body.enabled === true;
    }
    const profileId = await readUnsubscribeToken(token, Deno.env.get('CRON_SECRET') || '');
    if (!profileId) return json({ error: 'Lien invalide.' }, 400);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { error } = await admin.rpc('apply_recap_emails', { p_profile: profileId, p_enabled: enabled });
    if (error) { console.error('recap-unsubscribe:', error); return json({ error: 'Réglage impossible. Réessaie dans un instant.' }, 500); }
    return json({ ok: true, enabled });
  } catch (e) {
    console.error('recap-unsubscribe:', e);
    return json({ error: 'Erreur interne.' }, 500);
  }
});
