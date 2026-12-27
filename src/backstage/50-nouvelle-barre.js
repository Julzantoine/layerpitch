/* ---------------- Nouvelle barre « Ressources / Créations » (01/12, étape 1, feu vert « new_nav ») ----------------
 * Validée sur maquettes par Jules-Antoine. Réservée aux comptes qui ont le feu vert (admin seulement pour l'instant), avec un bouton
 * « Revenir à l'ancienne barre » (choix mémorisé dans ce navigateur). On ne construit PAS une deuxième barre : les entrées existantes
 * (mêmes id, mêmes écouteurs, mêmes conditions d'affichage) sont DÉPLACÉES dans des sections, et remises exactement à leur place en
 * mode ancien (un repère garde la place de chaque élément). Seules les entrées qui n'existaient pas sont créées puis retirées.
 * « var » partout : switchTab() (14a) peut appeler navTabChanged() avant que ce fichier soit lu. */
var NAV_HINT_KEY = 'lp_new_nav_on';           // « ouverte pour moi » : évite de voir l'ancienne barre le temps que les feux verts arrivent
var NAV_CHOICE_KEY = 'layerpitch_nav_choice'; // 'old' = la personne est revenue à l'ancienne barre
var NAV_CLOSED_KEY = 'layerpitch_nav_closed'; // sections repliées : ['resources', …]
var newNav = null;                            // état quand la nouvelle barre est posée : { undo: [], sections: {}, head, tabs }
var navAllowed = false;
// Tutoriel public (?tuto, compte fictif) : suit la barre de ce navigateur. Vrai depuis l'ouverture de « new_nav » à tous (08/12).
var NEW_NAV_IN_TUTO = true;
var navInboxWired = false, navInboxItems = [];
var NAV_ADREEL_TABS = ['content', 'appearance', 'manageAdreels'];
var NAV_SECTIONS = [
  { key: 'resources', title: 'navSecResources', help: 'navHelpResources' },
  { key: 'creations', title: 'navSecCreations', help: 'navHelpCreations' },
  { key: 'common', title: 'navCommon', help: 'navHelpCommon' },
  { key: 'audience', title: 'navSecAudience', help: 'navHelpAudience' }
];
var NAV_ICONS = {
  adreels: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  montage: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M8 5v14M15 10v9"/>',
  sales: '<path d="M17 5.5A7 7 0 1 0 17 18.5M3 10h10M3 14h10"/>',
  swap: '<path d="M7 7h13l-3-3M17 17H4l3 3"/>'
};
function navStored(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function navStore(key, v) { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch (e) { /* stockage indisponible : le temps de la page */ } }
function navClosed() { try { const a = JSON.parse(navStored(NAV_CLOSED_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function navSvg(name) { return '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + NAV_ICONS[name] + '</svg>'; }
function navEl(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
// Menu « ••• » des cadres « … en édition » (03/12) : les actions rares y sont rangées. Pendant une bulle, il ne s'ouvre que si
// elle vise un de ses boutons (51-visites-nouvelle-barre.js).
function nnMoreHtml(inner) {
  return `<div class="nn-more"><button type="button" class="btn btn-small nn-more-btn" aria-haspopup="true" aria-label="•••">•••</button><div class="nn-more-pop">${inner}</div></div>`;
}
document.addEventListener('click', e => {
  const btn = e.target.closest('.nn-more-btn');
  document.querySelectorAll('.nn-more.nn-more-open').forEach(m => { if (!m.contains(e.target)) m.classList.remove('nn-more-open'); });
  if (btn) btn.parentElement.classList.toggle('nn-more-open');
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.nn-more-open').forEach(m => m.classList.remove('nn-more-open')); });
// Pose le texte traduit et sa clé (applyI18n et « Personnaliser le menu » la relisent).
function navText(el, key) { el.dataset.i18n = key; el.textContent = tr(key); }
function navSidebar() { return document.querySelector('.backstage-sidebar'); }

// Déplace un élément existant en gardant sa place d'origine.
function navMove(el, parent) {
  if (!el) return;
  const mark = document.createComment('nn');
  el.before(mark);
  parent.appendChild(el);
  newNav.undo.push(() => mark.replaceWith(el));
}
function navCreate(parent, el) { parent.appendChild(el); newNav.undo.push(() => el.remove()); return el; }
// Libellé propre à la nouvelle barre (« Bibliothèque musicale » -> « Musiques »).
function navRelabel(el, key) {
  const span = el && el.querySelector('[data-i18n]');
  if (!span) return;
  const old = span.dataset.i18n;
  span.dataset.i18n = key; span.textContent = tr(key);
  newNav.undo.push(() => { span.dataset.i18n = old; span.textContent = tr(old); });
}
function navEntry(tag, id, icon, labelKey, attrs) {
  const el = navEl('<' + tag + ' class="nav-item" id="' + id + '" ' + (attrs || '') + '><span class="nav-item-label">' + navSvg(icon) + '<span></span></span></' + tag + '>');
  navText(el.querySelector('.nav-item-label > span'), labelKey);
  return el;
}

function buildNewNav() {
  const nav = navSidebar();
  if (!nav || newNav) return;
  newNav = { undo: [], sections: {} };
  nav.classList.add('nn-on');
  const byId = id => document.getElementById(id);
  const byTab = tab => nav.querySelector('.nav-item[data-tab="' + tab + '"]');
  const root = navCreate(nav, navEl('<div class="nn-root"></div>'));
  const closed = navClosed();
  // Sélecteur Compositeur / Studio (étape 3), montré seulement aux comptes qui ont les deux (navSyncSpace).
  const space = navCreate(root, navEl('<div class="nn-space" role="group" hidden><span class="nn-space-tab" aria-current="true"></span><a class="nn-space-tab" href="studio.html?tab=home"></a></div>'));
  space.setAttribute('aria-label', tr('navSpaceLabel'));
  navText(space.firstElementChild, 'navSpaceComposer');
  navText(space.lastElementChild, 'navStudio');
  space.lastElementChild.addEventListener('click', () => navStore('layerpitch_nav_space', 'studio'));
  navStore('layerpitch_nav_space', 'composer');

  navMove(byId('navItemHome'), root);
  NAV_SECTIONS.forEach(s => {
    const sec = navEl('<div class="nn-section" data-nav-section="' + s.key + '"><div class="nn-title-row">' +
      '<button type="button" class="nn-title"' + (s.help ? ' data-help="" data-help-i18n="' + s.help + '"' : '') + '><span class="nn-title-text"></span>' +
      '<span class="nn-dot" hidden></span><span class="nn-chevron" aria-hidden="true"></span></button>' +
      (s.help ? '<button type="button" class="nn-info" data-help="" data-help-i18n="' + s.help + '" aria-label="' + escapeHtml(tr(s.help)) + '">?</button>' : '') +
      '</div><div class="nn-body"></div></div>');
    navText(sec.querySelector('.nn-title-text'), s.title);
    root.appendChild(sec);
    newNav.sections[s.key] = sec;
    navSetSectionOpen(s.key, !closed.includes(s.key));
    sec.querySelector('.nn-title').addEventListener('click', () => {
      const open = sec.classList.contains('nn-closed');
      navSetSectionOpen(s.key, open);
      const next = navClosed().filter(k => k !== s.key);
      if (!open) next.push(s.key);
      navStore(NAV_CLOSED_KEY, JSON.stringify(next));
    });
  });
  const body = key => newNav.sections[key].querySelector('.nn-body');

  // Ressources
  navMove(byTab('library'), body('resources')); navRelabel(byTab('library'), 'navMusic');
  navMove(byTab('sfxLibrary'), body('resources')); navRelabel(byTab('sfxLibrary'), 'navSfxShort');
  const videos = byId('navItemVideoLibrary');
  navMove(videos, body('resources')); navRelabel(videos, 'navVideos');

  // Créations : une seule ligne « AdReels » ; le choix de l'AdReel, son lien et ses vues sont en haut de la page (étape 2).
  const adreels = navCreate(body('creations'), navEntry('button', 'navItemAdreels', 'adreels', 'navAdreels', 'type="button" data-nav="adreels"'));
  adreels.addEventListener('click', () => { openTab('content'); trackBackstageEvent('tab_switch', { tab: 'content' }); });
  buildAdreelPageHead();
  navMove(byTab('packs'), body('creations'));
  navMove(byTab('collections'), body('creations')); // remise le 18/12 (relecture) : sans elle, plus aucun moyen de créer une première collection
  // Retours bêta du 16/12 (lot 2) : l'ordre reste le même ; Collections était sortie de la barre, remise dans Créations le 18/12 ; Adaptive OST
  // (ex-Albums) est grisée « Bientôt » tant que la vente d'Adaptive OST est fermée pour le compte (navSyncSoon).
  navMove(byId('navItemAlbums'), body('creations'));
  navCreate(body('creations'), navSoonEntry('navItemAlbumsSoon', 'albums', 'navAlbums'));
  const montage = navCreate(body('creations'), navEntry('button', 'navItemMontage', 'montage', 'navMontage', 'type="button" data-nav="montage"'));
  const soon = montage.appendChild(navEl('<span class="nav-badge" id="navMontageBadge" hidden></span>'));
  navText(soon, 'comingSoonBadge');
  montage.addEventListener('click', () => {
    if (montage.disabled) return;
    videoAutoOpened = true;
    openTab('videoLibrary'); switchVideoSubtab('capture');
    trackBackstageEvent('tab_switch', { tab: 'videoLibrary' });
  });

  // Commun : Invitations n'a plus d'entrée (pastille sur Projets + la cloche) ; la Boutique passe dans le menu du compte (16/12).
  const projects = byId('navLinkProjects');
  navMove(projects, body('common'));
  navMove(byId('navLinkLibrary'), body('common'));
  if (projects) navCreate(projects, navEl('<span class="nn-count" hidden></span>'));

  // Audience et revenus
  navMove(byTab('analytics'), body('audience'));
  navMove(byTab('sends'), body('audience')); // Suivi des envois (23/11), à côté des Analytics
  navCreate(body('audience'), navEntry('a', 'navLinkSales', 'sales', 'navSales', 'href="mon-compte.html?section=sales"'));
  navCreate(body('audience'), navSoonEntry('navLinkSalesSoon', 'sales', 'navSales')); // grisé tant que la vente est fermée (16/12)
  navMove(byTab('socials'), body('audience'));

  // En bas
  const foot = navCreate(root, navEl('<div class="nn-foot"></div>'));
  navMove(byId('navItemTutorials'), foot);
  const feedback = byId('btnOpenFeedback');
  navMove(feedback, foot); navRelabel(feedback, 'navFeedbackShort');
  const account = byId('navLinkAccount');
  navMove(account, foot); navRelabel(account, 'navAccountShort');

  // L'annuaire sort de la barre (rangé hors de vue, son feu vert continue de le piloter ; il reste dans le menu du compte).
  const parked = navCreate(nav, navEl('<div class="nav-parked" hidden></div>'));
  navMove(byId('navLinkDirectory'), parked);
  // Les liens Studio sont remplacés par le sélecteur.
  ['navLinkStudioLibrary', 'navLinkStudioTeam', 'navLinkStudioPlan'].forEach(id => navMove(byId(id), parked));
  // Retirés de la barre le 16/12 (retour bêta) : Invitations, Boutique (menu du compte) ; Collections est revenue dans Créations le 18/12. Rangés hors de vue :
  // leurs écouteurs restent, et l'ancien placement revient tel quel si la nouvelle barre est retirée.
  navMove(byId('navLinkInvitations'), parked);
  navMove(byId('navLinkCatalog'), parked);
  navSyncSpace();
  navSyncSoon();

  const sw = byId('navSwitchBtn');
  if (sw) { navMove(sw, root); }
  navMove(byId('navStorage'), nav); // reste en dernier, après la nouvelle barre : c'est ce qui la colle en bas
  navApplyCounts();
}

// Entrée grisée « Bientôt » (16/12) : visible, non cliquable, à la place de l'entrée réelle tant que son feu vert est fermé.
function navSoonEntry(id, icon, labelKey) {
  const el = navEntry('button', id, icon, labelKey, 'type="button" disabled aria-disabled="true"');
  el.classList.add('nn-soon'); // ni épinglable (50b-) ni cible de visite
  navText(el.appendChild(navEl('<span class="nav-badge"></span>')), 'comingSoonBadge');
  return el;
}
// Adaptive OST : l'entrée réelle s'affiche quand la vente est ouverte au compte (14-… règle son « hidden »), sinon la grisée.
// Ventes et versements : grisée tant que ni la vente de packs ni celle d'Adaptive OST n'est ouverte.
function navSyncSoon() {
  if (!newNav) return;
  const albums = document.getElementById('navItemAlbums'), albumsSoon = document.getElementById('navItemAlbumsSoon');
  if (albumsSoon) albumsSoon.hidden = !!albums && !albums.hidden;
  const selling = typeof flagOpen === 'function' && (flagOpen('sell_packs') || flagOpen('sell_albums'));
  const sales = document.getElementById('navLinkSales'), salesSoon = document.getElementById('navLinkSalesSoon');
  if (sales) sales.hidden = !selling;
  if (salesSoon) salesSoon.hidden = selling;
}

// Le compte a un studio et l'espace studio est ouvert : c'est ce que dit déjà la visibilité des liens Studio (14-…).
function navSyncSpace() {
  const space = newNav && navSidebar().querySelector('.nn-space'), studio = document.getElementById('navLinkStudioLibrary');
  if (space) space.hidden = !studio || studio.hidden;
}

// Liens venus de la barre des autres pages : ?tab=… ouvre l'onglet (&sub=capture : le montage), ?feedback=1 le formulaire de retour.
function openFromAddress() {
  const q = new URLSearchParams(location.search);
  const tab = q.get('tab'), feedback = q.get('feedback');
  if (isTutoMode() || (!tab && !feedback)) return;
  homeArrivalDone = homeArrivalDone || !!tab; // un onglet demandé : pas de retour forcé sur l'Accueil
  if (tab && tab !== 'albums' && /^[a-zA-Z]+$/.test(tab) && document.querySelector('.backstage-panel[data-panel="' + tab + '"]')) {
    openTab(tab);
    if (tab === 'videoLibrary') { videoAutoOpened = true; switchVideoSubtab(q.get('sub') === 'capture' ? 'capture' : 'library'); }
  }
  if (feedback) openFeedbackModal();
  // L'adresse redevient simple : un rafraîchissement suit ensuite l'onglet réellement affiché.
  ['tab', 'sub', 'feedback'].forEach(k => q.delete(k));
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
}

// Page « AdReels » (étape 2) : le cadre « AdReel en édition » et les trois vues (Contenu, Apparence, Gérer les AdReels) quittent la barre
// pour le haut de la page. Mêmes éléments, déplacés : leurs écouteurs et les cibles de la visite guidée restent valables.
function buildAdreelPageHead() {
  const home = document.getElementById('homePanel');
  const head = navEl('<div class="nn-adreel-head"></div>'), tabs = navEl('<div class="nn-adreel-tabs"></div>');
  home.before(head, tabs);
  newNav.undo.push(() => { head.remove(); tabs.remove(); });
  newNav.head = head; newNav.tabs = tabs;
  const nav = navSidebar();
  ['content', 'appearance', 'manageAdreels'].forEach(tab => {
    const btn = nav.querySelector('.nav-item[data-tab="' + tab + '"]');
    navMove(btn, tabs);
    btn.classList.remove('nav-user-hidden'); // « Personnaliser le menu » ne concerne que la barre
  });
  navMove(nav.querySelector('.sidebar-adreel-group'), head);
  // Même formule que « Tous les packs » (03/12) : l'onglet et le titre de sa page.
  navRelabel(tabs.querySelector('[data-tab="manageAdreels"]'), 'adreelAllTab');
  const title = document.querySelector('.backstage-panel[data-panel="manageAdreels"] > h2');
  if (title) {
    const old = title.dataset.i18n;
    title.dataset.i18n = 'adreelAllTab'; title.textContent = tr('adreelAllTab');
    newNav.undo.push(() => { title.dataset.i18n = old; title.textContent = tr(old); });
  }
  // Un seul bouton plein (« Copier le lien »), « Envoyer à… » et « + Nouveau » discrets, le reste dans « ••• » (« Suppr. » en dernier).
  const actions = head.querySelector('.sidebar-adreel-actions'), more = navEl(nnMoreHtml(''));
  actions.appendChild(more);
  newNav.undo.push(() => more.remove());
  const copy = head.querySelector('#btnCopyAdReelUrl'), add = head.querySelector('#btnAddAdReel');
  ['btnShareAdReelUrl', 'btnEmbedAdReelTracks', 'btnDeleteAdReel'].forEach(id => navMove(head.querySelector('#' + id), more.querySelector('.nn-more-pop')));
  // Une seule ligne (8/12) : « + Nouveau », « Envoyer à… », « Copier le lien », « ••• ».
  const send = head.querySelector('#btnSendAdReel');
  copy.classList.add('nn-main'); add.classList.add('nn-quiet');
  newNav.undo.push(() => { copy.classList.remove('nn-main'); add.classList.remove('nn-quiet'); });
  // « Envoyer à… » (8/12) : resté dans #adReelLinkButtons, masqué ici, il était introuvable.
  [add, send, copy].forEach(btn => { navMove(btn, actions); actions.insertBefore(btn, more); });
  // L'introduction de « Gérer les AdReels » parlait du sélecteur « dans la barre latérale ».
  const sub = document.querySelector('.backstage-panel[data-panel="manageAdreels"] > .sub');
  if (sub) {
    sub.dataset.i18n = 'manageAdreelsPanelSubNav'; sub.textContent = tr('manageAdreelsPanelSubNav');
    newNav.undo.push(() => { sub.dataset.i18n = 'manageAdreelsPanelSub'; sub.textContent = tr('manageAdreelsPanelSub'); });
  }
}

function removeNewNav() {
  if (!newNav) return;
  newNav.undo.slice().reverse().forEach(fn => fn());
  newNav = null;
  navSidebar().classList.remove('nn-on');
}

function navSetSectionOpen(key, open) {
  const sec = newNav && newNav.sections[key];
  if (!sec) return;
  sec.classList.toggle('nn-closed', !open);
  sec.querySelector('.nn-title').setAttribute('aria-expanded', String(open));
}

// Onglet ou sous-onglet vidéo changé : entrée allumée, en-tête de la page AdReels, section ouverte.
function navTabChanged() {
  if (!newNav) return;
  const panel = document.querySelector('.backstage-panel.active');
  const tab = panel ? panel.dataset.panel : '';
  const onAdreel = NAV_ADREEL_TABS.includes(tab);
  const montageOn = tab === 'videoLibrary' && !!document.querySelector('#panelVideoLibrary .video-subpanel[data-video-subpanel="capture"].active');
  const adreels = document.getElementById('navItemAdreels'), montage = document.getElementById('navItemMontage'), videos = document.getElementById('navItemVideoLibrary');
  adreels.classList.toggle('active', onAdreel);
  newNav.head.classList.toggle('nn-open', onAdreel);
  newNav.tabs.classList.toggle('nn-open', onAdreel);
  montage.classList.toggle('active', montageOn);
  videos.classList.toggle('active', tab === 'videoLibrary' && !montageOn);
  if (newNav.tab !== tab) {
    newNav.tab = tab;
    const current = onAdreel ? adreels : navSidebar().querySelector('.nav-item[data-tab="' + tab + '"]');
    const sec = current && current.closest('.nn-section');
    if (sec) navSetSectionOpen(sec.dataset.navSection, true); // sans l'enregistrer : le choix de la personne reste
  }
}

// Pastilles (invitations en attente, nouveautés des Projets) ; une section repliée la signale sur son titre.
function navApplyCounts() {
  if (!newNav) return;
  const invitation = navInboxItems.find(it => it.kind === 'invitation');
  // Projets : nouveautés des Projets + invitations en attente (l'entrée Invitations a quitté la barre le 16/12).
  const counts = {
    navLinkProjects: navInboxItems.filter(it => it.kind === 'project' && it.unread).length
      + (invitation ? Number(String(invitation.key).split(':')[1]) || 0 : 0)
  };
  Object.keys(counts).forEach(id => {
    const el = document.getElementById(id), badge = el && el.querySelector('.nn-count');
    if (!badge) return;
    badge.textContent = !counts[id] ? '' : counts[id] > 9 ? '9+' : String(counts[id]); // vide quand caché : l'infobulle de la barre repliée lit le texte
    badge.hidden = !counts[id];
  });
  Object.keys(newNav.sections).forEach(key => {
    const sec = newNav.sections[key];
    sec.querySelector('.nn-dot').hidden = !sec.querySelector('.nn-body .nav-item:not([hidden]) .nn-count:not([hidden])');
  });
}

// Bouton « ancienne barre / nouvelle barre » + état des entrées. Rappelé à chaque lecture des droits (renderAdminOnlyPanels).
function syncNewNav() {
  if (!isTutoMode() && Object.prototype.hasOwnProperty.call(myFlags, 'new_nav')) {
    navAllowed = flagOpen('new_nav');
    navStore(NAV_HINT_KEY, navAllowed ? '1' : null);
  }
  applyNavChoice();
  if (!newNav) return;
  const montage = document.getElementById('navItemMontage');
  montage.disabled = !flagOpen('video_upload');
  document.getElementById('navMontageBadge').hidden = flagOpen('video_upload');
  navSyncSoon();
  if (!navInboxWired && window.LayerPitchShell && window.LayerPitchShell.onInbox) {
    navInboxWired = true;
    window.LayerPitchShell.onInbox(items => { navInboxItems = items; navApplyCounts(); });
  }
  navApplyCounts();
  if (typeof applyHomeMenu === 'function' && typeof homePrefs !== 'undefined') applyHomeMenu(); // entrées masquées par la personne
  if (typeof navSyncPins === 'function' && typeof homePrefs !== 'undefined') navSyncPins(); // entrées épinglées (50b-)
}

function applyNavChoice() {
  const sw = document.getElementById('navSwitchBtn');
  // « Ancienne barre » retirée (16/12, retour bêta) : la nouvelle barre pour tous, un ancien choix « old » est oublié.
  if (navStored(NAV_CHOICE_KEY) === 'old') navStore(NAV_CHOICE_KEY, null);
  const old = false;
  const wanted = navAllowed && !old;
  if (sw) {
    sw.hidden = true;
    const label = sw.querySelector('span');
    const key = old ? 'navNewBar' : 'navOldBar';
    label.dataset.i18n = key; label.textContent = tr(key);
  }
  if (wanted && !newNav) { buildNewNav(); navTabChanged(); if (typeof renderPacks === 'function') renderPacks(); if (typeof renderCollections === 'function') renderCollections(); if (typeof albumsState !== 'undefined' && albumsState.loaded) renderAlbums(); if (typeof syncVideoCols === 'function') syncVideoCols(); } // pages Packs et Collections encadrées
  else if (!wanted && newNav) { removeNewNav(); if (typeof renderPacks === 'function') renderPacks(); if (typeof renderCollections === 'function') renderCollections(); if (typeof albumsState !== 'undefined' && albumsState.loaded) renderAlbums(); if (typeof syncVideoCols === 'function') syncVideoCols(); }
}

(function initNewNav() {
  const sw = document.getElementById('navSwitchBtn');
  if (!sw) return;
  sw.addEventListener('click', () => {
    navStore(NAV_CHOICE_KEY, navStored(NAV_CHOICE_KEY) === 'old' ? null : 'old');
    applyNavChoice();
    syncNewNav();
    renderAdminOnlyMarks(currentUserIsAdmin);
  });
  // « Vidéos » ouvre la bibliothèque (et non le dernier projet, qui a désormais son entrée « Montage et versioning »).
  const videos = document.getElementById('navItemVideoLibrary');
  if (videos) videos.addEventListener('click', () => {
    if (!newNav || videos.disabled) return;
    videoAutoOpened = true;
    switchVideoSubtab('library');
  });
  // Bulle d'aide des titres au doigt (téléphone) : le « ? » à côté du titre.
  navSidebar().addEventListener('click', e => {
    const info = e.target.closest('.nn-info');
    if (info && window.lpShowHelp) window.lpShowHelp(info);
  });
  navAllowed = navStored(NAV_HINT_KEY) === '1' || (isTutoMode() && NEW_NAV_IN_TUTO);
  applyNavChoice();
  Promise.resolve().then(() => { try { openFromAddress(); } catch (e) { console.error('openFromAddress', e); } });
})();
