// Nom du Projet et onglets dans la barre du haut (18/12, schéma de Jules-Antoine) : admin seulement (S.lot7), jamais en démo ni en
// tutoriel. La barre commune offre un emplacement qui survit à ses redessins ; la page y pose le nom et les onglets.
const fs = require('fs'), path = require('path');
let failures = 0;
const check = (l, c) => { console.log((c ? 'OK  ' : 'FAIL') + ' - ' + l); if (!c) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const shell = read('layerpitch-shell.js'), pj = read('projet.html');

check('barre commune : setHeaderSlot exposé', /window\.LayerPitchShell = \{ setHeaderSlot,/.test(shell));
check('l\'emplacement est replacé à chaque redessin de la barre', /placeHeaderSlot\(bar\);\s*const gear = bar\.querySelector/.test(shell) && /bar\.insertBefore\(headerSlotEl, actions\)/.test(shell));
check('page : réservé à l\'admin, hors démo, tutoriel et carte seule', /const inBar = !!S\.lot7 && !SOLO_MAP && !DEMO && !TUTO/.test(pj));
check('page : sans cette condition, onglets restés dans la page et emplacement vidé', /\$\{inBar \? '' : tabsHtml\(\)\}/.test(pj) && /setHeaderSlot\(null\)/.test(pj));
check('page : nom du Projet et onglets dans l\'emplacement, clics reliés dans l\'emplacement', /class="pj-bar-title"[\s\S]*tabsHtml\(\)/.test(pj) && /\(inBar \? document\.getElementById\('pjBarSlot'\) : content\)\.querySelectorAll\('\[data-tab\]'\)/.test(pj));
check('le titre de la page reste dans le code (modification du nom) mais caché dans ce cas', /id="pTitle"\$\{inBar \? ' class="in-bar"' : ''\}/.test(pj) && /h1#pTitle\.in-bar \{ display: none; \}/.test(pj) && /content\.querySelector\('#pTitle'\)\.outerHTML/.test(pj));
if (failures) { console.log(failures + ' échec(s)'); process.exit(1); }
console.log('Tout est bon.');
