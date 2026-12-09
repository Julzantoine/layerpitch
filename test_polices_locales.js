// Polices servies par LayerPitch lui-même (audit vie privée du 9/12, I5) : aucune page ne doit contacter Google Fonts
// (fonts.googleapis.com / fonts.gstatic.com reçoivent l'adresse IP du visiteur), et tout ce que les pages demandent doit exister.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const rd = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const exists = f => fs.existsSync(path.join(__dirname, f));
const slug = f => f.toLowerCase().replace(/[^a-z0-9]+/g, '-');

// 1. Plus aucun appel à Google Fonts (pages, styles, scripts servis ; hors l'outil de téléchargement et ce test)
const tracked = execSync('git ls-files "*.html" "*.css" "*.js" "*.mjs"', { cwd: __dirname }).toString().split('\n').filter(Boolean)
  .filter(f => !f.startsWith('scripts/') && !f.startsWith('supabase/') && !/^test[_-]/.test(f) && !f.startsWith('node_modules/'));
const offenders = tracked.filter(f => /fonts\.(googleapis|gstatic)\.com/.test(rd(f)));
check('aucune page, feuille de style ni script ne contacte Google Fonts (' + (offenders.join(', ') || 'ok') + ')', offenders.length === 0);

// 2. Les feuilles de polices existent, et chaque fichier .woff2 qu'elles nomment aussi
const FAM = ['Inter', 'Space Grotesk', 'JetBrains Mono', 'Caveat', 'Poppins', 'Sora', 'Manrope', 'Playfair Display', 'Fraunces', 'DM Serif Display', 'Spectral', 'Zilla Slab', 'IBM Plex Mono'];
const dir = 'vendor/fonts/google/';
for (const f of FAM) {
  check(f + ' : feuille, fichiers et texte de licence présents', exists(dir + slug(f) + '.css') && exists(dir + 'licences/' + slug(f) + '-OFL.txt')
    && [...rd(dir + slug(f) + '.css').matchAll(/url\('([^']+)'\)/g)].every(m => exists(dir + m[1])) && /@font-face/.test(rd(dir + slug(f) + '.css')));
}
const ui = rd(dir + 'ui.css'), presets = rd(dir + 'presets.css');
check('ui.css : les 4 polices de l\'interface', ['Inter', 'Space Grotesk', 'JetBrains Mono', 'Caveat'].every(f => ui.includes("font-family: '" + f + "'")));
check('presets.css : toutes les polices du sélecteur des compositeurs', rd('src/backstage/14a-suivi-onglets-themes.js').match(/GOOGLE_FONTS_PRESET = \[([^\]]*)\]/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1)).every(f => presets.includes("font-family: '" + f + "'")));
check('presets.css : les polices des vitrines de Projet', rd('projet.html').match(/VITRINE_FONTS = \[([^\]]*)\]/)[1].match(/google:([^']+)/g).map(s => s.slice(7)).every(f => presets.includes("font-family: '" + f + "'")));
check('LISEZMOI des polices : mentions de licence présentes', /SIL Open Font License/.test(rd(dir + 'LISEZMOI.md')) && FAM.every(f => rd(dir + 'LISEZMOI.md').includes(f)));

// 3. Les pages qui lient la feuille locale la trouvent (chemin relatif à la page)
const missing = [];
for (const f of tracked.filter(x => /\.(html|css)$/.test(x) && !x.startsWith('src/'))) { // src/ : morceaux des pages fabriquées, vérifiés dans la page fabriquée
  for (const m of rd(f).matchAll(/(?:href="|@import url\(')([^"')?]*vendor\/fonts\/google\/[^"')?]+|[^"')?]*\bfonts\/ui\.css)/g)) {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1].replace(/^\//, '')));
    if (!exists(m[1].startsWith('/') ? m[1].slice(1) : target)) missing.push(f + ' -> ' + m[1]);
  }
}
check('toutes les feuilles de polices demandées par les pages existent (' + (missing.join(', ') || 'ok') + ')', missing.length === 0);

// 4. Landing (racine Cloudflare Pages séparée) : sa propre copie des polices de l'interface
const l = 'nouvelle-landing/fonts/';
check('landing : feuille, fichiers et licences des 4 polices', exists(l + 'ui.css') && [...rd(l + 'ui.css').matchAll(/url\('([^']+)'\)/g)].every(m => exists(l + m[1]))
  && ['Inter', 'Space Grotesk', 'JetBrains Mono', 'Caveat'].every(f => exists(l + 'licences/' + slug(f) + '-OFL.txt')));
const pagesLanding = tracked.filter(f => f.startsWith('nouvelle-landing/') && f.endsWith('.html') && !/googleff/.test(f));
check('landing : chaque page charge les polices locales (directement ou par site.css)', pagesLanding.every(f => /fonts\/ui\.css/.test(rd(f)) || (/site\.css/.test(rd(f)) && /fonts\/ui\.css/.test(rd('nouvelle-landing/site.css')))));
console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
process.exit(failures ? 1 : 0);
