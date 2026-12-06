// Barre latérale du Backstage : ouvrir une section dans un nouvel onglet (06/12, feu vert « nav_new_tab ») — clic droit, Cmd/Ctrl + clic,
// clic molette. Sans le feu vert rien ne change ; les lignes grisées et les vrais liens ne sont pas concernés.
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
const opened = [];
window.open = (url, target) => { opened.push([url, target]); return null; };
const bar = () => document.querySelector('.backstage-sidebar');
const fire = (el, type, init) => { const ev = new MouseEvent(type, Object.assign({ bubbles: true, cancelable: true, clientX: 20, clientY: 20 }, init || {})); el.dispatchEvent(ev); return ev; };
const menu = () => document.querySelector('.org-ctx-menu');
const packsBtn = () => bar().querySelector('.nav-item[data-tab="packs"]');
const activePanel = () => (document.querySelector('.backstage-panel.active') || {}).dataset;

localStorage.clear();
switchTab('library');
myFlags = {};
let ev = fire(packsBtn(), 'contextmenu');
check('sans le feu vert : menu du navigateur (pas de menu LayerPitch)', !ev.defaultPrevented && !menu());
fire(packsBtn(), 'click', { metaKey: true });
check('sans le feu vert : Cmd + clic change d’onglet comme avant', opened.length === 0 && activePanel().panel === 'packs');

switchTab('library');
myFlags = { nav_new_tab: true };
ev = fire(packsBtn(), 'contextmenu');
check('clic droit : menu « Ouvrir dans un nouvel onglet »', ev.defaultPrevented && !!menu() && menu().textContent.trim() === tr('navOpenNewTab'));
menu().querySelector('button').click();
check('le menu ouvre ?tab=packs dans un nouvel onglet', opened.length === 1 && opened[0][0] === 'layerpitch-backstage.html?tab=packs' && opened[0][1] === '_blank' && !menu());
check('la page en cours reste sur son onglet', activePanel().panel === 'library');

fire(packsBtn(), 'click', { metaKey: true });
check('Cmd + clic : nouvel onglet sans changer d’onglet ici', opened.length === 2 && activePanel().panel === 'library');
fire(packsBtn(), 'click', { ctrlKey: true });
check('Ctrl + clic aussi', opened.length === 3);
fire(packsBtn(), 'auxclick', { button: 1 });
check('clic molette aussi', opened.length === 4 && opened[3][0] === 'layerpitch-backstage.html?tab=packs');
fire(packsBtn(), 'click');
check('clic simple : change d’onglet comme avant, rien d’ouvert', opened.length === 4 && activePanel().panel === 'packs');

const vid = document.getElementById('navItemVideoLibrary');
vid.disabled = true;
ev = fire(vid, 'contextmenu');
check('ligne grisée : pas de menu', !ev.defaultPrevented && !menu());
vid.disabled = false;
const link = document.getElementById('navLinkInvitations');
ev = fire(link, 'contextmenu');
check('vrai lien (Invitations) : menu du navigateur', !ev.defaultPrevented && !menu());

// Nouvelle barre : lignes AdReels et Montage créées par 50-nouvelle-barre.js
myFlags = { nav_new_tab: true, new_nav: true, video_upload: true }; syncNewNav();
fire(document.getElementById('navItemAdreels'), 'click', { metaKey: true });
check('AdReels -> ?tab=content', opened[opened.length - 1][0] === 'layerpitch-backstage.html?tab=content');
fire(document.getElementById('navItemMontage'), 'click', { metaKey: true });
check('Montage -> vidéo + Capture', opened[opened.length - 1][0] === 'layerpitch-backstage.html?tab=videoLibrary&sub=capture');
history.replaceState(null, '', location.pathname + '?lang=en');
fire(packsBtn(), 'click', { metaKey: true });
check('la langue suit dans le nouvel onglet', opened[opened.length - 1][0] === 'layerpitch-backstage.html?tab=packs&lang=en');
history.replaceState(null, '', location.pathname);
myFlags = { new_nav: false }; syncNewNav();
`;

window.eval(i18nSrc + '\n' + mainScriptSrc + '\n' + assertions);

setTimeout(() => {
  if (window.__failures.length > 0) { console.log(window.__failures.length + ' echec(s).'); process.exit(1); }
  process.exit(0);
}, 200);
