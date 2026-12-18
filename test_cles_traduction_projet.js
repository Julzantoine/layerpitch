// test_cles_traduction_projet.js — relecture du 18/12 (lot R3) : toute clé statique tr('…') des pages Projet / Projets doit exister
// en français ET en anglais (zone « projects » ou « shared »), sinon le nom technique de la clé s'affiche à l'écran
// (bug vu : bouton « mb_importSfxBtn », lignes d'Activité « act_map_created »). Les clés construites (tr('act_' + kind)) sont
// vérifiées pour les types d'activité connus de la base.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const sandbox = { window: {} }; vm.createContext(sandbox); vm.runInContext(read('layerpitch-i18n.js'), sandbox);
const I = sandbox.window.LAYERPITCH_I18N;
const has = (lang, key) => !!((I[lang].projects || {})[key] || (I[lang].shared || {})[key]);

for (const f of ['projet.html', 'projets.html']) {
  const src = read(f);
  const keys = new Set([...src.matchAll(/(?<!People\.)\btr\('([A-Za-z][A-Za-z0-9_]*)'(?!\s*\+)/g)].map(m => m[1]));
  const missing = [...keys].filter(k => !has('fr', k) || !has('en', k));
  check(f + ' : ' + keys.size + ' clés tr(\'…\') présentes en FR et EN' + (missing.length ? ' — manquantes : ' + missing.join(', ') : ''), missing.length === 0);
}
// Types de lignes du journal d'activité : tous ceux que la base écrit ont leur phrase.
const kinds = new Set();
for (const f of fs.readdirSync(path.join(__dirname, 'supabase/migrations'))) {
  for (const m of read('supabase/migrations/' + f).matchAll(/log_project_activity\s*\(\s*[a-z_.]+\s*,\s*'([a-z_]+)'/g)) kinds.add(m[1]);
}
const noPhrase = [...kinds].filter(k => !has('fr', 'act_' + k) || !has('en', 'act_' + k));
check('journal d\'activité : ' + kinds.size + ' types, tous avec une phrase FR et EN' + (noPhrase.length ? ' — sans phrase : ' + noPhrase.join(', ') : ''), noPhrase.length === 0);
if (failures) { console.log(failures + ' échec(s)'); process.exit(1); }
console.log('Tout est bon.');
