// Tête de lecture de la frise (11/12) : entièrement visible à 0 s (elle touche le bord de la colonne des noms), cachée seulement
// quand elle passe réellement sous cette colonne — quelle que soit la largeur de la colonne (96 px, ou réglée en en-tête avancé).
const fs = require('fs');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const src = fs.readFileSync('src/atelier/15-frise-edition.js', 'utf8');
const css = fs.readFileSync('src/pack/02-styles.css', 'utf8');
const a = src.indexOf('function positionCapturePlayhead'), b = src.indexOf('function renderCaptureTimeline');
const positionCapturePlayhead = new Function(src.slice(a, b) + '\nreturn positionCapturePlayhead;')();
// Frise simulée : la vue (scroller) commence à x = 100 ; la règle commence après la colonne des noms ; `scrollX` = défilement horizontal.
function run(labelW, scrollX, t, total) {
  const rect = (l, w) => ({ left: l, right: l + w, width: w });
  const ph = { style: {}, parentElement: { getBoundingClientRect: () => rect(100 - scrollX, 2000) },
    getBoundingClientRect() { return rect(100 - scrollX + labelW + (parseFloat(this.style.left) - labelW || 0), 1); } };
  const ruler = { getBoundingClientRect: () => rect(100 - scrollX + labelW, 1000) };
  const scroller = { scrollLeft: 0, getBoundingClientRect: () => rect(100, 700) };
  const container = { __vctTotal: total, __vctLabelW: labelW, querySelector: s => ({ '#vctPlayhead': ph, '.vct-ruler': ruler, '.vct-scroll': scroller })[s] };
  positionCapturePlayhead(container, { currentTime: t, duration: total, paused: true });
  return ph.style.display;
}
check('à 0 s, colonne standard (96 px) : visible', run(96, 0, 0, 10) === '');
check('à 0 s, colonne élargie (200 px) : visible', run(200, 0, 0, 10) === '');
check('à 0 s, colonne maximale (420 px) : visible', run(420, 0, 0, 10) === '');
check('défilée sous la colonne (50 px) : cachée', run(96, 150, 1, 10) === 'none' && run(200, 150, 1, 10) === 'none');
check('un peu à droite du bord : visible', run(200, 0, 1, 10) === '');
check('la pointe de la tête passe au-dessus des noms de pistes (z-index 17 > 16)', /\.vct-playhead \{[^}]*z-index: 17/.test(css) && /\.vct-lane-label[^{]*\{[^}]*z-index: 16/.test(css));
process.exit(failures ? 1 : 0);
