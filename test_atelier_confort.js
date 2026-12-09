// Atelier vidéo, confort (reprise du 09/12 d'une idée du 13/11) : boutons lisibles, poignée de colonne, menu des versions grisé avec
// explication, fenêtre détachée (listes + ↻), boutons M/S/⇄/✕ des Sfx. Tests de lecture des sources + du plan de rendu.
const fs = require('fs');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const r = f => fs.readFileSync(f, 'utf8');
const frise = r('src/atelier/15-frise-edition.js'), panneau = r('src/atelier/18-panneau-de-capture.js'), css = r('src/atelier/02b-styles-atelier.css'), i18n = r('layerpitch-i18n.js');

// Lot A
check('boutons de piste plus lisibles (12 px, 20 px de haut)', /\.vct-cbtn \{[^}]*font-size: 12px;[^}]*line-height: 20px/.test(css));
check('poignée de colonne posée sur le coin de la règle (admin seulement)', /vct-ruler-corner\[data-grip\]::after/.test(css) && /vct-ruler-corner"\$\{adminHdr \? ' data-grip'/.test(frise));
check('menu des versions grisé + info-bulle qui dit pourquoi', /altSelect\.title = altSelect\.disabled \? \(videoCaptureState \? tr\('altBlockedTake'\) : tr\('altBlockedBusy'\)\)/.test(panneau) && /\.video-alt-select:disabled/.test(css));
check('textes d’explication en français ET en anglais', (i18n.match(/altBlockedTake:/g) || []).length === 2 && (i18n.match(/altBlockedBusy:/g) || []).length === 2);
// La règle collante de la frise (09a7b783) n'est pas touchée
check('règle des temps collante : toujours là', /\.vct-ruler, \.vct-ruler-corner, \.vct-marker-flag \{ transform: translateY\(var\(--vct-stick/.test(css));

// Lot B : fenêtre détachée
const demarrage = r('src/atelier/20-demarrage-atelier.js');
check('détaché : les listes déroulantes sont dessinées dans la page', /installDetachedSelectMenus\(win\);/.test(panneau));
check('détaché : le ↻ est écouté dans la fenêtre détachée', /win\.document\.addEventListener\('click', atelierRefreshClick\)/.test(panneau) && /async function atelierRefreshClick\(ev\)/.test(demarrage));
check('↻ : la fenêtre détachée est fermée avant de recharger la page', /function atelierReloadPage\(\)[^}]*capturePanelDetachedWindow\.close\(\)/.test(demarrage) && !/[^.]location\.reload\(\); return;/.test(demarrage.split('async function atelierRefreshClick')[1].split('document.addEventListener')[0]));
{
  // Le menu dessiné : choisir une ligne pose la valeur sur le <select> et émet « change » (rien à réécrire côté gestionnaires).
  const { JSDOM } = require('jsdom');
  const a = panneau.indexOf('function openDomSelectMenu'), b = panneau.indexOf('// Déplace le VRAI contenu');
  const dom = new JSDOM('<body><select id="s"><option value="a">A</option><option value="b">B</option><option disabled>--</option><option value="c">C</option></select></body>', { runScripts: 'outside-only' });
  const win = dom.window;
  win.eval(panneau.slice(a, b) + '\nwindow.__t = { openDomSelectMenu, installDetachedSelectMenus };');
  win.__t.installDetachedSelectMenus(win);
  const sel = win.document.getElementById('s');
  let changed = null; sel.addEventListener('change', () => { changed = sel.value; });
  sel.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  const items = win.document.querySelectorAll('.lp-selmenu > *');
  check('détaché : un clic sur la liste ouvre le menu dessiné (une ligne par option)', items.length === 4 && items[2].tagName === 'DIV');
  items[3].click();
  check('détaché : choisir une ligne change la valeur et émet « change »', changed === 'c' && sel.value === 'c' && !win.document.querySelector('.lp-selmenu'));
  sel.disabled = true; changed = null;
  sel.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  check('détaché : une liste grisée ne s’ouvre pas', !win.document.querySelector('.lp-selmenu'));
}
process.exit(failures ? 1 : 0);
