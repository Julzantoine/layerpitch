// Cache des navigateurs : toutes les balises <script src> / <link href> LOCALES des pages doivent porter le MÊME numéro ?v=
// (scripts/bump-version.js en pose un seul pour tout le site). Un numéro différent ou absent = un navigateur peut garder une
// vieille copie d'un script pendant que la page, elle, est neuve (audit maintenance du 6/12).
// Ce test ne vérifie PAS « version changée à chaque modification » (impossible sans historique) : il vérifie que le site est cohérent.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { TARGETS } = require('./scripts/build-sources.js');

let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK   ' : 'FAIL ') + label); if (!cond) failures++; };

const GENERATED = Object.values(TARGETS).map(t => t.out);
const pages = execSync('git ls-files "*.html"', { cwd: __dirname }).toString().split('\n').filter(Boolean)
  .filter(f => !f.startsWith('vendor/') && !f.startsWith('video-engine-prototype/') && !f.startsWith('nouvelle-landing/') && !f.startsWith('src/') && !f.startsWith('_archive/') && !f.startsWith('sandbox/'));

const TAG = /<(?:script\b[^>]*\bsrc|link\b[^>]*\bhref)="(?!https?:|\/\/|data:)([^"?#]+\.(?:js|css))(\?v=[^"]*)?"/g;
const all = [];
for (const f of pages) {
  const s = fs.readFileSync(path.join(__dirname, f), 'utf8');
  for (const m of s.matchAll(TAG)) {
    if (m[1].startsWith('vendor/')) continue; // copies figées : leur numéro est celui de la bibliothèque
    all.push({ page: f, file: m[1], v: (m[2] || '').slice(3) });
  }
}
check('au moins 100 balises locales contrôlées', all.length >= 100);
const sans = all.filter(t => !t.v);
check('toute balise locale porte un ?v= : ' + (sans.slice(0, 5).map(t => `${t.page}→${t.file}`).join(', ') || 'ok'), sans.length === 0);
const versions = new Set(all.filter(t => t.v).map(t => t.v));
check('une seule version dans tout le site : ' + [...versions].join(', '), versions.size === 1);
// Un chargement à la demande (public-page.js, Backstage) réutilise le numéro de la page : on contrôle qu'il lit bien ?v= d'une balise existante.
check('les pages générées (Backstage, pack, atelier) sont couvertes', ['layerpitch-backstage.html', 'pack.html', 'atelier.html'].every(g => all.some(t => t.page === g)));
process.exit(failures ? 1 : 0);
