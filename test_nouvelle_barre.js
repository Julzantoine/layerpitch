// Nouvelle barre latérale « Ressources / Créations » (01/12, feu vert « new_nav ») : rien ne change sans le feu vert ; avec lui, les
// MÊMES entrées sont rangées en sections ; « Ancienne barre » remet la barre exactement comme avant.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const HTML_PATH = path.join(__dirname, 'layerpitch-backstage.html');
const raw = fs.readFileSync(HTML_PATH, 'utf8');

const scriptMatches = [...raw.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
const mainScriptSrc = scriptMatches
  .map(m => m[1])
  .filter(body => body.includes('window.LayerPlayerCore'))
  .join('\n');
if (!mainScriptSrc) throw new Error('Script principal introuvable dans layerpitch-backstage.html');

const htmlWithoutScripts = raw.replace(/<script[^>]*>[\s\S]*?<\/script>/g, '');

const dom = new JSDOM(htmlWithoutScripts, { url: 'https://example.invalid/backstage.html', runScripts: 'dangerously' });
const { window } = dom;

window.LayerPlayerCore = {
  buildTrackRow: () => window.document.createElement('div'),
  initTrackPlayer: () => {},
  layerHasSource: () => true,
  setLang: () => {},
  setSfxLibrary: () => {},
  shareOrCopy: async () => true,
  WAVEFORM_STYLES: ['bars', 'mirror', 'dots', 'layers'],
  setWaveformStyle: () => {},
  SEQ_MAP_THEMES: ['light', 'dark'],
  setSeqMapTheme: () => {},
  SEQ_MAP_DENSITIES: ['compact', 'roomy'],
  setSeqMapDensity: () => {},
  FX_SLIDER_PARAMS: {},
  fxCurveSanitize: c => c,
};
window.matchMedia = () => ({ matches: false, addEventListener() {} });
window.fetch = () => Promise.reject(new Error('network disabled in test'));
window.LayerPitchAppearance = { mountPanel() {}, getTheme: () => 'light', setTheme() {} };
window.LayerPitchAlbumShared = { createPlayback: () => ({ toggle() {}, stop() {}, key: () => null }), openRecorder: () => ({ close() {} }), fmtDuration: s => String(s), loadCaptureRender: async () => {} }; // briques communes des éditeurs d'album, sans intérêt ici // apparence commune (layerpitch-appearance.js), sans intérêt ici
window.__failures = [];
window.__log = (ok, label) => { console.log((ok ? 'OK   - ' : 'FAIL - ') + label); if (!ok) window.__failures.push(label); };

const i18nSrc = fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, 'layerpitch-guide.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, 'layerpitch-import-engine.js'), 'utf8'); // + moteur de bulles guidées (partagé, 20/10) + moteur de lecture des noms (partagé, 27/10)

const assertions = `
function check(label, cond) { window.__log(!!cond, label); }
const bar = () => document.querySelector('.backstage-sidebar');
const sw = () => document.getElementById('navSwitchBtn');
const section = k => document.querySelector('[data-nav-section="' + k + '"]');
const keys = k => [...section(k).querySelectorAll('.nn-body .nav-item')].map(e => e.dataset.tab || e.id);
const withoutSwitch = () => { const c = bar().cloneNode(true); c.querySelector('#navSwitchBtn').remove(); c.querySelectorAll('.active').forEach(e => e.classList.remove('active')); return c.innerHTML; }; // l'onglet allumé est un état, pas la barre

localStorage.clear();
myFlags = {}; syncNewNav();
const before = withoutSwitch();
check('sans le feu vert : pas de nouvelle barre, bouton caché', !document.querySelector('.nn-root') && sw().hidden);
myFlags = { new_nav: false }; syncNewNav();
check('feu vert refusé : barre inchangée', withoutSwitch() === before && sw().hidden);

myFlags = { new_nav: true, projects: true, video_upload: true }; syncNewNav();
check('feu vert : nouvelle barre posée, bouton visible', !!document.querySelector('.nn-root') && !sw().hidden);
check('Ressources = Musiques, Sfx, Vidéos', keys('resources').join() === 'library,sfxLibrary,videoLibrary');
check('Créations = AdReels (une seule ligne), Packs, Collections, Albums, Montage', keys('creations').join() === 'navItemAdreels,packs,collections,albums,navItemMontage');
check('Commun = Projets, Invitations (une seule ligne), Boutique, Bibliothèque', keys('common').join() === 'navLinkProjects,navLinkInvitations,navLinkCatalog,navLinkLibrary');
check('Audience = Analytics, Envois, Ventes et versements, Réseaux sociaux', keys('audience').join() === 'analytics,sends,navLinkSales,socials');
check('Ventes mène à la section ventes du compte', document.getElementById('navLinkSales').getAttribute('href') === 'mon-compte.html?section=sales');
check('en bas : Tutoriels, Faire un retour, Compte', [...document.querySelectorAll('.nn-foot .nav-item')].map(e => e.id).join() === 'navItemTutorials,btnOpenFeedback,navLinkAccount');
check('libellés de la nouvelle barre', document.querySelector('[data-tab="library"]').textContent.trim() === 'Musiques');
check('l’annuaire sort de la barre', !!document.getElementById('navLinkDirectory').closest('.nav-parked'));
check('chaque entrée n’existe qu’une fois', document.querySelectorAll('.nav-item[data-tab="library"]').length === 1);
const head = () => document.querySelector('.nn-adreel-head'), tabs = () => document.querySelector('.nn-adreel-tabs');
check('le cadre de l’AdReel est en haut de la page, plus dans la barre', !!head().querySelector('#adReelSelect') && !!head().querySelector('#btnEmbedAdReelTracks') && !bar().querySelector('.sidebar-adreel-group'));
check('Contenu, Apparence, Gérer les AdReels en onglets de la page', [...tabs().querySelectorAll('.nav-item')].map(e => e.dataset.tab).join() === 'content,appearance,manageAdreels');
check('sur le Contenu, l’en-tête est affiché et AdReels allumé', head().classList.contains('nn-open') && tabs().classList.contains('nn-open') && document.getElementById('navItemAdreels').classList.contains('active'));
tabs().querySelector('[data-tab="manageAdreels"]').click();
check('l’onglet s’appelle « Tous les AdReels »', tabs().querySelector('[data-tab="manageAdreels"] [data-i18n]').dataset.i18n === 'adreelAllTab');
check('l’onglet Gérer les AdReels ouvre son panneau', document.querySelector('[data-panel="manageAdreels"]').classList.contains('active') && head().classList.contains('nn-open'));
switchTab('packs');
check('sur les Packs, l’en-tête disparaît', !head().classList.contains('nn-open') && !tabs().classList.contains('nn-open') && !document.getElementById('navItemAdreels').classList.contains('active'));
section('resources').querySelector('.nn-title').click();
check('section repliée et mémorisée', section('resources').classList.contains('nn-closed') && localStorage.getItem('layerpitch_nav_closed') === '["resources"]');
navInboxItems = [{ kind: 'invitation', key: 'invitations:2' }]; navApplyCounts();
check('pastille d’invitation signalée sur le titre', !section('common').querySelector('.nn-dot').hidden && document.querySelector('#navLinkInvitations .nn-count').textContent === '2');
navInboxItems = []; navApplyCounts();

// Épingles (07/12, feu vert « nav_pins »)
const pinsBox = () => bar().querySelector('.nn-pins'), pinned = () => [...bar().querySelectorAll('.nn-pins-body > .nav-item')].map(e => e.dataset.tab || e.id).join();
const item = k => bar().querySelector('.nav-item[data-tab="' + k + '"]') || document.getElementById(k);
const pin = k => item(k).querySelector('.nn-pin').click();
homePrefs = {};
const keptClient = window.LayerPitchSupabaseClient;
window.LayerPitchSupabaseClient = { getClient: () => ({ rpc: () => Promise.resolve({ data: null }) }) };
check('épingles : sans le feu vert, ni punaise ni zone', !bar().querySelector('.nn-pin') && !pinsBox());
myFlags = { new_nav: true, projects: true, video_upload: true, nav_pins: true }; syncNewNav();
check('épingles : une punaise par entrée de section, zone cachée tant que rien n’est épinglé', !!item('library').querySelector('.nn-pin') && !item('navItemHome').querySelector('.nn-pin') && pinsBox().hidden);
switchTab('analytics');
pin('library'); pin('navItemMontage');
check('épingler fait monter l’entrée sous Accueil, sans la copier ni l’ouvrir', pinned() === 'library,navItemMontage' && !pinsBox().hidden && document.querySelectorAll('.nav-item[data-tab="library"]').length === 1 && document.querySelector('[data-panel="analytics"]').classList.contains('active'));
check('épingles enregistrées dans les préférences', JSON.stringify(homePrefs.menu_pinned) === '["library","navItemMontage"]');
item('library').click();
check('une entrée épinglée ouvre toujours sa page', document.querySelector('[data-panel="library"]').classList.contains('active'));
['sfxLibrary', 'packs', 'collections', 'analytics'].forEach(pin);
check('5 épingles au plus, avec un message', homePrefs.menu_pinned.length === 5 && !homePrefs.menu_pinned.includes('analytics') && !pinsBox().querySelector('.nn-pins-full').hidden);
['sfxLibrary', 'packs', 'collections'].forEach(pin);
pin('library');
check('retirer remet l’entrée à sa place', keys('resources').join() === 'library,sfxLibrary,videoLibrary' && pinned() === 'navItemMontage');
sw().click();
check('ancienne barre avec une épingle : barre d’origine, sans punaise', !bar().querySelector('.nn-pin, .nn-pins'));
sw().click(); syncNewNav();
check('retour à la nouvelle barre : l’épingle est retrouvée', pinned() === 'navItemMontage');
pin('navItemMontage'); homePrefs = {};
myFlags = { new_nav: true, projects: true, video_upload: true }; syncNewNav();
window.LayerPitchSupabaseClient = keptClient;

// Étape 3 : sélecteur Compositeur / Studio et liens des autres pages
const space = () => bar().querySelector('.nn-space'), studioLink = document.getElementById('navLinkStudioLibrary');
check('sans studio : pas de sélecteur, pas de liens Studio dans la barre', space().hidden && !!studioLink.closest('.nav-parked'));
studioLink.hidden = false; navSyncSpace();
check('avec un studio : sélecteur Compositeur / Studio', !space().hidden && space().querySelector('a').getAttribute('href') === 'studio.html?tab=home');
studioLink.hidden = true; navSyncSpace();
const goTo = q => { history.replaceState(null, '', location.pathname + q); openFromAddress(); };
goTo('?tab=videoLibrary&sub=capture');
check('?tab=…&sub=capture ouvre le montage puis nettoie l’adresse', document.querySelector('[data-panel="videoLibrary"]').classList.contains('active') && document.querySelector('[data-video-subpanel="capture"]').classList.contains('active') && location.search === '');
goTo('?tab=collections');
check('?tab=collections ouvre les Collections', document.querySelector('[data-panel="collections"]').classList.contains('active'));
goTo('?feedback=1');
check('?feedback=1 ouvre le formulaire de retour', document.getElementById('feedbackModalOverlay').style.display === 'flex');
document.getElementById('feedbackCancel').click();

// Page Packs encadrée
const box = () => document.getElementById('packsContainer');
const addBtn = () => document.getElementById('btnAddPack');
switchTab('packs'); renderPacks();
check('Packs sans pack : cadre avec « + Nouveau », pas d’onglets, texte d’état vide', !!box().querySelector('.nn-pack-head #btnAddPack') && !box().querySelector('.nn-pack-tabs') && !!box().querySelector('.nn-pack-empty'));
check('le réglage « Aide à l’implémentation » reste accessible', !!box().querySelector('.nn-pack-all #skillWwise'));
addBtn().click(); addBtn().click();
check('+ Nouveau : le nouveau pack est affiché, un seul à la fois', packs.length === 2 && box().querySelectorAll('.nn-pack-block').length === 1 && box().querySelector('[data-role="packPick"]').value === packs[1].id);
check('quatre onglets puis « Tous les packs »', [...box().querySelectorAll('.nn-pack-tab')].map(e => e.dataset.entry || e.dataset.action).join() === 'presentation,content,appearance,distribution,pack-view-all');
check('lien, Aperçu, Copier, Partager, Intégrer dans le cadre', ['preview-pack','copy-pack-url','share-pack-url','embed-pack'].every(a => box().querySelectorAll('[data-action="' + a + '"]').length === 1 && box().querySelector('.nn-pack-head [data-action="' + a + '"]')));
box().querySelector('[data-entry="distribution"]').click();
check('Diffusion garde le prix et la vente, sans répéter le lien', !!box().querySelector('select[data-pack-field="priceEurCents"]') && !!box().querySelector('input[data-pack-field="buyable"]') && box().querySelectorAll('[data-action="copy-pack-url"]').length === 1);
check('le réglage global n’est pas sur la page d’un pack', !document.querySelector('.backstage-content #skillWwise') && !!document.getElementById('skillWwise'));
const pick = box().querySelector('[data-role="packPick"]'); pick.value = packs[0].id; pick.dispatchEvent(new Event('change', { bubbles: true }));
check('changer de pack garde le même onglet', box().querySelector('.nn-pack-tab.active').dataset.entry === 'distribution' && box().querySelector('[data-role="packPick"]').value === packs[0].id);
check('dernier pack affiché mémorisé', localStorage.getItem('layerpitch_last_pack') === packs[0].id);
box().querySelector('[data-entry="presentation"]').click();
const title = box().querySelector('input[data-pack-field="title"]'); title.value = 'Ville'; title.dispatchEvent(new Event('input', { bubbles: true }));
check('le menu suit le titre saisi', box().querySelector('[data-role="packPick"] option:checked').textContent === 'Ville');
box().querySelector('[data-action="pack-view-all"]').click();
check('Tous les packs : deux lignes et le réglage global', box().querySelectorAll('.nn-pack-line').length === 2 && !!box().querySelector('#skillWwise') && !box().querySelector('.nn-pack-block'));
box().querySelector('.nn-pack-line [data-action="edit-pack"][data-pi="1"]').click();
check('Éditer depuis la liste ouvre ce pack', box().querySelector('[data-role="packPick"]').value === packs[1].id && box().querySelectorAll('.nn-pack-block').length === 1);

// Page Collections encadrée
const cbox = () => document.getElementById('collectionsContainer'), cadd = () => document.getElementById('btnAddCollection');
switchTab('collections'); renderCollections();
check('Collections sans collection : cadre avec « + Nouveau », pas d’onglets, état vide', !!cbox().querySelector('.nn-pack-head #btnAddCollection') && !cbox().querySelector('.nn-pack-tabs') && !!cbox().querySelector('.nn-pack-empty'));
cadd().click(); cadd().click();
check('+ Nouveau : la nouvelle collection est affichée, une seule à la fois', collections.length === 2 && cbox().querySelectorAll('.nn-pack-block').length === 1 && cbox().querySelector('[data-role="collPick"]').value === collections[1].id);
check('quatre onglets puis « Toutes les collections »', [...cbox().querySelectorAll('.nn-pack-tab')].map(e => e.dataset.entry || e.dataset.action).join() === 'presentation,content,appearance,distribution,coll-view-all');
check('lien, Aperçu, Copier, Partager, Intégrer dans le cadre', ['preview-collection','copy-collection-url','share-collection-url','embed-collection'].every(a => cbox().querySelectorAll('[data-action="' + a + '"]').length === 1 && cbox().querySelector('.nn-pack-head [data-action="' + a + '"]')));
cbox().querySelector('[data-entry="distribution"]').click();
check('Diffusion garde le téléchargement et la vente, sans répéter le lien', !!cbox().querySelector('input[data-collection-field="buyable"]') && cbox().querySelectorAll('[data-action="copy-collection-url"]').length === 1);
cbox().querySelector('[data-entry="content"]').click();
check('Packs de la collection : le sélecteur de packs est là', !!cbox().querySelector('[data-role="packSelector"]'));
const cpick = cbox().querySelector('[data-role="collPick"]'); cpick.value = collections[0].id; cpick.dispatchEvent(new Event('change', { bubbles: true }));
check('changer de collection garde le même onglet et se mémorise', cbox().querySelector('.nn-pack-tab.active').dataset.entry === 'content' && localStorage.getItem('layerpitch_last_collection') === collections[0].id);
cbox().querySelector('[data-entry="presentation"]').click();
const ctitle = cbox().querySelector('input[data-collection-field="title"]'); ctitle.value = 'Univers'; ctitle.dispatchEvent(new Event('input', { bubbles: true }));
check('le menu suit le titre saisi', cbox().querySelector('[data-role="collPick"] option:checked').textContent === 'Univers');
cbox().querySelector('[data-action="coll-view-all"]').click();
check('Toutes les collections : deux lignes', cbox().querySelectorAll('.nn-pack-line').length === 2 && !cbox().querySelector('.nn-pack-block'));
cbox().querySelector('.nn-pack-line [data-action="edit-collection"][data-ci="1"]').click();
check('Éditer depuis la liste ouvre cette collection', cbox().querySelector('[data-role="collPick"]').value === collections[1].id && cbox().querySelectorAll('.nn-pack-block').length === 1);

sw().click();
check('Ancienne barre : page Packs d’avant (liste, + Pack, réglage global à leur place)', box().querySelectorAll(':scope > .list-block').length === 2 && !box().querySelector('.nn-pack-head') && addBtn().parentElement.className === 'actions' && !box().querySelector('#btnAddPack') && !!document.querySelector('.backstage-panel[data-panel="packs"] > [data-help="implementationSkills"] #skillWwise') && !document.querySelector('.backstage-panel[data-panel="packs"]').classList.contains('nn-framed'));
check('Ancienne barre : page Collections d’avant (liste, + Collection à sa place)', cbox().querySelectorAll(':scope > .list-block').length === 2 && !cbox().querySelector('.nn-pack-head') && cadd().parentElement.className === 'actions' && !cbox().querySelector('#btnAddCollection') && !cbox().closest('.backstage-panel').classList.contains('nn-framed'));
check('ancienne disposition : le lien est toujours dans Diffusion', (() => { box().querySelector('[data-entry="distribution"]').click(); return !!box().querySelector('.seq-detail-col [data-action="copy-pack-url"]'); })());
check('Ancienne barre : barre d’avant, à l’identique', withoutSwitch() === before && !bar().classList.contains('nn-on'));
check('Ancienne barre : plus d’en-tête AdReel dans la page', !head() && !tabs() && document.querySelector('[data-panel="manageAdreels"] > .sub').dataset.i18n === 'manageAdreelsPanelSub');
check('choix mémorisé, bouton pour revenir', localStorage.getItem('layerpitch_nav_choice') === 'old' && !sw().hidden);
syncNewNav();
check('le choix tient à la relecture des droits', !document.querySelector('.nn-root'));
sw().click();
check('Essayer la nouvelle barre : elle revient, section toujours repliée', !!document.querySelector('.nn-root') && section('resources').classList.contains('nn-closed'));
// Visites et leçons avec la nouvelle barre (03/12, 51-visites-nouvelle-barre.js)
const tourKeys = navTourSteps().map(s => s.titleKey);
check('visite : sections et AdReels dans l’ordre de la nouvelle barre', ['tourSecResourcesTitle', 'tourAdreelsNavTitle', 'tourContentTitle', 'tourSecCommonTitle'].every(k => tourKeys.includes(k)) && tourKeys.indexOf('tourLibraryTitle') < tourKeys.indexOf('tourContentTitle'));
check('textes : variante « Nav » quand elle existe, texte d’origine sinon', guideTr('lsLibText') === tr('lsLibTextNav') && guideTr('lsAddText') === tr('lsAddText'));
const lesson = id => navAdaptSteps('lesson', LESSONS.find(l => l.id === id).steps, id);
check('leçon Album : un geste par onglet', ['Tracks', 'Listen', 'Rights', 'Sell'].every(n => lesson('album').some(s => s.titleKey === 'lnAlb' + n + 'Title')));
check('leçon Intégrer : plus d’étape « Diffusion »', !lesson('embed').some(s => s.titleKey === 'leDistTitle'));
check('leçons Versioning : par « Montage et versioning »', lesson('versioning').some(s => s.selector === '#navItemMontage') && !lesson('versioning').some(s => s.selector === '#videoAtelierSoloItem'));
// Présentation pendant une bulle (08/12) : le cadre AdReels ne s'affiche que sur sa page, « ••• » ne s'ouvre que pour un bouton visé.
const guideCss = document.documentElement.innerHTML;
check('aucune règle ne force le cadre AdReels sur les autres pages', !/lp-guide-active \.nn-adreel/.test(guideCss));
switchTab('library');
navAdaptSteps('lesson', [{ selector: '.nav-item[data-tab="appearance"]' }], 'share')[0].enter({});
check('cible dans le cadre AdReels : sa page s’ouvre', document.querySelector('[data-panel="content"]').classList.contains('active'));
navAdaptSteps('lesson', [{ selector: '#btnEmbedAdReelTracks' }], 'embed')[0].enter({});
check('cible dans « ••• » : menu ouvert', document.body.dataset.lpGuideMore === '1');
navAdaptSteps('lesson', [{ selector: '#btnAddAdReel' }], 'adreel')[0].enter({});
check('étape suivante : menu refermé', !document.body.dataset.lpGuideMore);
const missing = [...navTourSteps(), ...lesson('album'), ...lesson('versioning')].flatMap(s => [s.titleKey, s.textKey]).filter(k => k && tr(k) === k);
check('tous les textes de la nouvelle barre existent' + (missing.length ? ' (' + missing.join() + ')' : ''), !missing.length);
myFlags = { new_nav: false }; syncNewNav();
check('ancienne barre : leçons inchangées', navAdaptSteps('lesson', LESSONS.find(l => l.id === 'album').steps, 'album') === LESSONS.find(l => l.id === 'album').steps);
check('feu vert retiré : ancienne barre à l’identique', withoutSwitch() === before && sw().hidden);
`;

window.eval(i18nSrc + '\n' + mainScriptSrc + '\n' + assertions);

setTimeout(() => {
  if (window.__failures.length > 0) { console.log(window.__failures.length + ' echec(s).'); process.exit(1); }
  process.exit(0);
}, 200);
