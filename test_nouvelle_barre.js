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
check('Commun = Projets, Invitations (une seule ligne), Boutique', keys('common').join() === 'navLinkProjects,navLinkInvitations,navLinkCatalog');
check('Audience = Analytics, Ventes et versements, Réseaux sociaux', keys('audience').join() === 'analytics,navLinkSales,socials');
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
check('l’onglet Gérer les AdReels ouvre son panneau', document.querySelector('[data-panel="manageAdreels"]').classList.contains('active') && head().classList.contains('nn-open'));
switchTab('packs');
check('sur les Packs, l’en-tête disparaît', !head().classList.contains('nn-open') && !tabs().classList.contains('nn-open') && !document.getElementById('navItemAdreels').classList.contains('active'));
section('resources').querySelector('.nn-title').click();
check('section repliée et mémorisée', section('resources').classList.contains('nn-closed') && localStorage.getItem('layerpitch_nav_closed') === '["resources"]');
navInboxItems = [{ kind: 'invitation', key: 'invitations:2' }]; navApplyCounts();
check('pastille d’invitation signalée sur le titre', !section('common').querySelector('.nn-dot').hidden && document.querySelector('#navLinkInvitations .nn-count').textContent === '2');
navInboxItems = []; navApplyCounts();

sw().click();
check('Ancienne barre : barre d’avant, à l’identique', withoutSwitch() === before && !bar().classList.contains('nn-on'));
check('Ancienne barre : plus d’en-tête AdReel dans la page', !head() && !tabs() && document.querySelector('[data-panel="manageAdreels"] > .sub').dataset.i18n === 'manageAdreelsPanelSub');
check('choix mémorisé, bouton pour revenir', localStorage.getItem('layerpitch_nav_choice') === 'old' && !sw().hidden);
syncNewNav();
check('le choix tient à la relecture des droits', !document.querySelector('.nn-root'));
sw().click();
check('Essayer la nouvelle barre : elle revient, section toujours repliée', !!document.querySelector('.nn-root') && section('resources').classList.contains('nn-closed'));
myFlags = { new_nav: false }; syncNewNav();
check('feu vert retiré : ancienne barre à l’identique', withoutSwitch() === before && sw().hidden);
`;

window.eval(i18nSrc + '\n' + mainScriptSrc + '\n' + assertions);

setTimeout(() => {
  if (window.__failures.length > 0) { console.log(window.__failures.length + ' echec(s).'); process.exit(1); }
  process.exit(0);
}, 200);
