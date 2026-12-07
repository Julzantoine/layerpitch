// 07/12 : la durée du morceau ignore les Sfx (une longue boucle de Sfx étirait la barre) et SFX / Effets restent voisins.
const fs = require('fs');
const load = f => fs.readFileSync(__dirname + '/src/player/' + f, 'utf8');
let failures = 0;
const check = (name, ok) => { console.log((ok ? 'OK   - ' : 'FAIL - ') + name); if (!ok) failures++; };
const loading = load('33-chargement-des-fichiers.js');
check('durée du morceau calculée sur la musique seule', /const decodedMax = Math\.max\(0, \.\.\.allMainBuffers\.map\(b => b\.duration\)\);/.test(loading));
const row = load('07-ligne-de-morceau.js');
const sfxAt = row.indexOf('class="track-sfx-row"');
const fxAt = row.indexOf('fxUnderBar ? fxTriggersHtml');
check('statique / vertical : les Effets suivent les SFX, avant les couches', sfxAt > 0 && fxAt > sfxAt && fxAt < row.indexOf('${intensityBlockHtml}', sfxAt));
check('les Effets ne sont jamais affichés deux fois', row.includes("fxUnderBar ? '' : fxTriggersHtml"));
console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
