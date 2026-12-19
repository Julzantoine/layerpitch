// api/admin.js — LayerPitch, lecture agrégée admin (statistiques, liste de comptes, boîte de
// réception des compositeurs) via RPC SECURITY DEFINER gated is_admin() (docs/infrastructure.md,
// "Rôle admin... actée le 3 septembre"). Écritures de suspension : voir api/auth.js (Edge Function
// dédiée) — service_role bypass RLS, pas de RPC pour cette partie-là.

(function () {
  // Client Supabase partagé (api/supabase-client.js) — voir ce fichier pour le pourquoi.
  function getClient() {
    return window.LayerPitchSupabaseClient.getClient();
  }

  // Statistiques agrégées v1 (docs/infrastructure.md, correction du 3 septembre) : comptages et
  // moyennes sur les tables catalogue existantes uniquement — pas de "tendances de modes de
  // lecture" (reporté, aucune table d'événements aujourd'hui).
  async function getStats(period) {
    const { data, error } = await getClient().rpc('admin_get_stats', { p_period: period || null });
    if (error) return { stats: null, error: error.message };
    return { stats: data, error: null };
  }

  // Questions de profil (4/11, admin_onboarding_profile_stats) : posées, passées, répartition des réponses.
  async function getOnboardingProfileStats() {
    const { data, error } = await getClient().rpc('admin_onboarding_profile_stats');
    if (error) return { stats: null, error: error.message };
    return { stats: data, error: null };
  }

  // Courbe d'evolution dans le temps (22 septembre) : mêmes métriques que "nouveaux sur la
  // période" ci-dessus, mais regroupées par semaine/mois plutôt qu'un seul total — voir
  // admin_get_growth_series() (aucune table d'événements, uniquement created_at déjà existant).
  async function getGrowthSeries(granularity, periods) {
    const { data, error } = await getClient().rpc('admin_get_growth_series', {
      p_granularity: granularity || 'week',
      p_periods: periods || 12,
    });
    if (error) return { growth: null, error: error.message };
    return { growth: data, error: null };
  }

  // Tableau « Tutoriel » (13/11, admin_tutorial_stats) : entonnoir par leçon + courbe par jour. p_days : 7, 30 ou 0 (tout).
  async function getTutorialStats(days) {
    const { data, error } = await getClient().rpc('admin_tutorial_stats', { p_days: days == null ? 30 : days });
    if (error) return { stats: null, error: error.message };
    return { stats: data, error: null };
  }

  // Tableau « Accueil » (02/12, admin_landing_stats) : mesures de la page d'accueil. p_days : 7, 30 ou 0 (tout).
  async function getLandingStats(days) {
    const { data, error } = await getClient().rpc('admin_landing_stats', { p_days: days == null ? 30 : days });
    if (error) return { stats: null, error: error.message };
    return { stats: data, error: null };
  }

  async function listAccounts(search) {
    const { data, error } = await getClient().rpc('admin_list_accounts', { p_search: search || null });
    if (error) return { accounts: null, error: error.message };
    return {
      accounts: (data || []).map(row => ({
        profileId: row.profile_id, email: row.email, createdAt: row.created_at,
        isComposer: row.is_composer, composerHandle: row.composer_handle,
        isStudio: row.is_studio, isFan: row.is_fan,
        suspended: row.suspended, bannedUntil: row.banned_until,
      })),
      error: null,
    };
  }

  // Boîte de réception des compositeurs (admin_messages, remplace l'ancien bandeau plein écran
  // platform_settings — 7 septembre). Historique complet, messages diffusés ET personnels : lu par
  // admin_list_messages() (8 octobre) plutôt qu'en direct, car la règle de lecture de la table ne
  // montre à un compte que les messages diffusés ou adressés à lui -- un message adressé à un autre
  // compte serait invisible (et impossible à supprimer) pour l'admin qui l'a envoyé.
  async function listAdminMessages() {
    const { data, error } = await getClient().rpc('admin_list_messages');
    if (error) return { messages: null, error: error.message };
    return {
      messages: (data || []).map(m => ({
        id: m.id, body: m.body || {}, title: m.title || {}, createdAt: m.created_at,
        existingAccountsOnly: !!m.existing_accounts_only,
        recipientId: m.recipient_id || null, recipientEmail: m.recipient_email || null, emailNotify: !!m.email_notify,
        welcome: !!m.welcome,
      })),
      error: null,
    };
  }

  // messages : { <code langue>: <texte> }, ex. { fr: '...', en: '...' } — même structure ouverte au
  // nombre de langues que l'ancien bandeau. existingAccountsOnly (20 septembre) : le message reste
  // une seule ligne diffusée mais n'est visible que des comptes créés avant l'envoi (voir
  // supabase/migrations/20260920010000_admin_messages_existing_accounts_only.sql).
  // titles (21 septembre, optionnel) : même forme { <code langue>: <titre> } ; les langues laissées
  // vides sont écartées, et si aucune n'est renseignée le paramètre n'est pas envoyé du tout (le
  // message retombe sur le titre générique côté backstage).
  // recipientIds (8 octobre, optionnel) : liste d'identifiants de compte ; vide ou absente = message
  // diffusé à tous (comportement historique). Sinon un message personnel par compte (admin_send_message
  // accepte un seul p_recipient_id), envoyés un par un : si l'un échoue les autres déjà partis le
  // restent, et la réponse dit combien sont partis (sent) pour que l'admin ne les renvoie pas.
  // Un envoi ciblé n'est jamais « comptes existants uniquement » (sans objet pour un compte précis).
  // emailNotify (8 octobre) : pour un envoi ciblé seulement, demande aussi l'e-mail de notification
  // (sans effet sur une diffusion, qui en envoie toujours un).
  async function sendAdminMessage(messages, existingAccountsOnly, titles, recipientIds, emailNotify) {
    const cleanTitles = {};
    Object.keys(titles || {}).forEach(code => { const t = String(titles[code] || '').trim(); if (t) cleanTitles[code] = t; });
    const targets = Array.isArray(recipientIds) && recipientIds.length > 0 ? recipientIds : [null];
    let sent = 0;
    for (const recipientId of targets) {
      const params = { p_messages: messages, p_existing_accounts_only: recipientId ? false : !!existingAccountsOnly };
      if (recipientId) { params.p_recipient_id = recipientId; if (emailNotify) params.p_email_notify = true; }
      if (Object.keys(cleanTitles).length > 0) params.p_titles = cleanTitles;
      const { error } = await getClient().rpc('admin_send_message', params);
      if (error) return { ok: false, error: error.message, sent };
      sent++;
    }
    return { ok: true, error: null, sent };
  }

  async function deleteAdminMessage(id) {
    const { error } = await getClient().rpc('admin_delete_message', { p_id: id });
    if (error) return { ok: false, error: error.message };
    return { ok: true, error: null };
  }

  // Retouche d'un message déjà envoyé (15/10) : même forme { <code langue>: <texte> } que l'envoi. Sans
  // notification ni e-mail ; une diffusion étant une seule ligne, la correction vaut pour tous.
  async function updateAdminMessage(id, messages, titles) {
    const { error } = await getClient().rpc('admin_update_message', { p_id: id, p_body: messages, p_title: cleanTitleMap(titles) });
    if (error) return { ok: false, error: error.message };
    return { ok: true, error: null };
  }

  // Messages automatiques de la plateforme (15/10, platform_message_templates) : bienvenue des nouveaux
  // arrivants. Une modification ne touche que les futurs arrivants.
  async function listNativeMessages() {
    const { data, error } = await getClient().rpc('admin_list_native_messages');
    if (error) return { messages: null, error: error.message };
    return { messages: (data || []).map(m => ({ key: m.key, title: m.title || {}, body: m.body || {}, updatedAt: m.updated_at })), error: null };
  }

  async function updateNativeMessage(key, messages, titles) {
    const { error } = await getClient().rpc('admin_update_native_message', { p_key: key, p_body: messages, p_title: cleanTitleMap(titles) });
    if (error) return { ok: false, error: error.message };
    return { ok: true, error: null };
  }

  // Supprime le modèle : plus de message de bienvenue automatique pour les futurs arrivants
  // (« enregistrer » le recrée).
  async function deleteNativeMessage(key) {
    const { error } = await getClient().rpc('admin_delete_native_message', { p_key: key });
    if (error) return { ok: false, error: error.message };
    return { ok: true, error: null };
  }

  // Titres : les langues laissées vides sont écartées (même règle que sendAdminMessage).
  function cleanTitleMap(titles) {
    const out = {};
    Object.keys(titles || {}).forEach(code => { const t = String(titles[code] || '').trim(); if (t) out[code] = t; });
    return out;
  }

  // Rapport des AdReels de tous les compositeurs (4/10) : chiffres et liens, sans e-mail ni contenu (admin_adreels_report).
  async function getAdReelsReport() {
    const { data, error } = await getClient().rpc('admin_adreels_report');
    if (error) return { report: null, error: error.message };
    return { report: data || [], error: null };
  }

  // Suppression définitive et immédiate d'un compte (11/12, migration 20261211010000) : avance l'échéance de suppression
  // à maintenant (admin_schedule_account_deletion, mêmes blocages que la suppression demandée par le compte), puis lance
  // process-account-deletions, qui efface tout ce qui n'est pas vendu et supprime l'identité de connexion (l'adresse e-mail
  // redevient libre). Si l'appel de la fonction échoue, la suppression reste échue : la tâche quotidienne la reprendra.
  // « Ce que voit ce compte » (19/12) : fiche en lecture seule (palier réel, feux verts, fonctions accordées ou non et pourquoi).
  async function getAccountView(profileId) {
    const { data, error } = await getClient().rpc('admin_account_view', { p_profile_id: profileId });
    if (error) return { view: null, error: error.message };
    return { view: data, error: null };
  }

  async function deleteAccountNow(profileId) {
    const { error } = await getClient().rpc('admin_schedule_account_deletion', { p_profile: profileId });
    if (error) return { ok: false, error: error.message };
    const { data, error: fnError } = await getClient().functions.invoke('process-account-deletions', { body: {} });
    if (fnError) return { ok: false, scheduled: true, error: await window.LayerPitchAuth.describeFunctionError(fnError) };
    const allErrors = ((data && data.errors) || []).map(String);
    const errors = allErrors.filter(e => e.startsWith(profileId));
    const deletedIds = (data && data.deleted) || [];
    // La fonction traite TOUS les comptes échus : on signale ceux qui sont partis en même temps.
    const others = deletedIds.filter(id => id !== profileId).length;
    if (!deletedIds.includes(profileId)) return { ok: false, scheduled: true, others, error: errors.join(' ; ') || 'compte non traité' };
    // Base effacée mais identité de connexion restée : l'adresse n'est PAS libre, et la tâche de nuit ne la reprendra pas
    // (le compte n'est plus « échu ») : à supprimer à la main dans Supabase → Authentication → Users.
    const authFailed = errors.some(e => e.includes('identité de connexion'));
    if (authFailed) return { ok: false, authFailed: true, others, error: errors.join(' ; ') };
    return { ok: true, others, warnings: errors.concat(allErrors.filter(e => !e.startsWith(profileId) && !e.startsWith('file '))), error: null };
  }

  window.LayerPitchAdmin = { getAdReelsReport, getStats, getOnboardingProfileStats, getGrowthSeries, getTutorialStats, getLandingStats, listAccounts, getAccountView, deleteAccountNow, listAdminMessages, sendAdminMessage, deleteAdminMessage, updateAdminMessage, listNativeMessages, updateNativeMessage, deleteNativeMessage };
})();
