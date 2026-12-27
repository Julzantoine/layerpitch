// api/auth.js — LayerPitch, couche d'abstraction authentification (Supabase Auth)
// (docs/infrastructure.md, Partie B, Décision 2 et Décision 4)
//
// SEUL fichier du front autorisé à toucher supabase.auth.* ou l'Edge Function invite-tester —
// aucun autre fichier ne doit importer le SDK Supabase pour l'auth, pensé pour la réversibilité
// (remplacer Supabase Auth plus tard ne toucherait que ce fichier).
//
// Nécessite le SDK Supabase + api/supabase-client.js chargés en amont via <script> (build UMD,
// pas de module ES — voir contrainte 100% statique/file://) :
//   <script src="vendor/lib/supabase-js@2.119.0.js" integrity="sha384-uteMfOloLDGt042uDz+xHGF3ym63/WQ6rFq7murQRG8Ih7QrXGEGNtWd8688sb4O" crossorigin="anonymous"></script>
//   <script src="api/supabase-client.js"></script>
//   <script src="api/auth.js"></script>
//
// Connexion par magic link (passwordless) uniquement, inscriptions publiques désactivées côté
// projet Supabase (Décision 4) — seuls les comptes créés via invitation admin peuvent se
// connecter. `inviteTester()` appelle l'Edge Function invite-tester, qui détient seule la clé
// secrète Supabase Auth Admin (jamais exposée ici).

(function () {
  // Client Supabase partagé (api/supabase-client.js) — une seule instance GoTrueClient par page,
  // voir ce fichier pour le pourquoi (bug de course sur la détection de session par lien magique).
  function getClient() {
    return window.LayerPitchSupabaseClient.getClient();
  }

  // Envoie le lien magique à cette adresse. redirectTo : URL de retour après clic sur le lien
  // (doit être dans la liste d'URLs autorisées du projet Supabase, Authentication > URL
  // Configuration — sinon Supabase refuse silencieusement la redirection).
  async function signInWithMagicLink(email, redirectTo) {
    const { error } = await getClient().auth.signInWithOtp({
      email,
      options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
    });
    return { ok: !error, error: error ? error.message : null };
  }

  // Vérifie le code à 8 chiffres reçu dans le même email que le lien magique (même appel
  // signInWithOtp() ci-dessus, Supabase envoie les deux dans un seul email dès que le template
  // "Magic Link" du dashboard inclut {{ .Token }} — réglage à faire une fois côté dashboard, pas
  // dans ce code). Pensé pour le cas "je lis mon email sur un autre appareil que celui où je veux
  // me connecter" (ordinateur partagé, poste de travail qui n'est pas le sien) : recopier un code
  // à la main fonctionne quel que soit l'appareil, contrairement au lien qui doit s'ouvrir sur le
  // navigateur qui l'a demandé.
  async function verifyEmailOtp(email, token) {
    const { error } = await getClient().auth.verifyOtp({ email, token, type: 'email' });
    return { ok: !error, error: error ? error.message : null };
  }

  async function signOut() {
    const { error } = await getClient().auth.signOut();
    return { ok: !error, error: error ? error.message : null };
  }

  // { session, user } — session est null si personne n'est connecté.
  async function getSession() {
    const { data, error } = await getClient().auth.getSession();
    return { session: data ? data.session : null, error: error ? error.message : null };
  }

  // callback(event, session) — appelé immédiatement avec l'état courant puis à chaque changement
  // (connexion, déconnexion, rafraîchissement de jeton). Retourne une fonction de désinscription.
  function onAuthStateChange(callback) {
    const { data } = getClient().auth.onAuthStateChange(callback);
    return () => data.subscription.unsubscribe();
  }

  // Invite un·e testeur·euse par email (compte créé, email d'invitation envoyé). Réservé aux
  // admins : l'Edge Function vérifie elle-même que l'appelant est authentifié ET que son compte
  // figure dans la table `admins` (RPC is_admin(), supabase/migrations/20260901190000_admin_role.sql).
  // Vigilance opérationnelle (Décision 4) : limite par défaut de 2 emails/heure côté Supabase —
  // espacer les invitations en rafale, ou configurer un SMTP personnalisé.
  // redirectTo : URL de retour après clic sur le lien d'invitation (même exigence que
  // signInWithMagicLink — doit être dans la liste d'URLs autorisées du projet Supabase). Sans ça,
  // Supabase retombe sur la Site URL par défaut du projet, jamais configurée pour ce cas (trouvé
  // le 1er septembre, lien d'invitation cassé au premier vrai essai).
  // personalMessage (4 septembre) : inséré dans l'email d'invitation envoyé via Resend (invite-tester
  // n'utilise plus le template fixe de Supabase) -- optionnel, un message par défaut est utilisé si
  // absent. Sur échec APRÈS création du compte (email jamais parti), la fonction renvoie quand même
  // actionLink dans le corps JSON de l'erreur -- describeFunctionError() ne renverrait que le message
  // texte, donc on relit ce corps ici pour ne pas perdre ce lien de secours.
  // accessRequestId (16 septembre) : si cette invitation part de la liste "Demandes d'accès en
  // attente", l'Edge Function l'enregistre dans invites.access_request_id (purement informatif,
  // voir supabase/migrations/20260916070000_invites.sql) -- aucun effet sur access_requests
  // lui-même, toujours marqué via markAccessRequestInvited() séparément.
  // lang (17 septembre) : valeur du sélecteur "Langue" du formulaire, enregistrée dans invites.lang
  // à titre purement informatif -- ne change rien à l'email envoyé (toujours en français), juste
  // une trace pour pouvoir répondre plus tard "cette invitation était en FR ou EN ?"
  // (supabase/migrations/20260917020000_invites_lang.sql).
  async function inviteTester(email, redirectTo, personalMessage, accessRequestId, lang) {
    const { data, error } = await getClient().functions.invoke('invite-tester', { body: { email, redirectTo, personalMessage, accessRequestId: accessRequestId || null, lang: lang || 'fr' } });
    if (error) {
      // Lu une seule fois ici (le corps de error.context ne peut être consommé qu'une fois) --
      // describeFunctionError() n'est volontairement pas réutilisée pour ce cas précis, elle
      // relirait un flux déjà consommé et retomberait sur le message générique du SDK.
      let message = error.message, actionLink = null;
      if (error.context && typeof error.context.json === 'function') {
        try {
          const body = await error.context.json();
          if (body && body.error) message = body.error;
          if (body && body.actionLink) actionLink = body.actionLink;
        } catch (e) { /* corps non-JSON ou déjà consommé : repli sur error.message */ }
      }
      return { ok: false, error: message, actionLink };
    }
    return { ok: true, data };
  }

  // error.message du SDK Supabase pour une Edge Function en échec est un message générique
  // ("Edge Function returned a non-2xx status code") qui masque le vrai message JSON que la
  // fonction a renvoyé (ex. "email rate limit exceeded", "Non autorisé") — trouvé le 1er
  // septembre, premier vrai essai d'invitation illisible pour Jules-Antoine. error.context est la
  // Response brute du fetch quand elle existe (FunctionsHttpError) ; on la relit ici plutôt que de
  // se contenter du message générique.
  async function describeFunctionError(error) {
    if (error && error.context && typeof error.context.json === 'function') {
      try {
        const body = await error.context.json();
        if (body && body.error) return storageError(body.error);
      } catch (e) { /* corps non-JSON ou déjà consommé : repli sur error.message */ }
    }
    return storageError(error.message);
  }

  // ---- Plafond de stockage (9/12, migration 20261209100000_storage_cap) ----
  const pageLang = () => ((document.documentElement && document.documentElement.lang) || 'fr').slice(0, 2) === 'en' ? 'en' : 'fr';
  // 18 874 368 -> « 18 Mo » / « 18 MB » ; à partir d'1 Go, une décimale.
  function formatStorageSize(bytes) {
    const en = pageLang() === 'en';
    const n = Number(bytes) || 0;
    if (n < 1073741824) return `${n > 0 ? Math.max(1, Math.round(n / 1048576)) : 0} ${en ? 'MB' : 'Mo'}`;
    const gb = String(Math.round(n / 1073741824 * 10) / 10);
    return `${en ? gb : gb.replace('.', ',')} ${en ? 'GB' : 'Go'}`;
  }
  // Un refus « plus de place » du serveur porte le marqueur [storage_full|utilisé|plafond] : on le remplace par le texte dans
  // la langue de la page, et un bandeau propose d'aller voir ce qui prend de la place. Tout autre message passe tel quel.
  let storageNoticeAt = 0;
  function storageError(message) {
    const dict = window.LAYERPITCH_I18N || {};
    const t = key => ((dict[pageLang()] || {}).shell || {})[key] || ((dict.fr || {}).shell || {})[key] || key;
    // Limite d'invitations (relecture du 18/12) : la base ajoute [invite_limit] au message, on le rend dans la langue de la page.
    if (/\[invite_limit\]/.test(String(message || ''))) return t('invite_limit');
    const m = /\[storage_full\|(\d+)\|(\d+)\]/.exec(String(message || ''));
    if (!m) return message;
    const text = t('storage_full').split('{used}').join(formatStorageSize(m[1])).split('{limit}').join(formatStorageSize(m[2]));
    if (window.LayerPitchNotify && Date.now() - storageNoticeAt > 15000) {
      storageNoticeAt = Date.now();
      window.LayerPitchNotify.error(text, { link: { href: 'mon-compte.html?section=storage' + (pageLang() === 'en' ? '&lang=en' : ''), label: t('storage_see') } });
    }
    return text;
  }

  // Id de la ligne composer_profiles du compte connecté, null si personne n'est connecté ou si
  // aucun composer_profile n'existe encore pour ce compte (RLS "own composer profile" : lecture de
  // sa propre ligne seulement — voir supabase/migrations pour le détail).
  // « Voir en tant que » de l'admin (28/09, migration 20260928110000) : { role, composerTier, studioPlan,
  // hideUnreleased } ou null (compte ordinaire, ou migration pas encore appliquée). Lu une fois par page.
  let adminPreviewPromise = null;
  function getAdminPreview() {
    if (!adminPreviewPromise) {
      adminPreviewPromise = getClient().rpc('my_admin_preview').then(({ data, error }) => (error ? null : data || null), () => null);
    }
    return adminPreviewPromise;
  }
  async function setAdminPreview({ role, composerTier, studioPlan, hideUnreleased }) {
    const { error } = await getClient().rpc('set_my_admin_preview', {
      p_role: role || '', p_composer_tier: composerTier || '', p_studio_plan: studioPlan || '', p_hide_unreleased: !!hideUnreleased,
    });
    adminPreviewPromise = null;
    return error ? { ok: false, error: error.message } : { ok: true, error: null };
  }

  async function getMyComposerId() {
    const { data: userData } = await getClient().auth.getUser();
    if (!userData || !userData.user) return { composerId: null, error: null };
    // Casquette simulée par l'admin (affichage seulement) : en « studio » ou « fan », pas de profil compositeur.
    const preview = await getAdminPreview();
    if (preview && (preview.role === 'studio' || preview.role === 'fan')) return { composerId: null, error: null };
    const { data, error } = await getClient().from('composer_profiles').select('id').maybeSingle();
    if (error) return { composerId: null, error: error.message };
    return { composerId: data ? data.id : null, error: null };
  }

  // Handle public du compte connecté (docs/infrastructure.md, chantier backstage hébergé — identité
  // de compositeur dans l'URL) — null si aucun handle attribué (cas de tout compositeur autre que
  // Jules-Antoine tant que le flux d'inscription n'attribue pas encore de handle réel).
  async function getMyComposerHandle() {
    const { data: userData } = await getClient().auth.getUser();
    if (!userData || !userData.user) return { handle: null, error: null };
    const { data, error } = await getClient().from('composer_profiles').select('handle').maybeSingle();
    if (error) return { handle: null, error: error.message };
    return { handle: data ? data.handle : null, error: null };
  }

  // Crée le composer_profile du compte connecté s'il n'existe pas encore (RPC, aucune policy RLS
  // INSERT côté client) — à appeler après une connexion réussie, avant tout appel upsert_*.
  async function ensureMyComposerProfile() {
    const { data, error } = await getClient().rpc('ensure_composer_profile');
    if (error) return { composerId: null, error: error.message };
    return { composerId: data, error: null };
  }

  // Id de la ligne studio_profiles du compte connecté — même principe que getMyComposerId().
  async function getMyStudioId() {
    // Studio du compte : le sien OU celui de l'équipe dont il est membre (équipes studio, 28/09) -- RPC my_studio().
    const { data: userData } = await getClient().auth.getUser();
    if (!userData || !userData.user) return { studioId: null, error: null };
    const preview = await getAdminPreview();
    if (preview && (preview.role === 'composer' || preview.role === 'fan')) return { studioId: null, error: null };
    const { data, error } = await getClient().rpc('my_studio');
    if (error) {
      // Repli tant que la migration 20260928060000 n'est pas appliquée : lecture directe (propriétaire seulement).
      const direct = await getClient().from('studio_profiles').select('id').maybeSingle();
      if (direct.error) return { studioId: null, error: direct.error.message };
      return { studioId: direct.data ? direct.data.id : null, isOwner: true, error: null };
    }
    return { studioId: data ? data.id : null, isOwner: !!(data && data.isOwner), name: (data && data.name) || null, error: null };
  }


  // Crée le studio_profile du compte connecté s'il n'existe pas encore — même principe
  // qu'ensureMyComposerProfile(), RPC ensure_studio_profile() (docs/infrastructure.md, chantier
  // "flux d'inscription").
  async function ensureMyStudioProfile() {
    const { data, error } = await getClient().rpc('ensure_studio_profile');
    if (error) return { studioId: null, error: error.message };
    return { studioId: data, error: null };
  }

  // Espace d'arrivée après connexion : 'studio' si le compte a un studio (le sien ou celui de son équipe) et
  // aucun profil compositeur ; 'composer' sinon (comportement historique). Sert à ne pas envoyer un compte
  // studio sur le Backstage compositeur.
  async function getMyLandingSpace() {
    const [c, st] = await Promise.all([getMyComposerId(), getMyStudioId()]);
    if (st && st.studioId && !(c && c.composerId)) return 'studio';
    return 'composer';
  }

  // profiles.onboarding_completed (docs/infrastructure.md, chantier "flux d'inscription") —
  // lecture directe sur la table, pas de RPC nécessaire (policy RLS "own profile" déjà en place,
  // supabase/migrations/20260831102636_rls_policies.sql).
  async function getMyProfile() {
    const { data: userData } = await getClient().auth.getUser();
    if (!userData || !userData.user) return { profile: null, error: null };
    const { data, error } = await getClient().from('profiles').select('onboarding_completed').maybeSingle();
    if (error) return { profile: null, error: error.message };
    return {
      profile: data ? { onboardingCompleted: !!data.onboarding_completed } : null,
      error: null,
    };
  }

  // RPC plutôt qu'un update direct sur profiles : aucun GRANT UPDATE de base n'existe sur cette
  // table (RLS seule ne suffit pas, voir la migration mark_onboarding_complete_rpc) — cohérent avec
  // le principe déjà en place ailleurs dans le projet ("toute écriture passe par les RPC").
  async function markOnboardingComplete() {
    const { error } = await getClient().rpc('mark_onboarding_complete');
    if (error) return { ok: false, error: error.message };
    return { ok: true, error: null };
  }

  // Suspension/réintégration de compte (docs/infrastructure.md, "Rôle admin... actée le 3
  // septembre") — réservé aux admins, l'Edge Function vérifie is_admin() elle-même. Réversible par
  // défaut, jamais présentée comme un "ban" : durationHours optionnel (30 jours par défaut côté
  // Edge Function).
  async function suspendAccount(profileId, durationHours) {
    const { data, error } = await getClient().functions.invoke('suspend-account', {
      body: { profileId, action: 'suspend', durationHours },
    });
    if (error) return { ok: false, error: await describeFunctionError(error) };
    return { ok: true, data };
  }

  async function reinstateAccount(profileId) {
    const { data, error } = await getClient().functions.invoke('suspend-account', {
      body: { profileId, action: 'reinstate' },
    });
    if (error) return { ok: false, error: await describeFunctionError(error) };
    return { ok: true, data };
  }

  // Boîte de réception admin_messages (remplace l'ancien dismissNotice()/bandeau plein écran —
  // 7 septembre) : marque comme vus tous les messages admin pas encore accusés par ce compte,
  // utilisable par n'importe quel compositeur connecté, pas admin-only (RPC
  // mark_admin_messages_seen()).
  async function markAdminMessagesSeen() {
    const { error } = await getClient().rpc('mark_admin_messages_seen');
    if (error) return { ok: false, error: error.message };
    return { ok: true, error: null };
  }

  // Suppression de compte (29/09, migration 20260929070000) : 30 jours d'annulation ; seul l'état est lisible, la demande
  // exige de taper SUPPRIMER (revérifié par le serveur).
  async function getAccountDeletion() {
    const { data, error } = await getClient().rpc('account_deletion_status');
    return error ? { status: null, error: error.message } : { status: data, error: null };
  }
  async function requestAccountDeletion(confirm) {
    const { data, error } = await getClient().rpc('request_account_deletion', { p_confirm: confirm });
    return error ? { ok: false, error: error.message } : { ok: true, scheduledFor: data };
  }
  async function cancelAccountDeletion() {
    const { error } = await getClient().rpc('cancel_account_deletion');
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  // Onglet Ventes (29/09, migration 20260929090000) : { open, rows, totals } ; open=false tant que le feu vert est fermé.
  async function getMySales() {
    const { data, error } = await getClient().rpc('my_sales');
    return error ? { sales: null, error: error.message } : { sales: data, error: null };
  }

  // « Connecter un assistant » (3/11, migrations 20261102010000 et 20261103010000) : { open, tokens, limits } ; open=false tant que le feu vert est fermé.
  async function getAssistantStatus() {
    const { data, error } = await getClient().rpc('my_assistant_status');
    return error ? { status: null, error: error.message } : { status: data, error: null };
  }
  async function createAssistantToken(label, days, scopes) {
    const { data, error } = await getClient().rpc('create_assistant_token', { p_label: label, p_days: days, p_scopes: scopes });
    return error ? { token: null, error: error.message } : { token: data, error: null };
  }
  async function revokeAssistantToken(id) {
    const { error } = await getClient().rpc('revoke_assistant_token', { p_id: id });
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  window.LayerPitchAuth = { getAssistantStatus, createAssistantToken, revokeAssistantToken, getMySales, getAccountDeletion, requestAccountDeletion, cancelAccountDeletion,
    signInWithMagicLink, verifyEmailOtp, signOut, getSession, onAuthStateChange, inviteTester, getAdminPreview, setAdminPreview,
    getMyComposerId, getMyComposerHandle, ensureMyComposerProfile,
    getMyStudioId, getMyLandingSpace, ensureMyStudioProfile, getMyProfile, markOnboardingComplete,
    suspendAccount, reinstateAccount, markAdminMessagesSeen,
    describeFunctionError, storageError, formatStorageSize,
  };
})();
