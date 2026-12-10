#!/usr/bin/env node
// scripts/fetch-local-fonts.js — télécharge UNE FOIS les polices Google utilisées par LayerPitch et les range dans le dépôt
// (audit vie privée du 9/12, I5 : plus aucune page ne contacte fonts.googleapis.com / fonts.gstatic.com, donc plus d'adresse IP
// de visiteur envoyée à Google). Licence : toutes ces polices sont sous SIL Open Font License 1.1, qui autorise de les servir soi-même ;
// les textes de licence sont copiés à côté (vendor/fonts/google/licences/) et listés dans vendor/fonts/google/LISEZMOI.md.
//
//   node scripts/fetch-local-fonts.js        (nécessite Internet ; à relancer seulement pour AJOUTER une famille ou un graisse)
//
// Sous-ensembles gardés : latin et latin-ext (français, anglais, langues d'Europe de l'Ouest et centrale). Les autres écritures
// (cyrillique, grec, vietnamien...) retombent sur la police du système.
// Produit : vendor/fonts/google/<famille>.css (une feuille par famille), ui.css (les 4 polices de l'interface), presets.css (les 12
// polices du sélecteur des compositeurs), les .woff2, et une copie des 4 polices de l'interface pour la landing (nouvelle-landing/fonts/).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const OUT = path.join(root, 'vendor/fonts/google');
const LANDING = path.join(root, 'nouvelle-landing/fonts');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const SUBSETS = ['latin', 'latin-ext'];
// famille -> graisses demandées (celles que les pages demandaient déjà à Google) ; dossier dans google/fonts pour la licence
const FAMILIES = {
  'Inter': { w: '400;500;600;700', dir: 'inter' },
  'Space Grotesk': { w: '400;500;600;700', dir: 'spacegrotesk' },
  'JetBrains Mono': { w: '400;500;600;700', dir: 'jetbrainsmono' },
  'Caveat': { w: '700', dir: 'caveat' },
  'Poppins': { w: '400;500;600;700', dir: 'poppins' },
  'Sora': { w: '400;500;600;700', dir: 'sora' },
  'Manrope': { w: '400;500;600;700', dir: 'manrope' },
  'Playfair Display': { w: '400;500;600;700', dir: 'playfairdisplay' },
  'Fraunces': { w: '400;500;600;700', dir: 'fraunces' },
  'DM Serif Display': { w: '400', dir: 'dmserifdisplay' },
  'Spectral': { w: '400;500;600;700', dir: 'spectral' },
  'Zilla Slab': { w: '400;500;600;700', dir: 'zillaslab' },
  'IBM Plex Mono': { w: '400;500;600;700', dir: 'ibmplexmono' },
};
const UI = ['Inter', 'Space Grotesk', 'JetBrains Mono', 'Caveat'];
const PRESETS = ['Inter', 'Space Grotesk', 'Poppins', 'Sora', 'Manrope', 'Playfair Display', 'Fraunces', 'DM Serif Display', 'Spectral', 'Zilla Slab', 'IBM Plex Mono', 'JetBrains Mono'];
const slug = f => f.toLowerCase().replace(/[^a-z0-9]+/g, '-');

(async () => {
  fs.mkdirSync(path.join(OUT, 'licences'), { recursive: true });
  const get = async (u, text) => { const r = await fetch(u, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error(r.status + ' ' + u); return text ? r.text() : Buffer.from(await r.arrayBuffer()); };
  const cssOf = {};
  const copyright = [];
  for (const [fam, cfg] of Object.entries(FAMILIES)) {
    const css = await get('https://fonts.googleapis.com/css2?family=' + fam.replace(/ /g, '+') + ':wght@' + cfg.w + '&display=swap', true);
    let out = '';
    for (const m of css.matchAll(/\/\* ([\w-]+) \*\/\s*@font-face\s*\{([^}]*)\}/g)) {
      const [, sub, body] = m;
      if (!SUBSETS.includes(sub)) continue;
      const url = body.match(/url\((https:\/\/[^)]+)\)/)[1];
      const buf = await get(url);
      const file = slug(fam) + '-' + sub + '-' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8) + '.woff2'; // même contenu = même fichier (polices à axe variable)
      fs.writeFileSync(path.join(OUT, file), buf);
      out += '@font-face {' + body.replace(/url\([^)]+\)/, "url('" + file + "')").replace(/\n\s*/g, ' ').replace(/\s+$/, ' ') + '}\n';
    }
    cssOf[fam] = out;
    fs.writeFileSync(path.join(OUT, slug(fam) + '.css'), '/* ' + fam + ' : SIL Open Font License 1.1 — voir licences/' + slug(fam) + '-OFL.txt */\n' + out);
    const ofl = await get('https://raw.githubusercontent.com/google/fonts/main/ofl/' + cfg.dir + '/OFL.txt', true);
    fs.writeFileSync(path.join(OUT, 'licences', slug(fam) + '-OFL.txt'), ofl);
    copyright.push('- ' + fam + ' : ' + ofl.split('\n')[0].trim());
  }
  const bundle = (names, banner) => '/* ' + banner + ' (polices servies par LayerPitch lui-même ; licences : voir licences/) */\n' + names.map(n => cssOf[n]).join('');
  fs.writeFileSync(path.join(OUT, 'ui.css'), bundle(UI, 'Polices de l\'interface'));
  fs.writeFileSync(path.join(OUT, 'presets.css'), bundle(PRESETS, 'Polices proposées aux compositeurs'));
  fs.writeFileSync(path.join(OUT, 'LISEZMOI.md'), '# Polices servies par LayerPitch\n\nPolices Google téléchargées une fois par `node scripts/fetch-local-fonts.js` (aucune page ne contacte Google : audit vie privée du 9/12, I5).\nToutes sont sous **SIL Open Font License 1.1** (texte complet dans `licences/`), qui autorise de les redistribuer à condition de garder ces mentions :\n\n' + copyright.join('\n') + '\n\nTrois d\'entre elles ont un « nom réservé » (Playfair Display, IBM Plex / « Plex », DM Serif Display / « Source ») : les fichiers sont servis tels que Google les produit (sous-ensembles latin et latin-ext), sans modification de nos mains.\nPour ajouter une police : l\'ajouter dans FAMILIES de ce script, relancer, puis `npm run bump-version`.\n');
  // Copie pour la landing (racine Cloudflare Pages séparée) : seulement les polices de l'interface
  fs.mkdirSync(path.join(LANDING, 'licences'), { recursive: true });
  const ui = bundle(UI, 'Polices du site');
  fs.writeFileSync(path.join(LANDING, 'ui.css'), ui);
  for (const f of new Set([...ui.matchAll(/url\('([^']+)'\)/g)].map(m => m[1]))) fs.copyFileSync(path.join(OUT, f), path.join(LANDING, f));
  for (const n of UI) fs.copyFileSync(path.join(OUT, 'licences', slug(n) + '-OFL.txt'), path.join(LANDING, 'licences', slug(n) + '-OFL.txt'));
  console.log('Polices écrites dans vendor/fonts/google/ et nouvelle-landing/fonts/');
})().catch(e => { console.error(e); process.exit(1); });
