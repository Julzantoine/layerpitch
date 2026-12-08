// Garde (7/12) : chaque texte demandé par la page de relecture client existe en français et en anglais.
// Une fusion avait retiré 14 textes sans qu'aucun test ne le voie : les clients lisaient « reviewSetEnd ».
const fs = require('fs');
const assert = require('assert');

global.window = {};
require('./layerpitch-i18n.js');
const I18N = window.LAYERPITCH_I18N;
const page = fs.readFileSync(__dirname + '/relecture.html', 'utf8');
// Clés écrites entre apostrophes dans la page (y compris celles choisies par une condition).
const keys = [...new Set([...page.matchAll(/'((?:review|rs)[A-Z][A-Za-z0-9]*)'/g)].map(m => m[1]))];
assert(keys.length > 30, 'clés de la page introuvables : le motif de ce test est à revoir');

for (const lang of ['fr', 'en']) {
  const d = I18N[lang];
  const missing = keys.filter(k => !(d.review && d.review[k]) && !(d.shared && d.shared[k]));
  assert.deepStrictEqual(missing, [], `relecture.html : textes manquants (${lang}) : ${missing.join(', ')}`);
}
console.log(`OK : ${keys.length} textes de la page de relecture présents en français et en anglais`);
