/* ---------------- Accueil du Backstage (13/11, feu vert « home_dashboard », admin seulement jusqu'à ouverture) ----------------
 * Cadrage validé par Jules-Antoine : layerpitch-docs/2026-11-13-accueil-dashboard-cadrage.md. Page d'arrivée du Backstage (rafraîchissement
 * compris) : salutation, rappels discrets (visite guidée, profil), « Que veux-tu faire aujourd'hui ? », boîte aux lettres (les mêmes
 * messages que la cloche, qui reste un raccourci), puis des cartes : Continuer, Tes essentiels, Ton activité, Nouveautés, Réglages rapides.
 * Les préférences vivent sur le compte (profiles.home_prefs, fonction set_my_home_prefs ; migration 20261113020000) avec repli sur ce
 * navigateur tant que la migration n'est pas appliquée. Jamais en mode tutoriel (?tuto, compte fictif). */
const HOME_PREFS_LOCAL = 'lp_home_prefs_v1'; // repli (navigateur) : mêmes clés que profiles.home_prefs
const HOME_ON_HINT = 'lp_home_on'; // « l'Accueil est ouvert pour moi » : choisit le bon onglet dès le chargement, avant que les feux verts soient connus
const HOME_NEWS = [ // Nouveautés : { date: 'AAAA-MM-JJ', fr: { title, text }, en: { title, text }, tab? } — CHAQUE entrée est validée par Jules-Antoine avant d'être ajoutée
  { date: "2026-12-12", fr: { title: "Taille des images dans un AdReel", text: "Règle la largeur d'une image ou d'une grille du bloc Photo, de 20 à 100 %, avec le curseur « Taille »." }, en: { title: "Image size in an AdReel", text: "Set the width of an image or grid in the Photo block, from 20 to 100%, with the “Size” slider." } },
  { date: "2026-12-08", fr: { title: "Nouvelle barre latérale", text: "Tes outils sont rangés par sections (Ressources, Créations, Commun, Audience et revenus) ; un bouton permet de revenir à l'ancienne barre." }, en: { title: "New sidebar", text: "Your tools are grouped into sections (Resources, Creations, Common, Audience and revenue), with a button to go back to the old sidebar." } },
  { date: "2026-12-08", fr: { title: "Nouvelles couleurs jour et nuit", text: "Le Backstage prend les couleurs de LayerPitch : bleu le jour, graphite et vert la nuit." }, en: { title: "New day and night colours", text: "Backstage now wears the LayerPitch colours: blue by day, graphite and green by night." } },
  { date: "2026-12-08", fr: { title: "Épingle tes outils favoris", text: "Garde jusqu'à 5 entrées de la nouvelle barre juste sous l'Accueil." }, en: { title: "Pin your favourite tools", text: "Keep up to 5 entries from the new sidebar right under Home." } },
  { date: "2026-12-08", fr: { title: "Ouvrir dans un nouvel onglet", text: "Ouvre une section de la barre dans un nouvel onglet : clic droit, Cmd/Ctrl + clic ou clic molette." }, en: { title: "Open in a new tab", text: "Open any sidebar section in a new tab: right-click, Cmd/Ctrl + click or middle click." } },
  { date: "2026-12-08", fr: { title: "Menus avec recherche et dossiers", text: "Retrouve vite un AdReel, un morceau ou un Sfx : recherche, dossiers et tri dans les menus." }, en: { title: "Menus with search and folders", text: "Find an AdReel, a track or an Sfx fast: search, folders and sorting inside the menus." } },
  { date: "2026-12-08", fr: { title: "Bulles d'aide à la demande", text: "Le bouton « ? » de la barre latérale allume ou éteint les bulles d'aide sur toutes les pages." }, en: { title: "Help bubbles on demand", text: "The “?” button in the sidebar turns help bubbles on or off on every page." } },
  { date: "2026-12-08", fr: { title: "Suivi des envois", text: "Crée un lien d'AdReel propre à chaque destinataire, suis ses écoutes et repère qui relancer." }, en: { title: "Send tracking", text: "Create an AdReel link for each recipient, follow their listens and see who to follow up with." } },
  { date: "2026-12-08", fr: { title: "Carte interactive dans un AdReel", text: "Publie la carte de niveau d'un Projet et ajoute-la à un AdReel pour que ton public l'explore." }, en: { title: "Interactive map in an AdReel", text: "Publish a Project's level map and add it to an AdReel so your audience can explore it." } },
  { date: "2026-11-23", fr: { title: "Aperçu du lien", text: "Choisis le titre, la description et l'image qui s'affichent quand quelqu'un colle le lien d'un de tes AdReels (messageries, mail, réseaux)." }, en: { title: "Link preview", text: "Choose the title, description and image shown when someone pastes the link to one of your AdReels (messaging apps, email, social media)." } },
  { date: "2026-11-19", fr: { title: "Versioning vidéo", text: "Rejoue un même montage avec d'autres morceaux ou Sfx, écoute chaque version sur la vidéo et fais-la relire par ton client." }, en: { title: "Video versioning", text: "Replay the same edit with other tracks or Sfx, listen to each version on the video and have your client review it." } },
  { date: "2026-11-19", fr: { title: "Mode simple ou avancé", text: "Garde un Backstage épuré : les options avancées sont masquées (« N options avancées masquées ») et un interrupteur dans l'Accueil les réaffiche." }, en: { title: "Simple or advanced mode", text: "Keep the Backstage clean: advanced options are hidden (\"N advanced options hidden\") and a switch on the Home page brings them back." } },
  { date: "2026-11-19", fr: { title: "Visites de section", text: "À la première ouverture d'une section (Contenu, Apparence, Bibliothèque, Sfx, Packs, Analytics), une bulle te propose une courte visite guidée." }, en: { title: "Section tours", text: "The first time you open a section (Content, Appearance, Library, Sfx, Packs, Analytics), a bubble offers a short guided tour." } },
  { date: "2026-11-18", fr: { title: "Un projet de démonstration", text: "Le projet « Dernier Étage » est ajouté à tes Projets pour explorer le mode Projet avec un exemple complet (tu peux le supprimer en un clic)." }, en: { title: "A demo project", text: "The \"Dernier Étage\" project is added to your Projects so you can explore Project mode with a full example (you can delete it in one click)." } },
  { date: "2026-11-18", fr: { title: "Des leçons à ta mesure", text: "Réponds à quelques questions sur ton profil et retrouve en tête du menu Tutoriel les leçons qui te correspondent (« Tes essentiels »)." }, en: { title: "Lessons that fit you", text: "Answer a few questions about your profile and find the lessons that suit you at the top of the Tutorial menu (\"Your essentials\")." } },
  { date: "2026-11-14", fr: { title: "Polices en aperçu", text: "Dans les menus de choix de police, chaque police s'affiche dans son propre style (polices Google et polices importées comprises), y compris dans la page Projet." }, en: { title: "Fonts previewed in their own style", text: "In the font pickers, each font is shown in its own style (Google and uploaded fonts included), also on the Project page." } },
  { date: "2026-11-14", fr: { title: "Noms de variantes simplifiés", text: "Retire d'un clic le début commun des noms des variantes d'un pool pour ne garder que ce qui les distingue." }, en: { title: "Shorter variant names", text: "Remove the shared beginning of a pool's variant names in one click, keeping only what tells them apart." } },
  { date: "2026-11-14", fr: { title: "Tâches du projet", text: "Partage une liste de tâches avec ton équipe : assigne, fixe une échéance et lie chaque tâche à un élément du projet." }, en: { title: "Project tasks", text: "Share a task list with your team: assign people, set due dates and link each task to an item in the project." } },
  { date: "2026-11-14", fr: { title: "Sections du projet", text: "Range les éléments de ton projet dans des sections libres, et place un même élément dans plusieurs sections." }, en: { title: "Project sections", text: "Organize your project's items into free-form sections, and place the same item in several sections." } },
  { date: "2026-11-14", fr: { title: "Nouvel Accueil", text: "Retrouve en un coup d'œil ce que tu faisais, ton activité, les nouveautés et des raccourcis dès l'ouverture du Backstage." }, en: { title: "New Home page", text: "See at a glance what you were working on, your activity, what's new and shortcuts as soon as you open the Backstage." } },
  { date: "2026-10-11", fr: { title: "Spatialisation des Sfx", text: "Place chaque Sfx dans l'espace (salle, distance, trajectoire) et laisse ton public le déplacer en 3D." }, en: { title: "Sfx spatialization", text: "Place each Sfx in space (room, distance, trajectory) and let your audience move it in 3D." } },
  { date: "2026-11-13", fr: { title: "Protection des morceaux par défaut", text: "Tes nouveaux morceaux sont protégés dès la publication." }, en: { title: "Tracks protected by default", text: "Your new tracks are protected from the moment they are published." } },
  { date: "2026-11-12", fr: { title: "Projets", text: "Réunis ton équipe autour d'un projet avec Moodboard, discussion et invités, pour piloter une production au même endroit." }, en: { title: "Projects", text: "Bring your team together around a project with a Moodboard, chat and guests, to run a production in one place." } },
  { date: "2026-11-06", fr: { title: "Liens privés", text: "Partage un AdReel ou un pack avec un lien privé, que seules les personnes qui l'ont reçu peuvent ouvrir." }, en: { title: "Private links", text: "Share an AdReel or a pack through a private link that only the people who received it can open." } },
  { date: "2026-11-06", fr: { title: "Annuaire des compositeurs", text: "Fais-toi découvrir par les studios et écoute le travail d'autres compositeurs depuis l'annuaire." }, en: { title: "Composer directory", text: "Get discovered by studios and listen to other composers' work from the directory." } },
  { date: "2026-11-06", fr: { title: "Import de vidéos", text: "Importe tes vidéos dans le Backstage pour les utiliser dans tes montages et tes AdReels." }, en: { title: "Video upload", text: "Upload your videos to the Backstage to use them in your edits and your AdReels." } },
  { date: "2026-11-06", fr: { title: "Bloc Réseaux sociaux", text: "Ajoute à ton AdReel un bloc avec tes liens (Bandcamp, Spotify, Twitch…), affichés avec leurs icônes." }, en: { title: "Social links block", text: "Add a block with your links (Bandcamp, Spotify, Twitch…) to your AdReel, shown with their icons." } },
  { date: "2026-11-06", fr: { title: "Effets audio", text: "Règle des effets sur tes morceaux pour que la musique s'adapte à ce qui se passe dans le jeu." }, en: { title: "Audio effects", text: "Set effects on your tracks so the music adapts to what happens in the game." } },
  { date: "2026-11-06", fr: { title: "Effets par voix", text: "Donne à chaque couche son volume, ses coupures graves et aiguës, sa réverbération, son écho et son bitcrusher." }, en: { title: "Per-voice effects", text: "Give each layer its own volume, low and high cuts, reverb, echo and bitcrusher." } },
  { date: "2026-11-06", fr: { title: "Exemples préchargés", text: "Des morceaux, des Sfx et un AdReel de démonstration t'attendent dans ton Backstage pour essayer tout de suite." }, en: { title: "Preloaded examples", text: "Demo tracks, Sfx and an AdReel are waiting in your Backstage so you can try things right away." } },
  { date: "2026-11-06", fr: { title: "Adresse personnalisée", text: "Choisis ton pseudo et l'adresse de chacun de tes AdReels pour des liens courts et à ton nom." }, en: { title: "Custom address", text: "Pick your handle and the address of each AdReel for short links with your name on them." } },
  { date: "2026-11-06", fr: { title: "Hybride à sections", text: "Enchaîne des sections de modes différents dans un même morceau, avec des points et des fichiers de transition." }, en: { title: "Sectioned hybrid", text: "Chain sections of different modes in a single track, with transition points and files." } },
  { date: "2026-11-06", fr: { title: "Carte de niveau", text: "Dessine la carte d'un niveau avec ses zones et ses sous-cartes, et balade-toi dessus en musique." }, en: { title: "Level map", text: "Draw a level's map with its zones and sub-maps, and walk around it with the music." } },
  { date: "2026-11-06", fr: { title: "Créer un pack depuis un dossier", text: "Transforme un dossier de ta bibliothèque en pack d'un clic, avec ses morceaux et leurs Sfx." }, en: { title: "Create a pack from a folder", text: "Turn a library folder into a pack in one click, with its tracks and their Sfx." } },
  { date: "2026-11-06", fr: { title: "Pitch", text: "Change la hauteur d'un élément, ou la vitesse de tout le morceau en restant bien synchronisé." }, en: { title: "Pitch", text: "Change the pitch of an element, or the speed of the whole track while staying in sync." } },
  { date: "2026-11-06", fr: { title: "Apparence du projet", text: "Personnalise les couleurs et l'allure de ton espace Projet pour le mettre à l'image de ta production." }, en: { title: "Project appearance", text: "Customize the colors and look of your Project space to match your production." } },
  { date: "2026-11-06", fr: { title: "Référencement", text: "Tes AdReels publics sont mieux référencés par les moteurs de recherche et les assistants IA." }, en: { title: "Search visibility", text: "Your public AdReels are better indexed by search engines and AI assistants." } },
  { date: "2026-11-06", fr: { title: "Triggers", text: "Offre à ton public des boutons qui changent l'effet en direct, ou laisse les embranchements les déclencher." }, en: { title: "Triggers", text: "Give your audience buttons that change the effect live, or let branches fire them." } },
  { date: "2026-11-06", fr: { title: "Sélection multiple dans les dossiers", text: "Sélectionne plusieurs éléments avec Cmd ou Maj, puis fais un clic droit pour les ranger dans un nouveau dossier." }, en: { title: "Multi-select in folders", text: "Select several items with Cmd or Shift, then right-click to put them in a new folder." } },
  { date: "2026-10-27", fr: { title: "Recherche rapide", text: "Retrouve n'importe quel morceau ou Sfx instantanément avec Cmd+P." }, en: { title: "Quick search", text: "Find any track or Sfx instantly with Cmd+P." } },
  { date: "2026-10-23", fr: { title: "Leçons guidées", text: "Apprends LayerPitch pas à pas avec des leçons interactives, directement dans le Backstage." }, en: { title: "Guided lessons", text: "Learn LayerPitch step by step with interactive lessons, right inside the Backstage." } },
  { date: "2026-10-22", fr: { title: "Alt + glisser, touche Suppr", text: "Duplique un élément en le glissant avec Alt, et supprime-le avec la touche Suppr." }, en: { title: "Alt + drag, Delete key", text: "Duplicate an item by dragging it with Alt, and delete it with the Delete key." } },
];
// « J'ai besoin de comprendre… » : chaque besoin = un petit parcours de leçons existantes (celles non ouvertes à la personne sont retirées).
const HOME_NEEDS = [
  { key: 'homeNeedMusic', lessons: ['upload', 'static', 'embranchement', 'additive', 'sfx'] },
  { key: 'homeNeedStudio', lessons: ['adreel-intro', 'adreel', 'appearance', 'share', 'tracking'] },
  { key: 'homeNeedTeam', lessons: ['pj-create', 'pj-chat', 'pj-moodboard', 'pj-music', 'pj-map-walk'] },
  { key: 'homeNeedSell', lessons: ['album', 'pack'] },
];
let homePrefs = null; // null = pas encore lu
let homeDbOk = true; // faux si la colonne / la fonction n'existent pas encore (migration non appliquée) : on garde tout dans ce navigateur
let homePrefsPromise = null;
let homeInboxItems = null;
let homeInboxWired = false;
let homeMailAll = false;
let homeLearnOpen = false;
let homeSellOpen = false;
// Cartes repliées (par personne, dans ce navigateur) : on garde juste le titre.
const HOME_COLLAPSE_KEY = 'lp_home_collapsed_v1';
function homeCollapsedSet() { try { return new Set(JSON.parse(localStorage.getItem(HOME_COLLAPSE_KEY) || '[]')); } catch (e) { return new Set(); } }
function homeIsCollapsed(id) { return homeCollapsedSet().has(id); }
function homeToggleCollapse(id) {
  const set = homeCollapsedSet();
  if (set.has(id)) set.delete(id); else set.add(id);
  try { localStorage.setItem(HOME_COLLAPSE_KEY, JSON.stringify([...set])); } catch (e) { /* stockage indisponible */ }
  renderHome();
}
function homeFoldBtn(id) {
  const c = homeIsCollapsed(id);
  const label = tr(c ? 'homeUnfold' : 'homeFold');
  return `<button class="home-fold" type="button" data-home-fold="${escapeAttr(id)}" aria-expanded="${!c}" title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}">${c ? '<span class="lp-i lp-i-chevron-right" aria-hidden="true"></span>' : '<span class="lp-i lp-i-chevron-down" aria-hidden="true"></span>'}</button>`;
}
let homeActivity = { state: 'idle', overview: null, at: 0 };
let homeArrivalDone = false;
let homeAppearanceHost = null;
// « Personnaliser le menu » : la personne masque les entrées de la barre latérale dont elle ne se sert pas (prefs.menu_hidden).
// Jamais masquables : Accueil, Contenu, Apparence. Une entrée déjà cachée par un feu vert n'est pas proposée.
const HOME_MENU_KEEP = ['home', 'content', 'appearance', 'navItemAdreels']; // AdReels (nouvelle barre) mène au cadre de l'AdReel : jamais masquable
function homeMenuEntries() {
  return [...document.querySelectorAll('.backstage-sidebar a.nav-item, .backstage-sidebar button.nav-item')].map(el => {
    const key = el.dataset.tab || el.id;
    const label = (el.querySelector('[data-i18n]') || el).textContent.trim();
    return { el, key, label, flagHidden: el.hidden && !el.classList.contains('nav-user-hidden') };
  }).filter(e => e.key && !HOME_MENU_KEEP.includes(e.key) && e.label && !e.el.classList.contains('nav-feedback-btn') && !e.el.classList.contains('nav-tuto-link') && !e.flagHidden && !e.el.closest('.nav-parked'));
}
function applyHomeMenu() {
  const hidden = homeOpen() ? ((homePrefs && homePrefs.menu_hidden) || []) : [];
  document.querySelectorAll('.backstage-sidebar .nav-item').forEach(el => el.classList.toggle('nav-user-hidden', hidden.includes(el.dataset.tab || el.id)));
}

function homeOpen() { return !isTutoMode() && flagOpen('home_dashboard'); }
function homeHintOn() { try { return localStorage.getItem(HOME_ON_HINT) === '1'; } catch (e) { return false; } }
function homeLocalPrefs() { try { return JSON.parse(localStorage.getItem(HOME_PREFS_LOCAL) || '{}') || {}; } catch (e) { return {}; } }

async function loadHomePrefs() {
  if (homePrefs) return homePrefs;
  if (homePrefsPromise) return homePrefsPromise;
  homePrefsPromise = (async () => {
    let fromDb = null;
    try {
      const { data, error } = await window.LayerPitchSupabaseClient.getClient().from('profiles').select('home_prefs').maybeSingle();
      if (error) { homeDbOk = false; console.warn('home_prefs illisible (migration pas encore appliquée ?) :', error.message || error); }
      else fromDb = (data && data.home_prefs) || {};
    } catch (e) { homeDbOk = false; }
    // Le compte fait foi ; ce navigateur complète (ce qui n'a pas pu être écrit) sans jamais défaire le compte.
    homePrefs = Object.assign({}, homeLocalPrefs(), fromDb || {});
    homePrefsPromise = null;
    return homePrefs;
  })();
  return homePrefsPromise;
}
// Fusionne des réglages : dans ce navigateur toujours, sur le compte quand c'est possible.
function homeSavePrefs(patch) {
  homePrefs = Object.assign({}, homePrefs || homeLocalPrefs(), patch);
  try { localStorage.setItem(HOME_PREFS_LOCAL, JSON.stringify(homePrefs)); } catch (e) { /* stockage indisponible */ }
  if (!homeDbOk || isTutoMode()) return Promise.resolve();
  return Promise.resolve(window.LayerPitchSupabaseClient.getClient().rpc('set_my_home_prefs', { p: patch }))
    .then(({ data, error }) => { if (error) { homeDbOk = false; console.warn('home_prefs non enregistrées :', error.message || error); } else if (data) homePrefs = Object.assign({}, homePrefs, data); })
    .catch(() => { homeDbOk = false; });
}
// Appelé par la visite guidée quand elle se termine (tourMarkDone, 43-visite-guidee.js).
function homeTourDone() { if (homeOpen()) homeSavePrefs({ tour_done: true }).then(() => renderHome()); }
function homeTourReminderShown() {
  return homeOpen() && flagOpen('in_app_tour') && !tourAlreadyDone() && !(homePrefs && (homePrefs.tour_done || homePrefs.tour_dismissed));
}
function homeProfileReminderShown() {
  return homeOpen() && profileQuizOpen() && myOnboardingProfile !== undefined && !onboardingAnswered(myOnboardingProfile);
}
// Aide contextuelle : un seul interrupteur qui coupe les petits textes sous les champs et les bulles au survol (les avertissements restent).
// Le « ? » de la barre (layerpitch-shell.js) et l'interrupteur de l'Accueil sont le même réglage : l'un prévient l'autre.
function notifyHelpButton() { window.dispatchEvent(new CustomEvent('lp-help-change', { detail: { off: !!(homePrefs && homePrefs.help_off) } })); document.querySelectorAll('.lp-help-btn').forEach(b => { const on = !(homePrefs && homePrefs.help_off); b.setAttribute('aria-pressed', String(on)); }); }
window.addEventListener('lp-help-change', e => {
  if (!homePrefs || !e.detail || e.detail.off === !!homePrefs.help_off) return;
  homePrefs.help_off = !!e.detail.off; applyHomeHelp();
  const cb = document.getElementById('homeHelpToggle'); if (cb) cb.checked = !homePrefs.help_off;
});
function applyHomeHelp() { document.body.classList.toggle('lp-help-off', homeOpen() && !!(homePrefs && homePrefs.help_off)); }

// ---- « Continuer » : les 3 derniers éléments touchés (morceau, AdReel) ----
// Relevé quand on quitte l'onglet concerné (Bibliothèque, Contenu) : on retient ce qui y était ouvert.
function homeNoteRecent(kind, id, title) {
  if (!homeOpen() || !homePrefs || !id) return;
  const list = (homePrefs.recent || []).filter(r => !(r.kind === kind && r.id === id));
  list.unshift({ kind, id, title: String(title || '').slice(0, 80), at: new Date().toISOString() });
  const next = list.slice(0, 3);
  if (JSON.stringify(next.map(r => [r.kind, r.id])) === JSON.stringify((homePrefs.recent || []).map(r => [r.kind, r.id]))) return;
  homeSavePrefs({ recent: next });
}
function homeNoteLeavingTab(tab) {
  try {
    if (tab === 'library' && typeof manageLibrarySelectedId !== 'undefined' && manageLibrarySelectedId) {
      const t = library.find(x => x.id === manageLibrarySelectedId);
      if (t) homeNoteRecent('track', t.id, t.title || t.name || t.id);
    }
    if (tab === 'content' && typeof currentAdReelId !== 'undefined') {
      const a = adReels.find(x => x.id === currentAdReelId);
      if (a) homeNoteRecent('adreel', a.id, a.label || a.id);
    }
  } catch (e) { /* jamais bloquant */ }
}
function homeOpenRecent(kind, id) {
  if (kind === 'track') { manageLibrarySelectedId = id; openTab('library'); if (typeof renderLibrary === 'function') renderLibrary(); }
  else if (kind === 'adreel') { if (typeof switchAdReel === 'function') switchAdReel(id); openTab('content'); }
}

// ---- Activité (30 jours) ----
async function loadHomeActivity() {
  if (!homeOpen() || !window.LayerPitchAnalytics) return;
  if (homeActivity.state === 'loading' || (homeActivity.state === 'done' && Date.now() - homeActivity.at < 300000)) return;
  homeActivity.state = 'loading';
  try {
    await loadPostgresReadScripts();
    const { overview, error } = await window.LayerPitchAnalytics.getMyAnalyticsOverview({ from: new Date(Date.now() - 30 * 864e5).toISOString(), to: null, bucket: 'day' });
    homeActivity = error || !overview ? { state: 'error', overview: null, at: Date.now() } : { state: 'done', overview, at: Date.now() };
  } catch (e) { homeActivity = { state: 'error', overview: null, at: Date.now() }; }
  renderHome();
}

// ---- Dessin ----
function homeLessonOk(l) { return !!l && lessonsAccessOpen() && lessonOpenToMe(l) && !l.soon && !(l.needs && !flagOpen(l.needs)); }
function homeNeedLessons(need) { return need.lessons.map(id => LESSONS.find(l => l.id === id)).filter(homeLessonOk); }
function homeCard(cls, title, body, extra) {
  return `<section class="home-card ${cls}${homeIsCollapsed(cls) ? ' is-collapsed' : ''}"><div class="home-card-head"><h3>${escapeHtml(title)}</h3>${extra || ''}${homeFoldBtn(cls)}</div><div class="home-card-body">${body}</div></section>`;
}
function homeRemindersHtml() {
  const rows = [];
  if (homeTourReminderShown()) rows.push(`<div class="home-reminder" data-home-reminder="tour"><span class="home-reminder-ico" aria-hidden="true">◎</span><span class="home-reminder-text">${escapeHtml(tr('homeTourReminder'))}</span><button class="btn btn-small btn-primary" type="button" data-home-act="tour-start">${escapeHtml(tr('homeTourStart'))}</button><button class="home-x" type="button" data-home-act="tour-dismiss" title="${escapeAttr(tr('homeTourDismiss'))}" aria-label="${escapeAttr(tr('homeTourDismiss'))}"><span class="lp-i lp-i-x" aria-hidden="true"></span></button></div>`);
  // Arrivé par l'invitation à un Projet (12/12, projet.html) : rappel pour y revenir après l'accueil des compositeurs.
  let invited = null; try { invited = JSON.parse(localStorage.getItem('lp_invited_project') || 'null'); } catch (e) { invited = null; }
  if (invited && invited.id) rows.push(`<div class="home-reminder" data-home-reminder="invited"><span class="home-reminder-ico" aria-hidden="true">◈</span><span class="home-reminder-text">${escapeHtml(tr('homeInvitedProject').replace('{title}', () => invited.title || ''))}</span><a class="btn btn-small btn-primary" href="./projet.html?id=${encodeURIComponent(invited.id)}">${escapeHtml(tr('homeInvitedOpen'))}</a><button class="home-x" type="button" data-home-act="invited-dismiss" title="${escapeAttr(tr('homeTourDismiss'))}" aria-label="${escapeAttr(tr('homeTourDismiss'))}"><span class="lp-i lp-i-x" aria-hidden="true"></span></button></div>`);
  if (homeProfileReminderShown()) rows.push(`<div class="home-reminder" data-home-reminder="profile"><span class="home-reminder-ico" aria-hidden="true">☺</span><span class="home-reminder-text">${escapeHtml(tr('homeProfileReminder'))}</span><button class="btn btn-small btn-primary" type="button" data-home-act="profile-start">${escapeHtml(tr('homeProfileStart'))}</button></div>`);
  return rows.length ? `<div class="home-reminders">${rows.join('')}</div>` : '';
}
function homeQuestionHtml() {
  const learnOk = HOME_NEEDS.some(n => homeNeedLessons(n).length);
  const btn = (act, key) => `<button class="btn" type="button" data-home-do="${act}">${escapeHtml(tr(key))}</button>`;
  const learn = learnOk ? `<span class="home-learn-wrap"><button class="btn" type="button" data-home-do="learn" aria-haspopup="true" aria-expanded="${homeLearnOpen}">${escapeHtml(tr('homeDoLearn'))}</button>${homeLearnOpen ? homeLearnHtml() : ''}</span>` : '';
  const albumsOk = !!document.getElementById('navItemAlbums') && !document.getElementById('navItemAlbums').hidden;
  const sellPop = `<div class="home-learn-pop home-sell-pop" role="dialog" aria-label="${escapeAttr(tr('homeSellTitle'))}"><div class="home-learn-head"><strong>${escapeHtml(tr('homeSellTitle'))}</strong><button class="home-x" type="button" data-home-do="learn-close" aria-label="${escapeAttr(tr('homeLearnClose'))}"><span class="lp-i lp-i-x" aria-hidden="true"></span></button></div><button type="button" class="home-sell-opt" data-home-do="sell-packs"><b>${escapeHtml(tr('homeSellPacks'))}</b><small>${escapeHtml(tr('homeSellPacksHint'))}</small></button>${albumsOk ? `<button type="button" class="home-sell-opt" data-home-do="sell-albums"><b>${escapeHtml(tr('homeSellAlbums'))}</b><small>${escapeHtml(tr('homeSellAlbumsHint'))}</small></button>` : ''}</div>`;
  const sell = `<span class="home-learn-wrap"><button class="btn" type="button" data-home-do="sell" aria-haspopup="true" aria-expanded="${homeSellOpen}">${escapeHtml(tr('homeDoSell'))}</button>${homeSellOpen ? sellPop : ''}</span>`;
  return `<section class="home-question${homeIsCollapsed('home-question') ? ' is-collapsed' : ''}"><div class="home-card-head"><h2>${escapeHtml(tr('homeQuestion'))}</h2>${homeFoldBtn('home-question')}</div><div class="home-card-body"><div class="home-choices">${btn('import', 'homeDoImport')}${btn('sfx', 'homeDoSfx')}${btn('video', 'homeDoVideo')}${btn('share', 'homeDoShare')}${btn('team', 'homeDoTeam')}${sell}${btn('tour', 'homeDoTour')}${learn}</div></div></section>`;
}
function homeLearnHtml() {
  const done = lessonsDone();
  const rows = HOME_NEEDS.map(n => {
    const ls = homeNeedLessons(n);
    if (!ls.length) return '';
    const todo = ls.find(l => !done[l.id]);
    const count = ls.length === 1 ? tr('homeNeedLessons1') : tr('homeNeedLessons', { n: ls.length });
    return `<div class="home-need"><div class="home-need-head"><div class="home-need-text"><b>${escapeHtml(tr(n.key))}</b><small>${escapeHtml(count)}</small></div>${todo ? `<button class="btn btn-small btn-primary" type="button" data-home-lesson="${escapeAttr(todo.id)}">${escapeHtml(tr('homeNeedStart'))}</button>` : `<span class="home-need-done">✓ ${escapeHtml(tr('homeNeedDone'))}</span>`}</div>
      <div class="home-need-lessons">${ls.map(l => `<button type="button" class="home-need-lesson${done[l.id] ? ' is-done' : ''}" data-home-lesson="${escapeAttr(l.id)}">${done[l.id] ? '<span class="lp-i lp-i-check" aria-hidden="true"></span> ' : ''}${escapeHtml(tr(l.titleKey))}</button>`).join('')}</div></div>`;
  }).join('');
  return `<div class="home-learn-pop" role="dialog" aria-label="${escapeAttr(tr('homeLearnTitle'))}"><div class="home-learn-head"><strong>${escapeHtml(tr('homeLearnTitle'))}</strong><button class="home-x" type="button" data-home-do="learn-close" aria-label="${escapeAttr(tr('homeLearnClose'))}"><span class="lp-i lp-i-x" aria-hidden="true"></span></button></div>${rows}</div>`;
}
function homeMailHtml() {
  const items = homeInboxItems || [];
  const unread = items.filter(it => it.unread).length;
  const shown = homeMailAll ? items : items.slice(0, 3);
  const head = unread ? `<span class="home-count">${escapeHtml(tr('homeMailUnread', { n: unread }))}</span>` : '';
  const rows = shown.map((it, i) => `<${it.href ? `a href="${escapeAttr(it.href)}"` : 'div'} class="home-mail-item${it.unread ? ' unread' : ''}" data-home-mail="${i}">
      <span class="home-mail-dot" aria-hidden="true"></span>
      <span class="home-mail-body"><span class="home-mail-line"><span class="home-mail-title">${escapeHtml(it.title)}</span><span class="home-mail-time">${formatRelativeTime(it.createdAt)}</span></span><span class="home-mail-text">${escapeHtmlLinkify(it.text || '')}</span></span>
    </${it.href ? 'a' : 'div'}>`).join('');
  const more = items.length > 3 ? `<button class="home-link" type="button" data-home-do="mail-toggle">${escapeHtml(tr(homeMailAll ? 'homeMailLess' : 'homeMailMore'))}</button>` : '';
  return `<section class="home-card home-mail${homeIsCollapsed('home-mail') ? ' is-collapsed' : ''}" id="homeMail"><div class="home-card-head"><h3>${escapeHtml(tr('homeMailTitle'))}</h3>${unread && homeIsCollapsed('home-mail') ? '<span class="home-mail-pulse" aria-hidden="true"></span>' : ''}${head}${homeFoldBtn('home-mail')}</div><div class="home-card-body">${rows || `<div class="home-empty">${escapeHtml(tr('homeMailEmpty'))}</div>`}${more}</div></section>`;
}
function homeContinueHtml() {
  const list = (homePrefs && homePrefs.recent) || [];
  const kindKey = { track: 'homeContinueTrack', adreel: 'homeContinueAdreel', pack: 'homeContinuePack' };
  const body = list.length
    ? `<div class="home-recent">${list.map(r => `<button type="button" class="home-recent-item" data-home-recent="${escapeAttr(r.kind)}" data-id="${escapeAttr(r.id)}"><span class="home-recent-ico" aria-hidden="true">${{ track: '♪', adreel: '▦', pack: '◈' }[r.kind] || '♪'}</span><span class="home-recent-title">${escapeHtml(r.title || r.id)}</span><small>${escapeHtml(tr(kindKey[r.kind] || 'homeContinueTrack'))}</small></button>`).join('')}</div>`
    : `<div class="home-empty">${escapeHtml(tr('homeContinueEmpty'))}</div>`;
  return homeCard('home-continue', tr('homeContinueTitle'), body);
}
function homeEssentialsHtml() {
  if (!lessonsAccessOpen()) return '';
  const all = `<button class="btn btn-small" type="button" data-home-do="all-tutorials">${escapeHtml(tr('homeEssentialsAll'))}</button>`;
  if (!profileQuizOpen() || !onboardingAnswered(myOnboardingProfile)) {
    const invite = profileQuizOpen() && myOnboardingProfile !== undefined
      ? `<div class="home-empty">${escapeHtml(tr('homeEssentialsInvite'))}</div><button class="btn btn-small btn-primary" type="button" data-home-act="profile-start">${escapeHtml(tr('homeProfileStart'))}</button> `
      : '';
    return homeCard('home-essentials', tr('homeEssentialsTitle'), invite + all);
  }
  const lessons = myEssentialLessons();
  const done = lessonsDone();
  const n = lessons.filter(l => done[l.id]).length;
  const rows = lessons.map(l => `<button type="button" class="home-essential${done[l.id] ? ' is-done' : ''}" data-home-lesson="${escapeAttr(l.id)}" ${(l.soon || !lessonPlayable(l) || (l.needs && !flagOpen(l.needs))) ? 'disabled' : ''}><span class="home-tick">${done[l.id] ? '<span class="lp-i lp-i-check" aria-hidden="true"></span>' : ''}</span>${escapeHtml(tr(l.titleKey))}</button>`).join('');
  return homeCard('home-essentials', tr('homeEssentialsTitle'), `${rows}<div class="home-bar"><i style="width:${lessons.length ? Math.round(100 * n / lessons.length) : 0}%"></i></div><div class="home-progress">${escapeHtml(tr('homeEssentialsProgress', { done: n, total: lessons.length }))} · <button class="home-link" type="button" data-home-do="all-tutorials">${escapeHtml(tr('homeEssentialsAll'))}</button></div>`);
}
function homeActivityHtml() {
  const o = homeActivity.overview;
  let body;
  if (homeActivity.state === 'error') body = `<div class="home-empty">${escapeHtml(tr('homeActivityError'))}</div>`;
  else if (!o) body = `<div class="home-empty">${escapeHtml(tr('homeActivityLoading'))}</div>`;
  else if (o.tier === 'free' || o.locked) {
    body = `<div class="home-kpis"><div class="home-kpi"><b>${analyticsBlur('128')}</b><small>${escapeHtml(tr('homeActivityVisits'))}</small></div><div class="home-kpi"><b>${analyticsBlur('347')}</b><small>${escapeHtml(tr('homeActivityPlays'))}</small></div></div><div class="home-empty">${escapeHtml(tr('homeActivityFree'))}</div>`;
  } else if (!o.totals || !o.totals.visits) {
    body = `<div class="home-empty">${escapeHtml(tr('homeActivityEmpty'))}</div><button class="btn btn-small" type="button" data-home-do="copy-link">${escapeHtml(tr('homeActivityCopy'))}</button>`;
  } else {
    const plays = o.tier === 'pro' ? o.totals.plays : '—';
    const spark = typeof analyticsBuildChart === 'function' && o.series && o.series.visits ? `<div class="home-spark">${analyticsBuildChart(o.series.visits, o.buckets, o.bucket, { compact: true })}</div>` : '';
    body = `<div class="home-kpis"><div class="home-kpi"><b>${o.totals.visits}</b><small>${escapeHtml(tr('homeActivityVisits'))}</small></div><div class="home-kpi"><b>${plays}</b><small>${escapeHtml(tr('homeActivityPlays'))}</small></div></div>${spark}`;
  }
  const detail = `<button class="btn btn-small" type="button" data-home-do="analytics">${escapeHtml(tr('homeActivityDetail'))}</button>`;
  return homeCard('home-activity', tr('homeActivityTitle'), body + (o && !(o.tier === 'free' || o.locked) && o.totals && o.totals.visits ? detail : ''), `<span class="home-sub">${escapeHtml(tr('homeActivityDays'))}</span>`);
}
function homeNewsDate(iso, lang) {
  const d = new Date(iso + 'T12:00:00');
  return isNaN(d) ? String(iso) : d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short' });
}
function homeNewsHtml() {
  const lang = currentLang() === 'en' ? 'en' : 'fr';
  const items = HOME_NEWS.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const body = items.length
    ? items.map(n => { const t = n[lang] || n.fr; return `<div class="home-news-item"><small>${escapeHtml(homeNewsDate(n.date, lang))}</small><b>${escapeHtml(t.title)}</b><span>${escapeHtml(t.text)}</span></div>`; }).join('')
    : `<div class="home-empty">${escapeHtml(tr('homeNewsEmpty'))}</div>`;
  return homeCard('home-news', tr('homeNewsTitle'), body);
}
// Cartes de l'Accueil que la personne peut masquer (« Personnaliser la page d'accueil ») ; Réglages rapides reste toujours là.
const HOME_CARDS = [['question', 'homeQuestion'], ['mail', 'homeMailTitle'], ['continue', 'homeContinueTitle'], ['essentials', 'homeEssentialsTitle'], ['activity', 'homeActivityTitle'], ['news', 'homeNewsTitle']];
function homeCardOn(id) { return !((homePrefs && homePrefs.home_cards_hidden) || []).includes(id); }
function homeQuickHtml() {
  const dark = window.LayerPitchAppearance && window.LayerPitchAppearance.getTheme() === 'dark';
  const helpOn = !(homePrefs && homePrefs.help_off);
  const theme = window.LayerPitchAppearance ? `<div class="home-quick-row"><span>${escapeHtml(tr('homeQuickTheme'))}</span><span class="home-seg"><button type="button" data-home-theme="light" class="${dark ? '' : 'on'}"><span class="lp-i lp-i-sun" aria-hidden="true"></span> ${escapeHtml(tr('homeThemeLight'))}</button><button type="button" data-home-theme="dark" class="${dark ? 'on' : ''}"><span class="lp-i lp-i-moon" aria-hidden="true"></span> ${escapeHtml(tr('homeThemeDark'))}</button></span></div>` : '';
  // Interface simple / avancée (14/11, feu vert simple_advanced_ui) : même gabarit que Jour / Nuit.
  const uiAdv = !!(homePrefs && homePrefs.ui_advanced);
  const uiLevel = flagOpen('simple_advanced_ui') && !isTutoMode() ? `<div class="home-quick-row"><span><b>${escapeHtml(tr('uiLevelTitle'))}</b><small>${escapeHtml(tr('uiLevelHint'))}</small></span><span class="home-seg"><button type="button" data-home-ui="simple" class="${uiAdv ? '' : 'on'}">${escapeHtml(tr('uiLevelSimple'))}</button><button type="button" data-home-ui="advanced" class="${uiAdv ? 'on' : ''}">${escapeHtml(tr('uiLevelAdvanced'))}</button></span></div>` : '';
  const body = `<label class="home-quick-row"><span><b>${escapeHtml(tr('homeQuickHelp'))}</b><small>${escapeHtml(tr('homeQuickHelpHint'))}</small></span><input type="checkbox" id="homeHelpToggle" ${helpOn ? 'checked' : ''}></label>${uiLevel}${theme}
    <details class="home-menu home-cards-pick"><summary>${escapeHtml(tr('homeQuickCards'))}</summary><small class="home-more-hint">${escapeHtml(tr('homeQuickCardsHint'))}</small>${HOME_CARDS.map(c => `<label class="home-menu-row"><input type="checkbox" data-home-card="${c[0]}" ${homeCardOn(c[0]) ? 'checked' : ''}> ${escapeHtml(tr(c[1]))}</label>`).join('')}</details>
    <details class="home-menu home-menu-side"><summary>${escapeHtml(tr('homeQuickMenu'))}</summary><small class="home-more-hint">${escapeHtml(tr('homeQuickMenuHint'))}</small>${homeMenuEntries().map(e => `<label class="home-menu-row"><input type="checkbox" data-home-menu="${escapeAttr(e.key)}" ${((homePrefs && homePrefs.menu_hidden) || []).includes(e.key) ? '' : 'checked'}> ${escapeHtml(e.label)}</label>`).join('')}</details>
    <details class="home-more"><summary>${escapeHtml(tr('homeQuickMore'))}</summary><small class="home-more-hint">${escapeHtml(tr('homeQuickMoreHint'))}</small><div id="homeMoreHost"></div></details>`;
  return homeCard('home-quick', tr('homeQuickTitle'), body);
}
function renderHome() {
  const root = document.getElementById('homeRoot');
  if (!root || !homeOpen()) return;
  if (!homePrefs) homePrefs = Object.assign({}, homeLocalPrefs());
  const moreOpen = !!(root.querySelector('.home-more') && root.querySelector('.home-more').open);
  const openMenus = [...root.querySelectorAll('.home-menu')].map(d => d.open);
  root.innerHTML = `<header class="home-greeting"><h2>${escapeHtml(tr('homeGreeting'))}</h2></header>
    ${homeRemindersHtml()}${homeCardOn('question') ? homeQuestionHtml() : ''}${homeCardOn('mail') ? homeMailHtml() : ''}
    <div class="home-cards">${homeCardOn('continue') ? homeContinueHtml() : ''}${homeCardOn('essentials') ? homeEssentialsHtml() : ''}${homeCardOn('activity') ? homeActivityHtml() : ''}${homeCardOn('news') ? homeNewsHtml() : ''}${homeQuickHtml()}</div>`;
  // Le panneau « Apparence du backstage » (fond, filigrane) vit ici désormais : on le replace dans la carte Réglages rapides.
  const host = document.getElementById('homeMoreHost');
  if (host && homeAppearanceHost) host.appendChild(homeAppearanceHost);
  const more = root.querySelector('.home-more');
  if (more && moreOpen) more.open = true;
  root.querySelectorAll('.home-menu').forEach((d, i) => { if (openMenus[i]) d.open = true; });
  applyHomeMenu();
}

// ---- Actions ----
function homeStartProfileQuiz() { if (!guide && profileQuizOpen()) openGuide('tour', [profileQuizStep({ alone: true })]); }
function homeCloseLearn() { if (!homeLearnOpen && !homeSellOpen) return; homeLearnOpen = false; homeSellOpen = false; renderHome(); }
function homeFocusMailbox() {
  openTab('home');
  if (homeIsCollapsed('home-mail')) homeToggleCollapse('home-mail'); // la cloche déplie la boîte si elle était repliée
  homeMailAll = true;
  renderHome();
  const el = document.getElementById('homeMail');
  if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
// La cloche de la barre du haut mène à la boîte aux lettres de l'Accueil (14-connexion-abonnement-admin.js) : true = clic traité.
function homeBellIntercept() {
  if (!homeOpen()) return false;
  homeFocusMailbox();
  return true;
}
function homeDo(act) {
  switch (act) {
    case 'import': openTab('library'); break;
    case 'sfx': openTab('sfxLibrary'); break;
    case 'tour': startBackstageTour(); break;
    case 'sell-packs': homeSellOpen = false; openTab('packs'); break;
    case 'sell-albums': homeSellOpen = false; openTab('albums'); break;
    case 'video': openTab('videoLibrary'); break;
    case 'share': openTab('content'); break;
    case 'team': { const a = document.getElementById('navLinkProjects'); if (a && a.href) window.location.href = a.getAttribute('href'); break; }
    case 'learn': homeLearnOpen = !homeLearnOpen; homeSellOpen = false; renderHome(); return;
    case 'sell': homeSellOpen = !homeSellOpen; homeLearnOpen = false; renderHome(); return;
    case 'learn-close': homeCloseLearn(); return;
    case 'analytics': openTab('analytics'); break;
    case 'all-tutorials': { const b = document.getElementById('btnTutorialMenu'); if (b) b.click(); break; }
    case 'mail-toggle': homeMailAll = !homeMailAll; renderHome(); return;
    case 'copy-link': {
      const url = (document.getElementById('adReelUrlBox') || {}).textContent;
      if (url && navigator.clipboard) navigator.clipboard.writeText(url).then(() => window.LayerPitchNotify && window.LayerPitchNotify.success && window.LayerPitchNotify.success(tr('copyLink'))).catch(() => {});
      return;
    }
    default: return;
  }
  trackBackstageEvent('home_do', { act });
}
(function wireHome() {
  const root = document.getElementById('homeRoot');
  if (!root) return;
  root.addEventListener('click', e => {
    const fold = e.target.closest('[data-home-fold]');
    if (fold) { homeToggleCollapse(fold.dataset.homeFold); return; }
    const lesson = e.target.closest('[data-home-lesson]');
    if (lesson && !lesson.disabled) { homeLearnOpen = false; trackBackstageEvent('home_lesson', { id: lesson.dataset.homeLesson }); openLessonFromMenu(lesson.dataset.homeLesson); renderHome(); return; }
    const recent = e.target.closest('[data-home-recent]');
    if (recent) { homeOpenRecent(recent.dataset.homeRecent, recent.dataset.id); return; }
    const uiBtn = e.target.closest('[data-home-ui]');
    if (uiBtn) { setUiAdvanced(uiBtn.dataset.homeUi === 'advanced'); return; }
    const theme = e.target.closest('[data-home-theme]');
    if (theme) { window.LayerPitchAppearance.setTheme(theme.dataset.homeTheme); return; }
    const act = e.target.closest('[data-home-act]');
    if (act) {
      const a = act.dataset.homeAct;
      if (a === 'tour-start') startBackstageTour();
      else if (a === 'tour-dismiss') homeSavePrefs({ tour_dismissed: true }).then(() => renderHome());
      else if (a === 'profile-start') homeStartProfileQuiz();
      else if (a === 'invited-dismiss') { try { localStorage.removeItem('lp_invited_project'); } catch (err) { /* stockage indisponible */ } renderHome(); }
      return;
    }
    const doBtn = e.target.closest('[data-home-do]');
    if (doBtn) { homeDo(doBtn.dataset.homeDo); return; }
    const mail = e.target.closest('.home-mail-item');
    if (mail && !mail.matches('a') && !e.target.closest('a')) {
      mail.classList.toggle('expanded');
      // Lu en grand dans l'Accueil = lu : même relève que la cloche (annonces et messages de contact).
      if (homeInboxItems && homeInboxItems.some(it => it.unread && (it.kind === 'announcement' || it.kind === 'contact')) && window.LayerPitchShell) {
        loadPostgresReadScripts().then(() => window.LayerPitchShell.markInboxSeen());
      }
    }
  });
  root.addEventListener('change', e => {
    if (e.target.dataset && e.target.dataset.homeCard) {
      const hidden = new Set((homePrefs && homePrefs.home_cards_hidden) || []);
      if (e.target.checked) hidden.delete(e.target.dataset.homeCard); else hidden.add(e.target.dataset.homeCard);
      homeSavePrefs({ home_cards_hidden: [...hidden] }).then(() => renderHome()); return;
    }
    if (e.target.dataset && e.target.dataset.homeMenu) {
      const hidden = new Set((homePrefs && homePrefs.menu_hidden) || []);
      if (e.target.checked) hidden.delete(e.target.dataset.homeMenu); else hidden.add(e.target.dataset.homeMenu);
      homeSavePrefs({ menu_hidden: [...hidden] }); applyHomeMenu(); return;
    }
    if (e.target.id === 'homeHelpToggle') { homeSavePrefs({ help_off: !e.target.checked }); applyHomeHelp(); notifyHelpButton(); }
  });
  // Une bulle « J'ai besoin de comprendre » se referme d'un clic ailleurs ou d'Échap.
  document.addEventListener('click', e => { if ((homeLearnOpen || homeSellOpen) && !e.target.closest('.home-learn-wrap')) homeCloseLearn(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') homeCloseLearn(); });
  // Réglages d'apparence changés ailleurs (autre onglet, autre panneau) : les boutons Jour/Nuit suivent.
  document.addEventListener('lp-appearance-change', () => renderHome());
  window.addEventListener('storage', e => { if (e.key === LESSONS_DONE_STORAGE) renderHome(); });
})();

// Appelée une fois les feux verts connus (fin de renderAdminOnlyPanels, via syncBackstageTour) : montre l'onglet, charge ce qu'il faut, arrive sur l'Accueil.
function syncHome() {
  syncUiLevel(); // interface simple / avancée (49-interface-simple-avancee.js) : indépendante de l'Accueil
  const open = homeOpen();
  const nav = document.getElementById('navItemHome');
  if (nav) nav.hidden = !open;
  try { localStorage.setItem(HOME_ON_HINT, open ? '1' : '0'); } catch (e) { /* stockage indisponible */ }
  const panel = document.getElementById('homePanel');
  if (!open) {
    document.body.classList.remove('lp-help-off'); applyHomeMenu();
    if (panel && panel.classList.contains('active')) openTab('content'); // feu vert refermé alors qu'on était sur l'Accueil
    return;
  }
  const host = document.getElementById('backstageAppearanceHost');
  if (host && !homeAppearanceHost) {
    homeAppearanceHost = host;
    const fs = host.closest('fieldset');
    if (fs) fs.hidden = true; // le cadre « Apparence du backstage » a déménagé dans l'Accueil
  }
  if (!homeInboxWired && window.LayerPitchShell && window.LayerPitchShell.onInbox) {
    homeInboxWired = true;
    window.LayerPitchShell.onInbox(items => { homeInboxItems = items; renderHome(); });
  }
  loadHomePrefs().then(() => { applyHomeHelp(); renderHome(); });
  applyHomeMenu();
  loadMyOnboardingProfile().then(() => renderHome());
  loadHomeActivity();
  renderHome();
  // Toujours l'Accueil à l'arrivée (rafraîchissement compris), sauf si l'adresse demande un onglet (?tab=…).
  if (!homeArrivalDone) {
    homeArrivalDone = true;
    const active = document.querySelector('.backstage-panel.active');
    if (!new URLSearchParams(location.search).get('tab') && (!active || active.dataset.panel === 'content')) openTab('home');
  }
}
