// supabase/functions/invite-tester/index.ts — LayerPitch, Edge Function d'invitation bêta-testeur
// (docs/infrastructure.md, Partie B, Décision 2 et Décision 4)
//
// Seul point du système à détenir la clé secrète Supabase Auth Admin (SUPABASE_SERVICE_ROLE_KEY,
// injectée automatiquement par Supabase — jamais à définir manuellement) — ne doit jamais être
// exposée côté client. Appelée depuis api/auth.js (inviteTester()), jamais directement.
//
// Réservée aux admins : vérifie que l'appelant est authentifié ET que son compte figure dans la
// table `admins` (RPC `is_admin()`, supabase/migrations/20260901190000_admin_role.sql).
//
// Message personnalisé (4 septembre) : le template d'invitation fixe de Supabase
// (auth.admin.inviteUserByEmail) ne permet aucun texte personnalisé par destinataire. Remplacé par
// auth.admin.generateLink({type:'invite'}) — crée le compte et renvoie le lien d'action SANS
// envoyer d'email (contrairement à inviteUserByEmail) — puis l'email est envoyé nous-mêmes via
// l'API Resend (déjà le SMTP configuré côté Supabase Auth pour les autres emails, ici appelé
// directement en HTTP), avec le message de Jules-Antoine inséré dans un template qu'on contrôle
// entièrement. Nouveaux secrets requis : RESEND_API_KEY, RESEND_FROM_ADDRESS (ex.
// "LayerPitch <bonjour@layerpitch.com>", adresse sur le domaine layerpitch.com déjà vérifié).
//
// Si l'envoi Resend échoue APRÈS que le compte a été créé (generateLink a déjà l'effet de bord),
// l'erreur renvoyée inclut quand même actionLink -- pour que Jules-Antoine puisse transmettre le
// lien à la main plutôt que de perdre l'invitation. Pas de contournement fiable pour "annuler" la
// création du compte à ce stade (aucune API Supabase simple pour ça) -- même compromis que d'autres
// écritures de ce projet qui ne roll back jamais un effet de bord Stripe/GitHub déjà survenu.
//
// Vigilance opérationnelle (Décision 4) : limite par défaut de 2 emails d'invitation/heure côté
// Supabase — ne s'applique plus directement puisque Resend envoie l'email lui-même désormais, mais
// generateLink() reste soumis aux limites Supabase Auth générales (création de compte).
//
// Cloudflare Access retiré du chemin backstage (7 septembre) : cette fonction ajoutait autrefois
// l'email à une policy Access séparée avant l'invitation (docs/infrastructure.md, Partie C,
// journal du 7 septembre pour le raisonnement complet). Plus nécessaire — Cloudflare Access ne
// protège désormais plus que admin.html, jamais le parcours compositeur ordinaire.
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

// Échappement HTML minimal -- personalMessage vient directement de la saisie de Jules-Antoine dans
// le backstage, jamais d'un visiteur non authentifié, mais on ne prend pas le risque d'injecter du
// HTML non échappé dans un email envoyé sous le nom de LayerPitch.
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Textes de l'invitation (4 novembre) : FR ou EN selon le sélecteur « Langue » du formulaire admin
// (avant : toujours en français), bouton au bleu LayerPitch (avant : orange), texte par défaut qui
// annonce le menu « Tutoriel ». Le message personnalisé, s'il y en a un, remplace le texte par défaut.
const INVITE_COPY: Record<string, { subject: string; heading: string; intro: string; tutorial: string; button: string; fallback: string }> = {
  fr: {
    subject: 'Invitation à la bêta LayerPitch',
    heading: 'Bienvenue sur LayerPitch',
    intro: 'Ta place dans la bêta LayerPitch est prête ! Clique sur le bouton ci-dessous pour activer ton accès.',
    tutorial: 'Une fois connecté·e, le menu « Tutoriel », en haut de l\'écran, te guide pas à pas.',
    button: 'Rejoindre la bêta',
    fallback: 'Si le bouton ne fonctionne pas, copie ce lien dans ton navigateur :',
  },
  en: {
    subject: 'Your invitation to the LayerPitch beta',
    heading: 'Welcome to LayerPitch',
    intro: 'Your spot in the LayerPitch beta is ready! Click the button below to activate your access.',
    tutorial: 'Once you\'re signed in, the "Tutorial" menu at the top of the screen guides you step by step.',
    button: 'Join the beta',
    fallback: 'If the button doesn\'t work, copy this link into your browser:',
  },
};

async function sendInviteEmail(email: string, actionLink: string, personalMessage: string | null, lang: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromAddress = Deno.env.get('RESEND_FROM_ADDRESS');
  if (!apiKey || !fromAddress) {
    return { ok: false, error: 'Secrets Resend non configurés côté Supabase (RESEND_API_KEY / RESEND_FROM_ADDRESS).' };
  }
  const copy = INVITE_COPY[lang] || INVITE_COPY.fr;
  const messageHtml = personalMessage
    ? `<p>${escapeHtml(personalMessage).replace(/\n/g, '<br>')}</p>`
    : `<p>${escapeHtml(copy.intro)}</p><p>${escapeHtml(copy.tutorial)}</p>`;
  const html = `
    <div style="font-family:sans-serif;color:#262521;max-width:480px;">
      <h2 style="font-family:sans-serif;">${escapeHtml(copy.heading)}</h2>
      ${messageHtml}
      <p><a href="${actionLink}" style="display:inline-block;padding:10px 24px;background:#2f80c0;color:#fff;text-decoration:none;border-radius:4px;">${escapeHtml(copy.button)}</a></p>
      <p style="font-size:12px;color:#6f6b62;">${escapeHtml(copy.fallback)}<br>${actionLink}</p>
    </div>`;
  // Version texte brut (20 septembre) : un email HTML seul, sans alternative texte, est un signal
  // spam classique -- un testeur (Fastmail) a vu son invitation classée en spam.
  const text = [
    copy.heading,
    '',
    personalMessage || (copy.intro + '\n\n' + copy.tutorial),
    '',
    copy.button + (lang === 'en' ? ':' : ' :'),
    actionLink,
  ].join('\n');
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: fromAddress,
        to: email,
        subject: copy.subject,
        html,
        text,
        // Réponses des testeurs vers la boîte contact, pas vers l'adresse d'envoi (20 septembre).
        reply_to: 'contact@layerpitch.com',
      }),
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
    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '');
    if (!jwt) {
      return new Response(JSON.stringify({ error: 'Non authentifié.' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Client "appelant" (clé anon + JWT de la requête) : sert uniquement à vérifier qui appelle,
    // ne touche jamais à l'API Admin.
    const callerClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser(jwt);
    if (callerError || !callerData.user) {
      return new Response(JSON.stringify({ error: 'Jeton invalide.' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    // is_admin() (security definer) vérifie l'appartenance de auth.uid() à la table admins —
    // exécutée avec l'identité de l'appelant (callerClient porte son JWT), jamais avec service_role.
    const { data: isAdmin, error: isAdminError } = await callerClient.rpc('is_admin');
    if (isAdminError || !isAdmin) {
      return new Response(JSON.stringify({ error: 'Non autorisé.' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { email, redirectTo, personalMessage, accessRequestId, lang } = await req.json();
    if (!email || typeof email !== 'string') {
      return new Response(JSON.stringify({ error: 'email manquant ou invalide.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Client Admin (clé service_role) : seul point du système à s'en servir.
    // redirectTo : sans ça, Supabase retombe sur la Site URL par défaut du projet
    // (localhost:3000, jamais configurée pour ce cas — trouvé le 1er septembre, lien
    // d'invitation cassé au premier vrai essai). Doit figurer dans la liste d'URLs autorisées du
    // projet (Authentication > URL Configuration), même exigence que emailRedirectTo côté
    // signInWithMagicLink.
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data, error } = await adminClient.auth.admin.generateLink({
      type: 'invite',
      email,
      options: redirectTo ? { redirectTo } : undefined,
    });
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const actionLink = data.properties?.action_link;
    if (!actionLink) {
      return new Response(JSON.stringify({ error: 'Compte créé mais aucun lien d\'action renvoyé par Supabase (cas inattendu).' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const emailResult = await sendInviteEmail(email, actionLink, typeof personalMessage === 'string' && personalMessage.trim() ? personalMessage.trim() : null, lang === 'en' ? 'en' : 'fr');
    if (!emailResult.ok) {
      // Le compte existe déjà à ce stade (generateLink a déjà eu son effet de bord) -- on renvoie
      // actionLink pour que Jules-Antoine puisse transmettre le lien à la main plutôt que de perdre
      // l'invitation, plutôt que de faire comme si rien ne s'était passé.
      return new Response(JSON.stringify({
        error: 'Compte créé, mais l\'envoi de l\'email a échoué : ' + emailResult.error,
        actionLink,
      }), {
        status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Trace de l'invitation (16 septembre) : best-effort, ne doit jamais faire échouer la réponse
    // -- l'invitation elle-même a déjà réussi (compte créé, email parti) à ce stade. p_lang (17
    // septembre) : enregistre la valeur du sélecteur "Langue" du formulaire (qui choisit aussi,
    // depuis le 4 novembre, la langue de l'email lui-même), et garde une trace pour
    // pouvoir répondre "cette invitation était en FR ou EN ?" plus tard, ce qui était jusqu'ici
    // irrécupérable (ni stocké, ni dans le journal d'audit Supabase, vérifié le 17 septembre).
    const { error: recordError } = await callerClient.rpc('record_invite', {
      p_email: email,
      p_user_id: data.user ? data.user.id : null,
      p_access_request_id: typeof accessRequestId === 'number' ? accessRequestId : null,
      p_personal_message: typeof personalMessage === 'string' && personalMessage.trim() ? personalMessage.trim() : null,
      p_lang: lang === 'en' ? 'en' : 'fr',
    });
    if (recordError) console.error('invite-tester: record_invite a échoué', recordError);

    return new Response(JSON.stringify({
      ok: true,
      userId: data.user ? data.user.id : null,
    }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    // Erreur interne inattendue : détail loggé côté serveur, jamais renvoyé au client (durci 11
    // septembre, audit sécurité -- évite de fuir un nom de colonne/contrainte Postgres ou un autre
    // détail interne).
    console.error('invite-tester:', e);
    return new Response(JSON.stringify({ error: 'Erreur interne. Réessaie dans un instant.' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
