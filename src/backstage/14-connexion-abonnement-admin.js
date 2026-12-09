/* ---------------- Connexion Postgres (lien magique) — minimum nécessaire pour débloquer les RPC
 * upsert_* (current_composer_id() exige un appelant authentifié depuis le 31 août), pas le grand
 * chantier de remplacement de l'auth des testeurs bêta (toujours réservé à une session dédiée).
 * Réutilise api/auth.js tel quel, testé de bout en bout le 31 août (auth-test.html).
 */
// Handle public du compositeur connecté (docs/infrastructure.md, chantier backstage hébergé) —
// mis en cache à chaque changement de session plutôt que refait à la demande, pour que
// computeAdReelUrl() reste synchrone (huit points d'appel, dont plusieurs hors contexte async).
let myComposerHandle = null;
async function refreshMyComposerHandle(session) {
  if (!session || !session.user) { myComposerHandle = null; return; }
  const { handle } = await window.LayerPitchAuth.getMyComposerHandle();
  myComposerHandle = handle || null;
  // computeAdReelUrl() dépend de myComposerHandle, chargé de façon asynchrone ici -- si le lien public
  // a déjà été affiché avant que cet appel réseau revienne (course avec loadData()), le rafraîchir
  // maintenant pour ne pas laisser affiché un lien absent/périmé (bug remonté le 11 septembre).
  if (adReels.length) { renderAdReelSelect(); fillAdReelSlugField(adReels.find(a => a.id === currentAdReelId)); }
}

// Palier effectif du compositeur pour le gating de l'apparence (Chantier Apparence Phase 3, 4
// septembre) : pas une lecture brute de composer_profiles.plan -- un essai reverse trial actif doit
// débloquer les réglages Starter/Pro, pas seulement Free. effective_plan_quotas() (SQL) ne renvoie
// jamais un plan boosté (son champ `plan` reste toujours le palier brut, même en essai) -- get_trial_status(),
// déjà câblé ci-dessous pour le panneau "Mon abonnement", est le seul mécanisme qui expose trial_ends_at
// côté client, donc réutilisé ici plutôt que d'ajouter une fonction SQL de plus. Le rôle admin n'est pas
// pris en compte ici -- chantier de gating admin séparé, pas encore fini ailleurs dans le backstage.
function effectiveTierFromTrialStatus(status) {
  if (!status) return 'free';
  // Aperçu admin actif ("Voir en tant que") : le serveur renvoie déjà le palier simulé dans `plan`.
  if (status.previewActive) return status.plan || 'free';
  const trialEndsAt = status.trialEndsAt ? new Date(status.trialEndsAt) : null;
  if (trialEndsAt && trialEndsAt > new Date()) return 'pro';
  return status.plan || 'free';
}
// Palier RÉEL (jamais simulé) : sert uniquement à figer le palier dans ce qui est PUBLIÉ -- une
// publication faite pendant un aperçu admin garde le vrai palier (décision du 23 septembre).
function realTierFromTrialStatus(status) {
  if (!status) return 'free';
  const trialEndsAt = status.trialEndsAt ? new Date(status.trialEndsAt) : null;
  if (trialEndsAt && trialEndsAt > new Date()) return 'pro';
  return status.realPlan || status.plan || 'free';
}
// Optimiste avant la première résolution (évite un flash de galerie Free le temps que la
// session/RPC réponde) -- recalculé par renderSubscriptionPanel() à chaque connexion/changement de
// session, et par publishAll() indépendamment (résolution fraîche à chaque publication, jamais mise
// en cache pour ça -- voir plan de chantier).
let currentEffectivePlan = 'starter';

// Calcule le palier effectif du compositeur connecté (docs/infrastructure.md, chantier 4b —
// décisions du 3 septembre : essai reverse trial de 30 jours sans carte, retombée automatique sur
// Free à l'expiration) -- currentEffectivePlan gate l'apparence par palier, l'onglet Analytics et le
// style de forme d'onde (voir plus bas), donc calculé ici même sans plus aucun panneau "Mon
// abonnement" dans le backstage (retiré le 5 septembre, remplacé par mon-compte.html) : ne JAMAIS
// faire dépendre ce calcul de l'existence d'un élément du DOM.
async function renderSubscriptionPanel(session) {
  if (!session || !session.user) return;
  await loadPostgresReadScripts();
  const { status, error } = await window.LayerPitchSubscriptions.getTrialStatus();
  if (error) return;
  if (!status) {
    currentEffectivePlan = 'free';
    renderAppearancePanelForTier();
    renderAnalyticsPanelForTier();
    return;
  }
  currentEffectivePlan = effectiveTierFromTrialStatus(status);
  syncAdminPreviewUi(status);
  renderAppearancePanelForTier();
  renderAnalyticsPanelForTier();
}

// Sélecteur admin "Voir en tant que" (23 septembre) : le palier simulé est mémorisé côté serveur
// (admins.preview_tier) et appliqué par get_trial_status / composer_effective_tier /
// effective_plan_quotas pour le SEUL compte admin concerné. Bandeau permanent tant qu'il est actif.
function syncAdminPreviewUi(status) {
  const active = !!(status && status.previewActive);
  const select = document.getElementById('adminPreviewTier');
  const banner = document.getElementById('adminPreviewBanner');
  const label = document.getElementById('adminPreviewBannerLabel');
  if (select) select.value = active ? status.plan : '';
  if (banner) banner.hidden = !active;
  if (label && active) label.textContent = tr('adminPreviewBanner', { plan: (ACCOUNT_MENU_PLAN_LABELS[status.plan] || status.plan) });
}
async function setAdminPreviewTier(tier) {
  if (typeof hasUnsavedEdits !== 'undefined' && hasUnsavedEdits && !(await window.LayerPitchNotify.confirm(tr('adminPreviewUnsavedConfirm'), { danger: true }))) {
    const { session } = await window.LayerPitchAuth.getSession();
    await renderSubscriptionPanel(session); // remet le sélecteur sur l'état réel
    return;
  }
  await loadPostgresReadScripts();
  const { ok, error } = await window.LayerPitchSubscriptions.setMyPreviewTier(tier);
  if (!ok) { window.LayerPitchNotify.error(tr('adminPreviewError') + ' ' + error); return; }
  // Rechargement : tout ce qui dépend du palier (apparence, forme d'onde, quotas, analytique...) est
  // évalué à des dizaines d'endroits -- plus fiable que de tous les redessiner un par un. Le choix
  // est mémorisé côté serveur, il survit au rechargement.
  location.reload();
}
// Masque les panneaux de debug/admin (outils de test, connexion de secours, invitation testeur,
// lien vers le panneau admin) pour tout compte non-admin -- trouvé le 4 septembre, jamais
// filtré jusqu'ici (seule la liste d'emails Cloudflare Access limitait qui atteint la page du
// tout, docs/infrastructure.md). Confort d'affichage uniquement, comme dans admin.html : la vraie
// barrière reste is_admin() côté serveur (RPC SECURITY DEFINER, RLS) sur chaque action, jamais
// cette vérification client seule.
const ADMIN_ONLY_PANEL_IDS = ['panelAdminTools', 'panelPgWrite', 'panelAdminLink', 'adminPreviewMenuWrap', 'appAdminTierOverrideWrap', 'accountMenuDemo'];
// La bibliothèque vidéo / capture (navItemVideoLibrary, panelVideoLibrary) avait été ouverte à tout
// compositeur connecté le 16 septembre (voir
// supabase/migrations/20260916040000_open_capture_video_to_composers.sql, toujours en place côté
// RPC) puis regrisée pour tout le monde SAUF l'admin le même jour, une fois la compression vidéo
// côté navigateur confirmée trop lente pour un vrai usage (moteur multi-coeur essayé et abandonné,
// voir layerpitch_video_compression_single_thread_limit.md) -- pas une régression de sécurité, un
// simple bouton nav désactivé (navVideoLibraryBadge) ; le RPC reste ouvert, donc à re-durcir en base
// aussi si jamais ça devait rester fermé pour de bon. Prévu : rouvrir la compression côté serveur
// avant de rouvrir cette zone à tout le monde.
// Statut admin mis en cache une fois par session (7 septembre) -- lu par renderPacks() pour
// désactiver la case "en vente" (voir plus bas, un compositeur ordinaire ne doit pas pouvoir mettre
// son propre pack en vente). Confort d'affichage uniquement : la vraie barrière est désormais
// dans upsert_pack lui-même (supabase/migrations/20260907090000_upsert_pack_buyable_admin_only.sql),
// pas cette variable -- un appel RPC direct contournant l'UI reste bloqué même si ce flag est faux
// à tort.
let currentUserIsAdmin = false;
// Droits du compte connecté lus dans la matrice (chantier profils et permissions, 27-28/09) : my_entitlements()
// renvoie, pour chaque fonction de chaque profil du compte, { allowed, amount, level } avec les feux verts déjà
// appliqués. Remplace peu à peu les grisages fondés sur currentUserIsAdmin. Tant que la réponse n'est pas arrivée,
// can() répond « non » : rien ne s'ouvre par erreur, et le serveur refuse de toute façon (même matrice).
let myEntitlements = {};
function can(feature) { const e = myEntitlements[feature]; return !!(e && e.allowed); }
// Feux verts (feature_flags) vus par le compte connecté : ouvert si le feu vert est donné OU si le compte est admin.
let myFlags = {};
// État RÉEL des feux verts (released = ouvert à tout le monde), distinct de myFlags qui vaut « oui » aussi pour un admin.
let myFlagsReleased = {};
function flagOpen(key) { return !!myFlags[key]; }
// Fonctions audio : le feu vert global 'audio_fx' ouvre tout, sinon chaque sous-clé (pitch, triggers, rtpc…) séparément.
function fxOpen(key) { return flagOpen('audio_fx') || flagOpen(key); }
function entitlementLevel(feature) { const e = myEntitlements[feature]; return e && e.allowed ? e.level : null; }
async function loadMyEntitlements() {
  const { data, error } = await window.LayerPitchSupabaseClient.getClient().rpc('my_entitlements');
  if (error) { console.warn('my_entitlements() en erreur, droits inchangés :', error.message || error); return; }
  const next = {};
  (data || []).forEach(r => { next[r.feature] = { allowed: r.allowed, amount: r.amount == null ? null : Number(r.amount), level: r.level, plan: r.plan, source: r.source }; });
  myEntitlements = next;
  const flags = await window.LayerPitchSupabaseClient.getClient().rpc('my_feature_flags');
  if (flags.error) { console.warn('my_feature_flags() en erreur, feux verts inchangés :', flags.error.message || flags.error); return; }
  const nf = {};
  const nr = {};
  (flags.data || []).forEach(r => { nf[r.key] = !!r.allowed; nr[r.key] = !!r.released; });
  myFlags = nf;
  myFlagsReleased = nr;
  if (window.LayerPitchAppearance && window.LayerPitchAppearance.setCharte) window.LayerPitchAppearance.setCharte(!!nf.charte_jour_nuit); // charte jour / nuit (08/12)
  if (window.LayerPitchShell && window.LayerPitchShell.setHelpAllowed) window.LayerPitchShell.setHelpAllowed(!!nf.help_toggle); // bouton « ? » de la barre
  // Les droits arrivent parfois APRÈS l'ouverture de l'onglet Vidéo (11/11, retour de Jules-Antoine : « Atelier » au lieu des projets) :
  // la colonne des projets se remet alors d'accord avec le vrai droit et charge la liste.
  try { if (typeof enableUniversalMenus === 'function') enableUniversalMenus(); } catch (e) { console.warn(e); }
  try { if (typeof preloadVideoProjectList === 'function' && document.getElementById('videoCols')) preloadVideoProjectList(); } catch (e) { /* onglet Vidéo pas prêt */ }
}
// Repère « fonction non ouverte au public » (23/11) : pour un admin, tout élément piloté par un feu vert encore fermé
// reçoit un liseré violet en pointillés + une étiquette ADMIN, et une pastille flottante liste tous les feux fermés.
// Les éléments créés à la volée (cartes, listes) ne sont pas listés ici : ils figurent dans la pastille.
const ADMIN_ONLY_MARK_TARGETS = {
  new_nav: ['#navSwitchBtn'],
  universal_menus: ['#adReelSelectButton'],
  video_upload: ['#navItemVideoLibrary', '#navItemMontage'],
  studio_space: ['#accountMenuStudio', '#navSectionStudio', '#navLinkStudioLibrary', '#navLinkStudioTeam', '#navLinkStudioPlan'],
  composer_directory: ['#accountMenuDirectory', '#navLinkDirectory'],
  projects: ['#accountMenuProjects', '#navLinkProjects'],
  shop: ['#navLinkCatalog'],
  adreel_socials: ['#btnAddSocialsBlock'],
  adreel_link_preview_block: ['#btnAddLinkPreviewBlock'],
  adreel_map: ['#btnAddMapBlock'],
  bulk_drop: ['#libraryFolderImport', '#sfxLibraryDrop'],
  audio_history: ['.lp-audio-history-btn'],
  sends_tracking: ['#navItemSends', '#btnSendAdReel']
};
function renderAdminOnlyMarks(isAdmin) {
  document.querySelectorAll('.lp-admin-only').forEach(el => { el.classList.remove('lp-admin-only'); el.removeAttribute('data-admin-only-flag'); });
  let pill = document.getElementById('adminOnlyPill');
  const closed = isAdmin ? Object.keys(myFlagsReleased).filter(k => !myFlagsReleased[k]) : [];
  if (!isAdmin || !closed.length) { if (pill) pill.remove(); return; }
  closed.forEach(k => (ADMIN_ONLY_MARK_TARGETS[k] || []).forEach(sel => {
    document.querySelectorAll(sel).forEach(el => { el.classList.add('lp-admin-only'); el.setAttribute('data-admin-only-flag', k); });
  }));
  if (!pill) {
    pill = document.createElement('div');
    pill.id = 'adminOnlyPill';
    pill.className = 'admin-only-pill';
    document.body.appendChild(pill);
  }
  pill.innerHTML = '<button type="button" class="admin-only-pill-btn" aria-expanded="false">Admin seulement : ' + closed.length + '</button>' +
    '<div class="admin-only-pill-list" hidden><strong>Pas encore ouvert au public</strong><ul>' +
    closed.map(k => '<li><code>' + escapeHtml(k) + '</code></li>').join('') + '</ul></div>';
  const btn = pill.querySelector('button'), list = pill.querySelector('.admin-only-pill-list');
  btn.addEventListener('click', () => { list.hidden = !list.hidden; btn.setAttribute('aria-expanded', String(!list.hidden)); });
}
async function renderAdminOnlyPanels(session) {
  let isAdmin = false;
  if (session && session.user) {
    await loadPostgresReadScripts();
    // Plusieurs événements d'auth arrivent au chargement (session en cache, puis jeton rafraîchi) et
    // lancent chacun cette vérification en parallèle. Un appel parti avec un jeton expiré répond en
    // ERREUR (data null) -- auparavant lu comme "pas admin", et s'il se résolvait en dernier il
    // regrisait tout pour l'admin (constaté le 25/09 par Jules-Antoine, connecté admin). Désormais :
    // un nouvel essai, puis une erreur ne change jamais le statut déjà connu.
    const client = window.LayerPitchSupabaseClient.getClient();
    let res = await client.rpc('is_admin');
    if (res.error) {
      await new Promise(r => setTimeout(r, 1500));
      res = await client.rpc('is_admin');
    }
    if (res.error) {
      console.warn('is_admin() en erreur, statut admin inchangé :', res.error.message || res.error);
      return;
    }
    isAdmin = !!res.data;
  }
  currentUserIsAdmin = isAdmin;
  if (session && session.user) await loadMyEntitlements();
  if (adReels.length) fillAdReelSlugField(adReels.find(a => a.id === currentAdReelId)); // champ d'adresse : admin seulement
  ADMIN_ONLY_PANEL_IDS.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.hidden = !isAdmin;
  });
  const videoNavBtn = document.getElementById('navItemVideoLibrary');
  const videoNavBadge = document.getElementById('navVideoLibraryBadge');
  if (videoNavBtn) videoNavBtn.disabled = !flagOpen('video_upload');
  if (videoNavBadge) videoNavBadge.hidden = flagOpen('video_upload');
  // Onglet Albums : admin seulement pendant la bêta (à rouvrir aux compositeurs au lancement, voir
  // le verrou jumeau dans upsert_album / claim_test_album).
  const studioLink = document.getElementById('accountMenuStudio');
  if (studioLink) studioLink.hidden = !flagOpen('studio_space');
  // Annuaire des compositeurs (23/10) : lien actif selon le feu vert « composer_directory », sinon « bientôt » grisé.
  const directoryLink = document.getElementById('accountMenuDirectory'), directoryOff = document.getElementById('accountMenuDirectoryOff');
  if (directoryLink) directoryLink.hidden = !flagOpen('composer_directory');
  if (directoryOff) directoryOff.hidden = flagOpen('composer_directory');
  const projectsLink = document.getElementById('accountMenuProjects');
  if (projectsLink) projectsLink.hidden = !flagOpen('projects');
  // Navigation commune de la barre (28/09) : Projets selon le feu vert ; rubrique Studio si le compte a un studio
  // (le sien ou celui de son équipe, casquette non masquée par « Voir en tant que ») et que l'espace studio est ouvert.
  const navProjects = document.getElementById('navLinkProjects');
  if (navProjects) navProjects.hidden = !flagOpen('projects');
  // Shop public (29/09) : lien dans la rubrique Compte, feu vert « shop » (admin seulement pendant la bêta).
  const navShop = document.getElementById('navLinkCatalog');
  if (navShop) navShop.hidden = !flagOpen('shop');
  const navDirectory = document.getElementById('navLinkDirectory');
  if (navDirectory) navDirectory.hidden = !flagOpen('composer_directory');
  // Jauge de stockage sous « Mon compte » (9/12) : le serveur décide si elle est visible (feu vert « storage_cap » ou admin).
  if (window.LayerPitchShell) window.LayerPitchShell.storageGauge(document.getElementById('navStorage'), 'composer');
  if (window.LayerPitchAuth && window.LayerPitchAuth.getMyStudioId) {
    window.LayerPitchAuth.getMyStudioId().then(({ studioId }) => {
      const show = !!studioId && flagOpen('studio_space');
      ['navSectionStudio', 'navLinkStudioLibrary', 'navLinkStudioTeam', 'navLinkStudioPlan'].forEach(id => {
        const el = document.getElementById(id); if (el) el.hidden = !show;
      });
      const library = document.getElementById('navLinkLibrary'); if (library) library.hidden = show;
      if (typeof navSyncSpace === 'function') navSyncSpace(); // sélecteur Compositeur / Studio
    });
  }
  // Bloc « Réseaux sociaux » des AdReels (28/09) : admin seulement jusqu'au feu vert. Un bloc déjà posé reste
  // modifiable et s'affiche sur la page publique ; seul l'ajout d'un nouveau bloc est verrouillé.
  const socialsBlockBtn = document.getElementById('btnAddSocialsBlock');
  if (socialsBlockBtn) socialsBlockBtn.hidden = !flagOpen('adreel_socials');
  // Bloc invisible « Aperçu du lien » (22/11) : même règle, admin seulement jusqu'au feu vert ; grisé quand l'AdReel en a déjà un.
  const linkPreviewBlockBtn = document.getElementById('btnAddLinkPreviewBlock');
  if (linkPreviewBlockBtn) linkPreviewBlockBtn.hidden = !flagOpen('adreel_link_preview_block');
  // Suivi des envois (23/11) : bouton « Envoyer à… » et onglet Envois, admin seulement jusqu'au feu vert (50-envois.js).
  const sendsOn = flagOpen('sends_tracking');
  ['navItemSends', 'btnSendAdReel'].forEach(id => { const el = document.getElementById(id); if (el) el.hidden = !sendsOn; });
  // Taille des images d'un bloc Photo (7/12) : admin seulement. Une taille déjà publiée s'affiche pour tout le monde.
  document.querySelectorAll('input[data-photo-size]').forEach(el => { el.disabled = !isAdmin; });
  // Bloc « Carte interactive » (5/12) : admin seulement jusqu'au feu vert 'adreel_map'.
  const mapBlockBtn = document.getElementById('btnAddMapBlock');
  if (mapBlockBtn) mapBlockBtn.hidden = !flagOpen('adreel_map');
  const folderImportHost = document.getElementById('libraryFolderImport');
  if (folderImportHost) folderImportHost.hidden = !flagOpen('bulk_drop'); // import d'un dossier -> morceau (11/10), même feu vert que les dépôts groupés
  if (typeof refreshPendingImports === 'function') refreshPendingImports(); // imports déposés par un assistant IA (feu vert assistant_import)
  const albumsNavBtn = document.getElementById('navItemAlbums');
  if (albumsNavBtn) albumsNavBtn.hidden = !can('sell_albums');
  if (typeof syncBackstageTour === 'function') syncBackstageTour(); // visite guidée (feu vert in_app_tour)
  // Le statut admin peut se résoudre après un premier rendu de la Bibliothèque (session déjà en cache
  // vs RPC is_admin() encore en vol) -- redessine pour refléter le grisage pitch correctement, sans quoi
  // un admin verrait le pitch grisé jusqu'au prochain clic (renderLibrary() no-op si le panneau n'est pas
  // monté, voir sa garde en tête de fonction).
  renderLibrary();
  if (typeof syncNewNav === 'function') syncNewNav(); // nouvelle barre (feu vert new_nav)
  renderAdminOnlyMarks(isAdmin);
  const sfxDrop = document.getElementById('sfxLibraryDrop');
  if (sfxDrop) sfxDrop.classList.toggle('is-disabled', !flagOpen('bulk_drop'));
  const sfxDropHint = document.getElementById('sfxBatchDropAdminHint');
  if (sfxDropHint) sfxDropHint.textContent = flagOpen('bulk_drop') ? '' : tr('fxAdminOnlyHint');
  if (typeof renderSfxLibrary === 'function') renderSfxLibrary(); // même raison : l'entrée "Espace" des Sfx est réservée à l'admin
  if (typeof renderPacks === 'function') renderPacks(); // prix et catalogue abonnés : droits lus dans la matrice
}
// Demandes d'accès, invitation des testeurs, invitations envoyées et feux verts : déplacés dans le panneau admin (admin.html, 10/10).
function renderPgAuthStatus(session) {
  const el = document.getElementById('pgAuthStatus');
  const signOutBtn = document.getElementById('btnPgSignOut');
  if (!el) return;
  if (session && session.user) {
    el.textContent = 'Connecté en tant que ' + session.user.email;
    if (signOutBtn) signOutBtn.style.display = '';
  } else {
    el.textContent = 'Non connecté.';
    if (signOutBtn) signOutBtn.style.display = 'none';
  }
}
// Libellés courts, même mapping que planLabel() dans mon-compte.html -- pas mutualisé dans un
// module partagé pour un objet de trois entrées utilisé à un seul endroit ici.
const ACCOUNT_MENU_PLAN_LABELS = { free: 'Free', starter: 'Starter', pro: 'Pro' };
async function renderAccountMenu(session) {
  const emailEl = document.getElementById('accountMenuEmail');
  const planEl = document.getElementById('accountMenuPlan');
  const avatarEl = document.getElementById('accountMenuAvatar');
  const signOutBtn = document.getElementById('btnAccountSignOut');
  if (!emailEl) return;
  if (session && session.user) {
    emailEl.textContent = session.user.email;
    if (avatarEl) avatarEl.textContent = (session.user.email || '?').trim().charAt(0).toUpperCase() || '?';
    if (signOutBtn) signOutBtn.hidden = false;
    // Langue du backstage enregistrée sur le compte (21/09) : l'email d'annonce (notify-admin-message)
    // part dans cette langue -- jusqu'ici elle n'existait que dans localStorage, illisible côté
    // serveur. Fire-and-forget : jamais bloquant pour l'ouverture du backstage.
    loadPostgresReadScripts().then(() => window.LayerPitchNotificationPrefs.syncMyLang(currentLang())).catch(() => {});
    // Palier affiché directement dans le menu (15/09, chantier de regroupement des réglages de
    // compte) : évite d'ouvrir "Mon compte" juste pour savoir où on en est.
    if (planEl) {
      await loadPostgresReadScripts();
      const { status } = await window.LayerPitchSubscriptions.getTrialStatus();
      if (status && status.plan) {
        planEl.textContent = tr('accountMenuPlanLabel', { plan: ACCOUNT_MENU_PLAN_LABELS[status.plan] || status.plan });
        planEl.hidden = false;
      } else {
        planEl.hidden = true;
      }
    }
  } else {
    emailEl.textContent = tr('accountMenuNotConnected');
    if (avatarEl) avatarEl.textContent = '?';
    if (signOutBtn) signOutBtn.hidden = true;
    if (planEl) planEl.hidden = true;
  }
}
function initAccountMenuUi() {
  const menuBtn = document.getElementById('btnAccountMenu');
  const dropdown = document.getElementById('accountMenuDropdown');
  const signOutBtn = document.getElementById('btnAccountSignOut');
  if (!menuBtn || !dropdown) return;
  const closeMenu = () => { dropdown.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); };
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = dropdown.hidden;
    dropdown.hidden = !willOpen;
    menuBtn.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) document.dispatchEvent(new CustomEvent('lp-header-menu-open', { detail: 'account' }));
  });
  // stopPropagation() ci-dessus empêche le clic sur ce bouton d'atteindre le gestionnaire "clic
  // ailleurs" de la boîte de réception : les deux menus s'excluent donc via cet événement dédié.
  document.addEventListener('lp-header-menu-open', (e) => { if (e.detail !== 'account' && !dropdown.hidden) closeMenu(); });
  document.addEventListener('click', (e) => {
    if (!dropdown.hidden && !dropdown.contains(e.target) && e.target !== menuBtn) closeMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  if (signOutBtn) {
    signOutBtn.addEventListener('click', async () => {
      closeMenu();
      await loadPostgresReadScripts();
      await window.LayerPitchAuth.signOut();
      window.location.replace('bienvenue.html');
    });
  }
  const feedbackBtn = document.getElementById('btnAccountFeedback');
  if (feedbackBtn) feedbackBtn.addEventListener('click', () => { closeMenu(); openFeedbackModal(); });
}
// Boîte de réception unique (15 septembre, fusion des deux cloches précédentes "Messages de
// LayerPitch" et "Notifications" — Jules-Antoine les trouvait redondantes côte à côte). Les deux
// sources de données restent distinctes en base (admin_messages/admin_message_reads pour les
// annonces plateforme -- lecture publique + lignes de lecture propres au compositeur, un message
// n'a pas un seul destinataire ; contact_messages pour les messages du bloc "Contact" public --
// simple flag seen_at, un message ici a exactement un destinataire) : seule la présentation est
// unifiée. Depuis le 21 septembre (retour direct : "s'inspirer de YT"), une seule liste
// chronologique mêle les deux sources au lieu de deux sections empilées.
const INBOX_ICON_ANNOUNCEMENT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="1.5"/><path d="M3.5 7l8.5 6.5L20.5 7"/></svg>'; // enveloppe (8/10) : l'ancien mégaphone ressemblait à un bouton de lecture audio
const INBOX_ICON_MESSAGE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5h16a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H9.5l-4 4V16H4a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1z"/></svg>';
const INBOX_ICON_COLLAPSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
function formatRelativeTime(iso) {
  const lang = currentLang() === 'en' ? 'en' : 'fr';
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (abs < 60) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 30 * 86400) return rtf.format(Math.round(diffSec / 86400), 'day');
  return new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR');
}
// Cloche du Backstage (28/09 soir) : mêmes données que la cloche commune des autres pages (layerpitch-shell.js :
// annonces, messages de contact, nouveautés des Projets, invitations), vérifiées chaque minute, bandeau à l'arrivée.
let inboxWired = false;
async function renderInboxBell(session) {
  const badge = document.getElementById('inboxBellBadge');
  const emptyEl = document.getElementById('inboxEmpty');
  const listEl = document.getElementById('inboxList');
  if (!badge || !emptyEl || !listEl) return;
  if (!session || !session.user || !window.LayerPitchShell) {
    badge.hidden = true;
    listEl.innerHTML = ''; emptyEl.hidden = false;
    return;
  }
  await loadPostgresReadScripts();
  if (inboxWired) return window.LayerPitchShell.refreshInbox();
  inboxWired = true;
  window.LayerPitchShell.onInbox(items => drawInboxBell(items));
  window.LayerPitchShell.startInbox();
}
function drawInboxBell(items) {
  const badge = document.getElementById('inboxBellBadge');
  const emptyEl = document.getElementById('inboxEmpty');
  const listEl = document.getElementById('inboxList');
  if (!badge || !listEl) return;
  const shown = items.slice(0, 20);
  listEl.innerHTML = shown.map(it => `
    <${it.href ? `a href="${escapeAttr(it.href)}"` : 'div'} class="inbox-item${it.unread ? ' unread' : ''}"${it.href ? ' style="text-decoration:none;color:inherit"' : ''}>
      <div class="inbox-icon">${it.kind === 'announcement' ? INBOX_ICON_ANNOUNCEMENT : INBOX_ICON_MESSAGE}</div>
      <div class="inbox-body">
        <div class="inbox-title-row">
          <div class="inbox-title">${escapeHtml(it.title)}</div>
          <button class="inbox-collapse" type="button" hidden title="${tr('inboxReadLess')}" aria-label="${tr('inboxReadLess')}">${INBOX_ICON_COLLAPSE}</button>
        </div>
        <div class="inbox-text">${escapeHtmlLinkify(it.text || '')}</div>
        <button class="inbox-more" type="button" hidden>${tr('inboxReadMore')}</button>
        <div class="inbox-time">${formatRelativeTime(it.createdAt)}</div>
      </div>
      <div class="inbox-dot"></div>
    </${it.href ? 'a' : 'div'}>`).join('');
  emptyEl.hidden = shown.length > 0;
  const unreadCount = shown.filter(it => it.unread).length;
  badge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
  badge.hidden = !unreadCount;
}
function initInboxBellUi() {
  const bellBtn = document.getElementById('btnInboxBell');
  const dropdown = document.getElementById('inboxBellDropdown');
  if (!bellBtn || !dropdown) return;
  // Le bouton "Lire la suite" n'a de sens que si le texte est réellement tronqué : mesurable
  // seulement une fois le menu affiché (hidden = aucune dimension), donc à chaque ouverture.
  const refreshClamps = () => {
    dropdown.querySelectorAll('.inbox-item').forEach(item => {
      const text = item.querySelector('.inbox-text');
      const more = item.querySelector('.inbox-more');
      const collapse = item.querySelector('.inbox-collapse');
      if (!text || !more) return;
      const expanded = text.classList.contains('expanded');
      more.hidden = !(expanded || text.scrollHeight > text.clientHeight + 1);
      more.textContent = tr(expanded ? 'inboxReadLess' : 'inboxReadMore');
      // Bouton de repli en haut du message (21/09) : un long message déplié met "Réduire" tout en
      // bas, hors de vue -- la flèche à côté du titre reste toujours à portée.
      if (collapse) collapse.hidden = !expanded;
    });
  };
  const closeMenu = () => {
    dropdown.hidden = true; bellBtn.setAttribute('aria-expanded', 'false');
    // Les points "non lu" ont servi pendant cette ouverture (les messages sont marqués vus à
    // l'ouverture) : plus la peine de les remontrer si on rouvre sans recharger la page.
    dropdown.querySelectorAll('.inbox-item.unread').forEach(el => el.classList.remove('unread'));
  };
  dropdown.addEventListener('click', (e) => {
    const more = e.target.closest('.inbox-more');
    const collapse = e.target.closest('.inbox-collapse');
    // Un clic n'importe où sur un message (hors lien) l'ouvre ou le referme, comme « Lire la suite » (8/10 : le texte d'aperçu ne réagissait pas au clic).
    const onItem = !more && !collapse && !e.target.closest('a') && e.target.closest('.inbox-item');
    if (!more && !collapse && !onItem) return;
    if (onItem && (onItem.tagName === 'A' || !onItem.querySelector('.inbox-text'))) return;
    e.preventDefault();
    const item = (more || collapse || onItem).closest('.inbox-item');
    const text = item.querySelector('.inbox-text');
    if (collapse) text.classList.remove('expanded'); else text.classList.toggle('expanded');
    refreshClamps();
    // Après un repli, le message peut se retrouver hors de vue (la liste défile dans le menu).
    if (!text.classList.contains('expanded')) item.scrollIntoView({ block: 'nearest' });
  });
  bellBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (typeof homeBellIntercept === 'function' && homeBellIntercept()) return; // Accueil ouvert : la cloche mène à la boîte aux lettres de l'Accueil (48-accueil.js)
    const willOpen = dropdown.hidden;
    if (!willOpen) { closeMenu(); return; }
    dropdown.hidden = false;
    bellBtn.setAttribute('aria-expanded', 'true');
    document.dispatchEvent(new CustomEvent('lp-header-menu-open', { detail: 'inbox' }));
    refreshClamps();
    requestAnimationFrame(refreshClamps);
    // Marqué vu à l'ouverture (pas avant) : le badge doit rester visible tant que le compositeur n'a
    // pas effectivement regardé la boîte, même s'il a rechargé la page entretemps. Les deux RPC de
    // "vu" restent séparées (une par source) même si le badge, lui, est désormais commun.
    // Annonces et messages de contact marqués lus à l'ouverture (les nouveautés d'un Projet, elles, restent jusqu'à ce
    // qu'on y aille).
    if (window.LayerPitchShell) { await loadPostgresReadScripts(); await window.LayerPitchShell.markInboxSeen(); }
  });
  document.addEventListener('lp-header-menu-open', (e) => { if (e.detail !== 'inbox' && !dropdown.hidden) closeMenu(); });
  document.addEventListener('click', (e) => {
    if (!dropdown.hidden && !dropdown.contains(e.target) && e.target !== bellBtn) closeMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !dropdown.hidden) closeMenu(); });
}
async function initPgAuthUi() {
  const sendBtn = document.getElementById('btnPgSendMagicLink');
  const signOutBtn = document.getElementById('btnPgSignOut');
  if (!sendBtn) return;
  sendBtn.addEventListener('click', async () => {
    const email = document.getElementById('pgAuthEmail').value.trim();
    if (!email) { window.LayerPitchNotify.info('Renseigne ton email.'); return; }
    sendBtn.disabled = true;
    try {
      await loadPostgresReadScripts();
      const { ok, error } = await window.LayerPitchAuth.signInWithMagicLink(email, window.location.href);
      if (ok) window.LayerPitchNotify.success('Lien envoyé — vérifie ta boîte mail.'); else window.LayerPitchNotify.error('Erreur : ' + error);
    } catch (e) { window.LayerPitchNotify.error('Erreur : ' + e.message); }
    sendBtn.disabled = false;
  });
  const verifyCodeBtn = document.getElementById('btnPgVerifyCode');
  if (verifyCodeBtn) {
    verifyCodeBtn.addEventListener('click', async () => {
      const email = document.getElementById('pgAuthEmail').value.trim();
      const code = document.getElementById('pgAuthCode').value.trim();
      if (!email || !code) { window.LayerPitchNotify.info('Renseigne ton email et le code reçu.'); return; }
      verifyCodeBtn.disabled = true;
      try {
        await loadPostgresReadScripts();
        const { ok, error } = await window.LayerPitchAuth.verifyEmailOtp(email, code);
        if (!ok) window.LayerPitchNotify.error('Erreur : ' + error);
      } catch (e) { window.LayerPitchNotify.error('Erreur : ' + e.message); }
      verifyCodeBtn.disabled = false;
    });
  }
  if (signOutBtn) {
    signOutBtn.addEventListener('click', async () => {
      await loadPostgresReadScripts();
      await window.LayerPitchAuth.signOut();
      window.location.replace('bienvenue.html');
    });
  }
  // Presets de période + période personnalisée du tableau de bord Analytics (refonte du 23
  // septembre). Un preset plus long que la rétention du palier est grisé (cadenas) et ne fait rien.
  document.querySelectorAll('#analyticsPresets .analytics-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.classList.contains('locked')) return;
      analyticsPreset = btn.dataset.preset;
      analyticsCustomRange = null;
      renderAnalyticsPresets();
      loadAnalyticsDashboard();
    });
  });
  const analyticsFilterBtn = document.getElementById('btnAnalyticsFilterApply');
  if (analyticsFilterBtn) {
    analyticsFilterBtn.addEventListener('click', () => {
      const fromEl = document.getElementById('analyticsFromInput');
      const toEl = document.getElementById('analyticsToInput');
      if (!(fromEl && fromEl.value) && !(toEl && toEl.value)) return;
      analyticsCustomRange = {
        from: fromEl && fromEl.value ? new Date(fromEl.value + 'T00:00:00').toISOString() : new Date(Date.now() - analyticsRetentionDays() * 864e5).toISOString(),
        to: toEl && toEl.value ? new Date(toEl.value + 'T23:59:59').toISOString() : new Date().toISOString(),
      };
      renderAnalyticsPresets();
      loadAnalyticsDashboard();
    });
  }
  const analyticsRawDetails = document.getElementById('analyticsRawDetails');
  if (analyticsRawDetails) {
    analyticsRawDetails.addEventListener('toggle', () => {
      if (analyticsRawDetails.open && analyticsRawLoadedForTier !== currentEffectivePlan) loadAnalyticsRawSessions();
    });
  }
  // Si la page vient d'un lien magique (fragment #access_token=...), le SDK Supabase détecte et
  // établit la session automatiquement dès sa création (detectSessionInUrl, comportement par défaut) —
  // il suffit de charger les scripts et de s'abonner pour le refléter dans l'UI.
  await loadPostgresReadScripts();
  if (window.LayerPitchAuth) {
    window.LayerPitchAuth.onAuthStateChange((_event, session) => {
      renderPgAuthStatus(session); refreshMyComposerHandle(session); renderSubscriptionPanel(session);
      renderAdminOnlyPanels(session); renderAccountMenu(session); renderInboxBell(session);
    });
  }
}
