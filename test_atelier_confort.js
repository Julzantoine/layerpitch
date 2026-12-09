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

process.exit(failures ? 1 : 0);
