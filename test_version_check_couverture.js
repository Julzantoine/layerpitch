// Chaque page servie à un compte connecté charge layerpitch-version-check.js (19/12) ; la pastille « version » du menu du compte a ses textes FR/EN.
const fs = require('fs');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('ÉCHEC :', m); } };
const pages = ['admin', 'annuaire', 'atelier', 'catalogue', 'invitation', 'inviter', 'layerpitch-backstage', 'library', 'mes-albums', 'mon-compte', 'pack', 'projet', 'projets', 'shop', 'studio', 'tarifs'];
for (const p of pages) {
  const h = fs.readFileSync(p + '.html', 'utf8');
  ok(/<script src="layerpitch-version-check\.js\?v=\d+"><\/script>/.test(h), p + '.html ne charge pas layerpitch-version-check.js');
  const i = h.indexOf('layerpitch-i18n.js?v='), v = h.indexOf('layerpitch-version-check.js');
  ok(i >= 0 && v > i, p + '.html : version-check doit venir après i18n');
}
const i18n = fs.readFileSync('layerpitch-i18n.js', 'utf8');
for (const k of ['versionLabel', 'versionReload', 'versionReloadHint']) ok((i18n.match(new RegExp('\\b' + k + ':', 'g')) || []).length === 2, k + ' doit exister en FR et en EN');
ok(/lpGearReload/.test(fs.readFileSync('layerpitch-shell.js', 'utf8')), 'bouton Recharger absent du shell');
if (fails) process.exit(1);
console.log('ok');
