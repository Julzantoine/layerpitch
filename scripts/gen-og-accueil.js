// Régénère l'image d'aperçu de l'accueil (1200 × 630, la même pour le français et l'anglais) :
// le logo seul, grand, au centre — la partie carrée que LinkedIn garde dans ses petites vignettes.
// Usage : node scripts/gen-og-accueil.js   (nécessite Google Chrome)
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const logo = fs.readFileSync(path.join(root, 'images/logo-nuit.svg'), 'utf8');
const OUT = 'og-accueil-logo.png';
const html = `<!doctype html><meta charset="utf-8"><style>
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;position:relative;
background:radial-gradient(ellipse 560px 400px at 50% 50%,#1b4673 0%,#0d1b2e 60%,#0a111b 100%)}
.logo{position:absolute;left:290px;width:620px;top:50%;transform:translateY(-50%)}
.logo svg{width:100%;height:auto;display:block}
</style><div class="logo">${logo}</div>`;
const tmp = path.join(os.tmpdir(), 'og-logo.html');
fs.writeFileSync(tmp, html);
execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=1200,630', '--screenshot=' + path.join(root, 'nouvelle-landing/assets', OUT), 'file://' + tmp], { stdio: 'ignore' });
console.log('écrit', OUT);
