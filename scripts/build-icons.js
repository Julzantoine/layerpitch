#!/usr/bin/env node
// scripts/build-icons.js — fabrique layerpitch-icons.css à partir des icônes Lucide hébergées chez nous (vendor/lucide/icons/).
//
//   npm run build   (cible « icons » de scripts/build-sources.js ; ou node scripts/build-icons.js seul)
//
// Lucide (https://lucide.dev, licence ISC ; une partie vient de Feather, licence MIT) : on ne garde que les icônes
// utilisées, copiées telles quelles depuis le paquet lucide-static (même version que vendor/lucide/VERSION), avec le
// fichier de licence vendor/lucide/LICENSE à côté (condition de la licence). Pour ajouter une icône : copier son .svg
// dans vendor/lucide/icons/, relancer ce script, puis npm run bump-version.
//
// Chaque icône devient une classe .lp-i-<nom> : un masque (mask-image) peint de la couleur du texte (currentColor),
// donc l'icône prend la couleur du bouton, au repos comme au survol, sans aucun script.
//   <span class="lp-i lp-i-star" aria-hidden="true"></span>
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'vendor', 'lucide', 'icons');
const out = path.join(root, 'layerpitch-icons.css');

function generate() {
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).sort();
  const version = fs.readFileSync(path.join(root, 'vendor', 'lucide', 'VERSION'), 'utf8').trim();
  let css = `/* layerpitch-icons.css — FABRIQUÉ par scripts/build-icons.js, ne pas modifier à la main.\n` +
    ` * Icônes Lucide ${version} (https://lucide.dev), hébergées chez nous : vendor/lucide/icons/.\n` +
    ` * Licence ISC (Lucide Icons and Contributors) et MIT pour les icônes issues de Feather (Cole Bemis) : vendor/lucide/LICENSE. */\n` +
    `.lp-i { display: inline-block; flex: none; width: 16px; height: 16px; vertical-align: -0.18em; background-color: currentColor;\n` +
    `  -webkit-mask: var(--lp-i) center / contain no-repeat; mask: var(--lp-i) center / contain no-repeat; }\n`;
  for (const f of files) {
    const name = f.replace(/\.svg$/, '');
    const svg = fs.readFileSync(path.join(dir, f), 'utf8')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\sclass="[^"]*"/, '')
      .replace(/\s+/g, ' ')
      .replace(/>\s+</g, '><')
      .trim();
    const uri = 'data:image/svg+xml,' + encodeURIComponent(svg).replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%3A/g, ':').replace(/%2F/g, '/').replace(/%22/g, "'");
    css += `.lp-i-${name} { --lp-i: url("${uri}"); }\n`;
  }
  return css;
}

if (require.main === module) { fs.writeFileSync(out, generate()); console.log('layerpitch-icons.css reconstruit.'); }
module.exports = { generate };
