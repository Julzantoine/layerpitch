// Sécurité (audit du 16/11, I3) : toute bibliothèque externe (servie depuis vendor/lib/ depuis le 9/12 ; avant : unpkg, jsDelivr) doit avoir
// une version exacte ET une empreinte (integrity) — si le CDN servait un autre fichier, le navigateur refuserait de
// l'exécuter. Une même adresse a partout la même empreinte. Mettre à jour une bibliothèque = changer la version et
// l'empreinte partout (calcul : curl -sL <adresse> | openssl dgst -sha384 -binary | openssl base64 -A).
// Le moteur ogg.wasm de l'encodeur (téléchargé à part par la bibliothèque) est vérifié dans src/backstage/40-conversion-wav-ogg.js.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };

// Depuis le 9/12 (audit vie privée, I5) les bibliothèques sont servies par LayerPitch (vendor/lib/) : plus aucune adresse de CDN ne doit rester
// (le CDN voyait l'adresse IP des visiteurs). Mêmes exigences qu'avant (version exacte, empreinte), plus : l'empreinte est celle du fichier du dépôt.
const EXTERNAL = /https:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|esm\.sh)\/[^"'`\s)]+/;
const CDN = /(?:\.?\/)?vendor\/lib\/[^"'`\s)?]+/;
const crypto = require('crypto');
const fileIntegrity = rel => 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(path.join(__dirname, rel.replace(/^\.?\//, '')))).digest('base64');
const files = execSync('git ls-files "*.html" "*.js"', { cwd: __dirname }).toString().split('\n')
  .filter(f => f && !f.startsWith('vendor/') && !f.startsWith('supabase/') && !/^test[_-]/.test(f) && !f.startsWith('scripts/'));

const seen = {}; // adresse -> empreinte
const record = (where, url, integrity) => {
  url = url.split('?')[0]; // ?v=… : numéro de déploiement ajouté par bump-version, sans rapport avec le fichier
  check(`${where} : version exacte (${url.replace(/^.*vendor\/lib\//, '')})`, /@\d+\.\d+\.\d+/.test(url));
  check(`${where} : fichier présent dans le dépôt`, fs.existsSync(path.join(__dirname, url.replace(/^\.?\//, ''))));
  check(`${where} : empreinte présente`, !!integrity);
  if (!integrity) return;
  check(`${where} : l'empreinte est celle du fichier du dépôt`, fs.existsSync(path.join(__dirname, url.replace(/^\.?\//, ''))) && fileIntegrity(url) === integrity);
  if (seen[url] && seen[url] !== integrity) check(`${where} : même empreinte que partout ailleurs pour ${url}`, false);
  seen[url] = integrity;
};

for (const f of files) {
  const s = fs.readFileSync(path.join(__dirname, f), 'utf-8');
  // Balises <script src="…">
  for (const m of s.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)) {
    if (!CDN.test(m[1])) continue;
    const integ = (m[0].match(/\bintegrity="([^"]+)"/) || [])[1];
    record(f, m[1], integ);
    check(`${f} : crossorigin="anonymous" (exigé avec integrity)`, /\bcrossorigin="anonymous"/.test(m[0]));
  }
  // Chargement par code : x.src = '…'; x.integrity = '…';
  for (const m of s.matchAll(/(\w+)\.src = '([^']+)';([^\n]*)/g)) {
    if (!CDN.test(m[2])) continue;
    const integ = (m[3].match(new RegExp(m[1] + "\\.integrity = '([^']+)'")) || [])[1];
    record(f, m[2], integ);
  }
  // Chargement par un chargeur local : loadScript('https://…', 'sha384-…') (relecture.html) -- l'empreinte est le 2e argument.
  for (const m of s.matchAll(/loadScript\(\s*'((?:\.?\/)?vendor\/lib\/[^']+)'\s*(?:,\s*'([^']+)')?/g)) {
    if (!CDN.test(m[1])) continue;
    record(f + ' (loadScript)', m[1], m[2]);
  }
  // Listes d'adresses chargées par un chargeur commun (public-page.js, src/backstage/13-suivi-d-usage.js) : l'adresse doit
  // figurer dans la table d'empreintes du chargeur.
  for (const m of s.matchAll(/^\s*'((?:\.\/)?vendor\/lib\/[^']+)',\s*$/gm)) {
    if (!CDN.test(m[1])) continue;
    const loaders = ['public-page.js', 'src/backstage/13-suivi-d-usage.js'].map(l => fs.readFileSync(path.join(__dirname, l), 'utf-8'));
    const integ = loaders.map(l => (l.match(new RegExp("'" + m[1].replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + "': '([^']+)'")) || [])[1]).find(Boolean);
    record(f + ' (chargeur)', m[1], integ);
  }
}
// Page de relecture : servie à l'adresse /relecture/<nom>, sans <base href="/"> — un chemin relatif viserait /relecture/vendor/ (bug trouvé à la relecture du 9/12).
check('relecture.html et player.js chargent à la demande depuis la racine du site', ['relecture.html', 'player.js'].every(f => !/(?:loadScript\(|\.src = )'(?:\.\/)?vendor\/lib\//.test(fs.readFileSync(path.join(__dirname, f), 'utf-8'))));
check('au moins 5 bibliothèques contrôlées', Object.keys(seen).length >= 5);
// Plus aucune bibliothèque chargée depuis un CDN dans ce que les navigateurs reçoivent (vendor/, supabase/ — Edge Functions côté serveur —, scripts/ et tests exclus).
const stillExternal = files.filter(f => EXTERNAL.test(fs.readFileSync(path.join(__dirname, f), 'utf-8')));
check('aucune page ni script servi ne charge encore un CDN (' + (stillExternal.join(', ') || 'ok') + ')', stillExternal.length === 0);
const oggWasm = fs.readFileSync(path.join(__dirname, 'src/backstage/40-conversion-wav-ogg.js'), 'utf-8');
const encTag = (fs.readFileSync(path.join(__dirname, 'src/backstage/01-tete.html'), 'utf-8').match(/WasmMediaEncoder@(\d+\.\d+\.\d+)/) || [])[1];
check('moteur ogg.wasm : même version que la bibliothèque, empreinte vérifiée avant usage (et c\'est bien celle du fichier du dépôt)',
  !!encTag && oggWasm.includes(`wasm-media-encoders-ogg@${encTag}.wasm`) && fileIntegrity(`vendor/lib/wasm-media-encoders-ogg@${encTag}.wasm`).slice(7) === (oggWasm.match(/OGG_WASM_SHA384 = '([A-Za-z0-9+/=]{64})'/) || [])[1] && /OGG_WASM_SHA384 = '[A-Za-z0-9+/=]{64}'/.test(oggWasm) && !/createOggEncoder\(\)/.test(oggWasm));

console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
