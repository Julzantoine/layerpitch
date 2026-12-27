// project-invite-link — LayerPitch, fenêtre « Rejoindre le projet » (lot 6, 17/12 ; migration 20261218010000).
// Appelée SANS compte (--no-verify-jwt) depuis rejoindre.html : le lien (32 octets au hasard, valable 14 jours, gardé en
// base sous forme d'empreinte) est la seule preuve. Actions :
//   * open      : lecture seule (une messagerie qui visite la page ne consomme rien) → qui invite, sur quoi, et l'état.
//   * join      : au clic sur « Rejoindre ». Seulement si l'adresse ne s'est jamais connectée et n'a rien d'autre en attente
//                 (invite_link_lookup.direct) : ouvre la session et la renvoie à la page.
//   * send-link : sinon, envoie un lien de connexion À L'ADRESSE INVITÉE (jamais au porteur du lien). Un toutes les dix minutes.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { brandedMail } from '../_shared/email.ts';

const ALLOWED_ORIGINS = new Set([
  'https://beta.layerpitch.com',
  'https://layerpitch.com',
  'https://www.layerpitch.com',
  'http://localhost:8420',
]);
function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://beta.layerpitch.com',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const mask = (email: string) => { const [a, d] = email.split('@'); return `${a.slice(0, 1)}•••@${d || ''}`; };
// Nom proposé à une personne sans compte : le début de son adresse (« alexandre.k@… » → « Alexandre »), modifiable.
const suggest = (email: string) => { const w = email.split('@')[0].split(/[._+\-0-9]+/).find(Boolean) || ''; return (w.charAt(0).toUpperCase() + w.slice(1)).slice(0, 40); };

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { action, token } = await req.json().catch(() => ({}));
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return json({ state: 'dead' });
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const adminClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const hash = await sha256(token);
    const { data: inv, error } = await adminClient.rpc('invite_link_lookup', { p_hash: hash });
    if (error) throw error;
    if (!inv) return json({ state: 'dead' });

    // Session déjà ouverte sur cet appareil ? (sans compte, l'en-tête porte la clé publique : getUser échoue, c'est normal.)
    const bearer = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const caller = bearer ? (await adminClient.auth.getUser(bearer)).data?.user : null;
    const mine = !!caller && (caller.email || '').toLowerCase() === inv.email;
    const base = { inviterName: inv.inviterName, projectTitle: inv.projectTitle };

    if (action === 'open') {
      if (mine) return json({ ...base, state: 'ready', memberId: inv.memberId, name: inv.name || suggest(inv.email), role: inv.role });
      if (caller) return json({ ...base, state: 'other', maskedEmail: mask(inv.email), currentEmail: caller.email });
      if (inv.direct) return json({ ...base, state: 'new', memberId: inv.memberId, name: inv.name || suggest(inv.email), role: inv.role });
      return json({ ...base, state: 'known', maskedEmail: mask(inv.email) });
    }

    if (action === 'join') {
      if (caller || !inv.direct) return json({ error: 'refused' }, 403);
      let link = await adminClient.auth.admin.generateLink({ type: 'invite', email: inv.email });
      if (link.error) link = await adminClient.auth.admin.generateLink({ type: 'magiclink', email: inv.email });
      const props = link.data?.properties;
      if (!props?.hashed_token) { console.error('project-invite-link: join', link.error); return json({ error: 'failed' }, 502); }
      // Consommé tout de suite, ici : un jeton remis au navigateur sans être utilisé resterait valable après que la condition
      // « direct » a cessé d'être vraie (relecture du 17/12).
      const anon = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: opened, error: openError } = await anon.auth.verifyOtp({ token_hash: props.hashed_token, type: props.verification_type });
      if (openError || !opened.session) { console.error('project-invite-link: session', openError); return json({ error: 'failed' }, 502); }
      return json({ session: { access_token: opened.session.access_token, refresh_token: opened.session.refresh_token } });
    }

    if (action === 'send-link') {
      // Réservation d'abord (un envoi toutes les dix minutes) : deux clics simultanés n'envoient qu'un e-mail.
      const { data: claim } = await adminClient.from('project_members').update({ invite_link_sent_at: new Date().toISOString() })
        .eq('id', inv.memberId).or(`invite_link_sent_at.is.null,invite_link_sent_at.lt.${new Date(Date.now() - 600_000).toISOString()}`).select('id');
      if (!claim || !claim.length) return json({ error: 'wait' }, 429);
      const redirectTo = `https://beta.layerpitch.com/rejoindre.html?m=${encodeURIComponent(inv.memberId)}`;
      let link = await adminClient.auth.admin.generateLink({ type: 'magiclink', email: inv.email, options: { redirectTo } });
      if (link.error) link = await adminClient.auth.admin.generateLink({ type: 'invite', email: inv.email, options: { redirectTo } });
      const actionLink = link.data?.properties?.action_link;
      const apiKey = Deno.env.get('RESEND_API_KEY');
      const fromAddress = Deno.env.get('RESEND_FROM_ADDRESS');
      if (!actionLink || !apiKey || !fromAddress) return json({ error: 'failed' }, 502);
      const title = (String(inv.projectTitle || '').replace(/\s+/g, ' ').trim().slice(0, 80)) || 'LayerPitch'; // 80 caractères au plus (relecture du 18/12)
      const mail = brandedMail({
        title: { fr: `Ton lien pour rejoindre ${title}`, en: `Your link to join ${title}` },
        body: [{ fr: 'Clique pour te connecter et rejoindre le projet. Ce lien vaut 24 heures et ne sert qu\'une fois.', en: 'Click to sign in and join the project. This link is valid for 24 hours and works once.' }],
        button: { fr: 'Me connecter', en: 'Sign in' }, link: actionLink,
        why: { fr: 'Si tu n\'as rien demandé, ignore cet e-mail.', en: 'If you didn\'t ask for this, just ignore it.' },
      });
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: fromAddress, to: inv.email, ...mail }),
      }).catch(() => null);
      return res && res.ok ? json({ ok: true }) : json({ error: 'failed' }, 502);
    }
    return json({ error: 'unknown' }, 400);
  } catch (e) {
    console.error('project-invite-link:', e);
    return json({ error: 'failed' }, 500);
  }
});
