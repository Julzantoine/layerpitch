// Remplacer une image (01/12) : l'envoi doit porter un nom neuf (sinon le cache ressert l'ancienne) et l'aperçu doit
// montrer le fichier qu'on vient de choisir, pas celui déjà publié.
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
let failed = 0;
const check = (label, ok) => { console.log((ok ? 'OK   - ' : 'FAIL - ') + label); if (!ok) failed++; };
const pub = read('src/backstage/42-publication.js');
const fixed = pub.split('\n').filter(l => /const fileName = `\$\{myComposerId\}\//.test(l) && !/Date\.now\(\)|font\.id/.test(l));
check('publication : aucun nom d\'image fixe', fixed.length === 0);
check('publication : aucun « image publiée || fichier en attente » dans l\'aperçu', !/[A-Za-z]\.(logo|photo|bgImage|avatar|thumbnail|file|illustration) \|\| (pendingPreviewUrl|previewUrl)/.test(pub));
check('pochette d\'album : nom neuf', read('src/backstage/33-onglet-albums.js').includes('freshImageName(`${composerId}/album-${a.id}`'));
check('pochette d\'album de studio : nom neuf', /album-\$\{al\.id\}-\$\{Date\.now\(\)/.test(read('layerpitch-studio-albums.js')));
if (failed) { console.log(failed + ' CHECK(S) FAILED'); process.exit(1); }
console.log('ALL CHECKS PASSED');
