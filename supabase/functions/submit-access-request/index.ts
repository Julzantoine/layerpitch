// supabase/functions/submit-access-request/index.ts — LayerPitch, demandes d'accès à la bêta
// fermée (6 septembre, suite).
//
// Remplace l'appel direct à la RPC submit_access_request() (toujours en base, plus utilisée par le
// front) : la RPC seule ne peut pas envoyer d'email de confirmation (pas d'appel HTTP sortant
// possible depuis une simple fonction SQL sans pg_net, et surtout pas de secret Resend accessible
// depuis là) -- même raisonnement que submit-contact-message la veille. Insertion faite ici
// directement via service_role (contourne RLS), pas besoin de rappeler la RPC.
//
// Confirmation immédiate à la personne qui demande l'accès, dans sa langue -- ET notification à
// Jules-Antoine (16 septembre, sur sa demande : jusqu'ici il fallait penser à aller voir le
// panneau admin du backstage, une demande pouvait facilement passer inaperçue plusieurs jours).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';

// Autorise uniquement les origines LayerPitch connues plutôt que '*' -- ces fonctions manipulent
// paiement/facturation/média/admin ; un JWT qui fuit ailleurs ne doit pas pouvoir être rejoué
// depuis n'importe quel site (durci 11 septembre, audit sécurité). Ne s'appuie sur aucun cookie
// (auth par Authorization: Bearer uniquement) -- ce durcissement est une défense en profondeur,
// pas la protection principale.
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

function isValidEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

// Version texte brut dérivée du HTML (21 septembre) : un email HTML sans alternative texte est un
// signal spam classique -- les notifications admin arrivaient dans les spams de Yahoo, comme
// l'invitation de Thomas chez Fastmail (voir invite-tester).
function htmlToText(html: string): string {
  return html
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '$2 : $1')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/p>/g, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
    .split('\n').map((l) => l.trim()).join('\n').trim();
}

// Proposition du tutoriel public (30/10), ajoutée au mail : le compositeur reçoit le tutoriel du Backstage ; le studio reçoit le tutoriel
// du Projet (16/11, les leçons du Backstage parlent de la musique du compositeur) ; personne si la demande vient du tutoriel lui-même.
const TUTORIAL_URL = 'https://beta.layerpitch.com/layerpitch-backstage.html?tuto';
const TUTORIAL_COPY: Record<string, string> = {
  fr: `<p>En attendant, tu peux déjà essayer LayerPitch : le tutoriel interactif te guide pas à pas, sans compte et avec des morceaux d'exemple.</p>
        <p><a href="${TUTORIAL_URL}&amp;lang=fr" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#2f6fe0;color:#ffffff;font-weight:600;text-decoration:none;">Faire le tutoriel</a></p>`,
  en: `<p>In the meantime, you can already try LayerPitch: the interactive tutorial guides you step by step, with no account and with sample tracks.</p>
        <p><a href="${TUTORIAL_URL}&amp;lang=en" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#2f6fe0;color:#ffffff;font-weight:600;text-decoration:none;">Try the tutorial</a></p>`,
};

const PROJECT_TUTORIAL_URL = 'https://beta.layerpitch.com/projet.html?tuto';
const PROJECT_TUTORIAL_COPY: Record<string, string> = {
  fr: `<p>En attendant, tu peux déjà essayer l'espace Projet : le tutoriel interactif te guide pas à pas sur un projet d'exemple, sans compte.</p>
        <p><a href="${PROJECT_TUTORIAL_URL}&amp;lang=fr" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#2f6fe0;color:#ffffff;font-weight:600;text-decoration:none;">Faire le tutoriel Projet</a></p>`,
  en: `<p>In the meantime, you can already try the Project space: the interactive tutorial guides you step by step on a sample project, with no account.</p>
        <p><a href="${PROJECT_TUTORIAL_URL}&amp;lang=en" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#2f6fe0;color:#ffffff;font-weight:600;text-decoration:none;">Try the Project tutorial</a></p>`,
};

const CONFIRMATION_COPY: Record<string, { subject: string; html: string }> = {
  fr: {
    subject: 'Merci pour ton intérêt pour LayerPitch !',
    html: `
      <div style="font-family:sans-serif;color:#262521;max-width:480px;">
        <p>Hey ! Merci de ton intérêt pour LayerPitch !</p>
        <p>Demande bien reçue, on te tient au courant rapidement !</p>
        {{TUTORIAL}}
      </div>`,
  },
  en: {
    subject: 'Thanks for your interest in LayerPitch!',
    html: `
      <div style="font-family:sans-serif;color:#262521;max-width:480px;">
        <p>Hey! Thanks for your interest in LayerPitch!</p>
        <p>Request received, we'll be in touch soon!</p>
        {{TUTORIAL}}
      </div>`,
  },
};

async function sendConfirmationEmail(to: string, lang: string, tutorial: 'composer' | 'studio' | null) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromAddress = Deno.env.get('RESEND_FROM_ADDRESS');
  if (!apiKey || !fromAddress) {
    // Jamais bloquant pour l'utilisateur : la demande est déjà enregistrée à ce stade (voir plus
    // bas, l'insertion a lieu AVANT cet appel) -- un email de confirmation manqué reste un problème
    // mineur comparé à une demande perdue.
    return { ok: false, error: 'Secrets Resend non configurés côté Supabase.' };
  }
  const copy = CONFIRMATION_COPY[lang] || CONFIRMATION_COPY.fr;
  const html = copy.html.replace('{{TUTORIAL}}', tutorial === 'composer' ? (TUTORIAL_COPY[lang] || TUTORIAL_COPY.fr) : tutorial === 'studio' ? (PROJECT_TUTORIAL_COPY[lang] || PROJECT_TUTORIAL_COPY.fr) : '');
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromAddress, to, subject: copy.subject, html, text: htmlToText(html), reply_to: 'contact@layerpitch.com' }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, error: `Resend a refusé l'envoi (${res.status}) : ${body.slice(0, 300)}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Appel à l\'API Resend échoué : ' + String(e && e.message || e) };
  }
}

// Adresse admin fixe plutôt qu'une recherche en base (table admins) -- une seule admin aujourd'hui,
// même valeur que le seed de la table admins (20260901190000_admin_role.sql) ; pas de secret
// supplémentaire à configurer côté Supabase pour ça.
const ADMIN_NOTIFICATION_EMAIL = 'julzantoine@yahoo.com';

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function sendAdminNotification(requesterEmail: string, source: string, intent: string | null, message: string | null, origin: string | null) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromAddress = Deno.env.get('RESEND_FROM_ADDRESS');
  if (!apiKey || !fromAddress) return { ok: false, error: 'Secrets Resend non configurés côté Supabase.' };
  const sourceLabel = source === 'blocked_signin'
    ? 'connexion refusée (pas encore invité)'
    : (intent === 'waitlist' ? 'landing — "Tenez-moi au courant"' : (intent === 'studio' ? 'landing — page Studios (demande d\'invitation d\'un studio)' : 'landing — "Rejoindre la bêta"'));
  const messageHtml = message
    ? `<p style="white-space:pre-wrap;border-left:2px solid #ddd;padding-left:10px;">${escapeHtml(message)}</p>`
    : '';
  const originHtml = origin ? `<br>Origine du lien : ${escapeHtml(origin)}` : '';
  const html = `
    <div style="font-family:sans-serif;color:#262521;max-width:480px;">
      <p>Nouvelle demande d'accès à la bêta LayerPitch :</p>
      <p><strong>${escapeHtml(requesterEmail)}</strong><br>${sourceLabel}${originHtml}</p>
      ${messageHtml}
      <p><a href="https://beta.layerpitch.com/layerpitch-backstage.html">Voir dans le Backstage</a></p>
    </div>`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromAddress, to: ADMIN_NOTIFICATION_EMAIL, subject: 'Nouvelle demande d\'accès — ' + requesterEmail, html, text: htmlToText(html), reply_to: requesterEmail }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, error: `Resend a refusé l'envoi (${res.status}) : ${body.slice(0, 300)}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Appel à l\'API Resend échoué : ' + String(e && e.message || e) };
  }
}

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { email, source, intent, lang, message, utm_source, utm_medium, utm_campaign } = await req.json();
    const v_email = typeof email === 'string' ? email.trim().slice(0, 200) : '';
    if (!isValidEmail(v_email)) {
      return new Response(JSON.stringify({ error: 'Email invalide.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const v_message = typeof message === 'string' && message.trim() ? message.trim().slice(0, 500) : null;
    if (source !== 'landing' && source !== 'blocked_signin') {
      return new Response(JSON.stringify({ error: 'source invalide.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const v_intent = (intent === 'beta' || intent === 'waitlist' || intent === 'studio') ? intent : null;
    const v_lang = lang === 'en' ? 'en' : 'fr';
    // Étiquettes du lien partagé (utm_*) : texte simple, 80 caractères max, sinon ignorées.
    const cleanTag = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.replace(/[^A-Za-z0-9_.\-]/g, '').slice(0, 80);
      return t || null;
    };
    const v_utm_source = cleanTag(utm_source);
    const v_utm_medium = cleanTag(utm_medium);
    const v_utm_campaign = cleanTag(utm_campaign);
    const v_origin = [v_utm_source, v_utm_medium, v_utm_campaign].filter(Boolean).join(' / ') || null;

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const adminClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // Limite de fréquence par IP, même fonction/fenêtre qu'avant (bump_access_request_rate_limit,
    // supabase/migrations/20260906010000_access_requests.sql) -- réutilisée via RPC plutôt que
    // dupliquée, la fonction reste appelable par service_role même si son GRANT vise anon/authenticated.
    // Dernier segment de x-forwarded-for (posé par le proxy de confiance le plus proche), pas le
    // premier (falsifiable par l'appelant qui peut fixer sa propre valeur sur la requête) -- corrigé
    // 11 septembre, audit sécurité, même raisonnement que log_analytics_event() côté SQL.
    const xff = req.headers.get('x-forwarded-for');
    const ip = (xff ? xff.split(',').map((s) => s.trim()).filter(Boolean).pop() : null) || v_email;
    const bucketKey = `access_request:${ip}:${Math.floor(Date.now() / 60000)}`;
    const { data: withinLimit } = await adminClient.rpc('bump_access_request_rate_limit', { p_bucket_key: bucketKey });
    if (withinLimit === false) {
      return new Response(JSON.stringify({ error: 'Trop de demandes envoyées — réessaie dans une minute.' }), {
        status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Audit sécurité 16/11 (M6) : sans compte, ce formulaire fait partir un e-mail vers l'adresse saisie. Avec plusieurs
    // adresses IP, quelqu'un pouvait en faire envoyer des centaines à une victime (et autant de notifications à
    // l'admin), ce qui abîme la réputation d'envoi de LayerPitch. Désormais :
    //  - même demande déjà reçue dans les dernières 24 h — même adresse ET même intention (compositeur, studio, liste
    //    d'attente) ET même provenance (landing, connexion refusée, tutoriel) : rien de plus (ni ligne, ni e-mail), réponse
    //    identique. Une demande d'une autre nature passe normalement (relecture du 08/12, défaut 2 : la dédup sur l'adresse
    //    seule jetait sans bruit une demande studio envoyée après une demande compositeur) ;
    //  - plus de 30 demandes en une heure, toutes adresses confondues : la demande est gardée, mais sans e-mails.
    const fromTutorialNow = !!(v_message && v_message.startsWith('Depuis le tutoriel'));
    const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { data: recentSame, error: dupError } = await adminClient.from('access_requests')
      // ilike sert seulement à présélectionner (insensible à la casse) ; « * » est un joker pour PostgREST et « _ » pour Postgres :
      // tous deux deviennent « _ » (un caractère quelconque), puis l'adresse est comparée exactement ci-dessous (relecture 09/12).
      .select('email, intent, source, message').ilike('email', v_email.replace(/[\\%]/g, (c) => '\\' + c).replace(/[*_]/g, '_')).gte('created_at', since24h).limit(50);
    if (dupError) console.error('submit-access-request: lecture des doublons', dupError);
    const isSameRequest = (r: { email: string; intent: string | null; source: string | null; message: string | null }) =>
      String(r.email || '').toLowerCase() === v_email.toLowerCase() && (r.intent ?? null) === v_intent && r.source === source && !!(r.message && r.message.startsWith('Depuis le tutoriel')) === fromTutorialNow;
    if (!dupError && (recentSame || []).some(isSameRequest)) {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const since1h = new Date(Date.now() - 3600 * 1000).toISOString();
    const { count: hourCount } = await adminClient.from('access_requests').select('id', { count: 'exact', head: true }).gte('created_at', since1h);
    const quietMode = (hourCount || 0) >= 30;

    const { error: insertError } = await adminClient.from('access_requests').insert({
      email: v_email, source, intent: v_intent, message: v_message,
      utm_source: v_utm_source, utm_medium: v_utm_medium, utm_campaign: v_utm_campaign,
    });
    if (insertError) {
      // Audit sécurité 16/11 (M7) : détail en journal, jamais renvoyé au navigateur.
      console.error('submit-access-request: insertion', insertError);
      return new Response(JSON.stringify({ error: 'Erreur interne. Réessaie dans un instant.' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Envoyé après l'insertion réussie : la demande est déjà en sécurité côté LayerPitch même si
    // l'email de confirmation échoue (secrets manquants, Resend indisponible) -- jamais perdre une
    // vraie demande pour un souci d'email de courtoisie.
    const fromTutorial = !!(v_message && v_message.startsWith('Depuis le tutoriel'));
    if (quietMode) {
      console.warn('submit-access-request: plus de 30 demandes en une heure — demande gardée, e-mails non envoyés');
      return new Response(JSON.stringify({ ok: true, emailSent: false }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const emailResult = await sendConfirmationEmail(v_email, v_lang, fromTutorial ? null : (v_intent === 'studio' ? 'studio' : 'composer'));
    if (!emailResult.ok) {
      console.error('submit-access-request: email de confirmation non envoyé —', emailResult.error);
    }
    const adminNotifyResult = await sendAdminNotification(v_email, source, v_intent, v_message, v_origin);
    if (!adminNotifyResult.ok) {
      console.error('submit-access-request: notification admin non envoyée —', adminNotifyResult.error);
    }

    return new Response(JSON.stringify({ ok: true, emailSent: emailResult.ok }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    // Erreur interne inattendue : détail loggé côté serveur, jamais renvoyé au client (durci 11
    // septembre, audit sécurité -- évite de fuir un nom de colonne/contrainte Postgres ou un autre
    // détail interne).
    console.error('submit-access-request:', e);
    return new Response(JSON.stringify({ error: 'Erreur interne. Réessaie dans un instant.' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
