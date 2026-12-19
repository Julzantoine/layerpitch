// layerpitch-appearance.js (29/09) : apparence commune de l'interface (jour/nuit, couleur de fond, filigrane), réglages
// locaux dont les clés sont celles du Backstage d'avant. jsdom.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'layerpitch-appearance.js'), 'utf8');
const i18n = fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf8');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
function page(store) {
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body><div id="host"></div></body></html>', { url: 'http://localhost/x.html', runScripts: 'outside-only' });
  const w = dom.window;
  Object.keys(store || {}).forEach(k => w.localStorage.setItem(k, store[k]));
  w.eval(i18n); w.eval(src);
  return w;
}
let w = page({});
check('par défaut : thème jour, contraste normal', w.document.documentElement.dataset.theme === 'light' && !w.document.documentElement.classList.contains('lp-contrast'));
w = page({ layerpitch_backstage_theme: 'dark', layerpitch_backstage_bg_color: '#ffeeee' });
check('réglage existant du Backstage conservé : nuit', w.document.documentElement.dataset.theme === 'dark');
w = page({ layerpitch_backstage_bg_color: '#ffeeee', layerpitch_backstage_watermark_image: 'data:image/png;base64,AAAA' });
check('jour : anciens réglages de couleur et d\'image ignorés (retirés le 19/12)', w.document.documentElement.style.getPropertyValue('--backstage-bg') === '' && !w.document.getElementById('lpWatermarkLayer'));
w.LayerPitchAppearance.mountPanel(w.document.getElementById('host'));
const host = w.document.getElementById('host');
check('panneau : Jour/Nuit, taille des vignettes et contraste, rien d\'autre', host.querySelectorAll('[data-theme]').length === 2 && !host.querySelector('#lpApBg') && !host.querySelector('#lpApPick') && !host.querySelector('#lpApOp') && !!host.querySelector('#lpApThumb') && !!host.querySelector('#lpApContrast'));
host.querySelector('#lpApContrast').click();
check('contraste : classe lp-contrast posée et mémorisée', w.document.documentElement.classList.contains('lp-contrast') && w.localStorage.getItem('layerpitch_contrast') === '1');
w.LayerPitchAppearance.setThumbSize(60);
check('taille des vignettes : --thumb-scale à 0,6 et largeur fixe (180 px) pour ne pas regonfler quand le tchat s\'ouvre', w.document.documentElement.style.getPropertyValue('--thumb-scale') === '0.6' && w.document.documentElement.style.getPropertyValue('--thumb-max-mood') === '180px');
host.querySelector('[data-theme="dark"]').click();
check('clic Nuit : thème appliqué et mémorisé', w.document.documentElement.dataset.theme === 'dark' && w.localStorage.getItem('layerpitch_backstage_theme') === 'dark');
console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
process.exit(failures ? 1 : 0);
