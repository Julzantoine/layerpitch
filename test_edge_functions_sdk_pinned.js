// Edge Functions : le SDK Supabase doit être figé sur une version précise (audit maintenance du 6/12).
// `https://esm.sh/@supabase/supabase-js@2` est « flottant » : à chaque déploiement d'une fonction, esm.sh sert la dernière 2.x du
// moment (le 6/12 : 2.120.0, alors que les pages étaient figées en 2.119.0). Deux fonctions déployées à des dates différentes
// pouvaient donc tourner sous des versions différentes, sans que le code ait changé. Même version que les pages (voir
// test_supabase_sdk_pinned.js), pour ne tester et ne comprendre qu'une seule version.
const fs = require('fs');
const path = require('path');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK   ' : 'FAIL ') + label); if (!cond) failures++; };

const fnDir = path.join(__dirname, 'supabase', 'functions');
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(ts|js|mjs)$/.test(e.name)) files.push(p);
  }
})(fnDir);

const hits = [];
for (const p of files) {
  const s = fs.readFileSync(p, 'utf8');
  for (const m of s.matchAll(/supabase-js@([0-9][0-9.]*)?([^\s'"`]*)/g)) hits.push({ file: path.relative(__dirname, p), version: m[1] || '' });
}
check('au moins 20 fonctions chargent le SDK Supabase (' + hits.length + ')', hits.length >= 20);
const floating = hits.filter(h => !/^\d+\.\d+\.\d+$/.test(h.version));
check('aucune fonction ne charge un SDK flottant (@2) : ' + (floating.map(h => h.file).join(', ') || 'ok'), floating.length === 0);
check('une seule version dans toutes les fonctions : ' + [...new Set(hits.map(h => h.version))].join(', '), new Set(hits.map(h => h.version)).size === 1);

// Même version que les pages.
const pageVersions = new Set();
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!['node_modules', '.git', '.claude', 'functions', 'vendor', '_archive'].includes(e.name)) walk(path.join(d, e.name)); continue; }
    if (!/\.(html|js|mjs)$/.test(e.name) || /^test[_-]/.test(e.name)) continue;
    for (const m of fs.readFileSync(path.join(d, e.name), 'utf8').matchAll(/supabase-js@(\d+\.\d+\.\d+)/g)) pageVersions.add(m[1]);
  }
})(__dirname);
check('même version que les pages (' + [...pageVersions].join(', ') + ')', pageVersions.size === 1 && hits.every(h => pageVersions.has(h.version)));

// Les autres imports distants restent figés (stripe, aws4fetch, pdf-lib) : une version exacte x.y.z.
const npmImports = [];
for (const p of files) for (const m of fs.readFileSync(p, 'utf8').matchAll(/from '(npm:[^']+)'/g)) npmImports.push(m[1]);
check('les imports npm: sont à version exacte : ' + (npmImports.filter(i => !/@\d+\.\d+\.\d+$/.test(i)).join(', ') || 'ok'), npmImports.every(i => /@\d+\.\d+\.\d+$/.test(i)));
process.exit(failures ? 1 : 0);
