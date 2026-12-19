// Régénère les images d'aperçu de l'accueil (1200 × 630) avec le contenu dans le carré central
// (630 px de large), pour que LinkedIn ne le coupe pas dans ses petites vignettes carrées.
// Usage : node scripts/gen-og-accueil.js   (nécessite Google Chrome)
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const logo = fs.readFileSync(path.join(root, 'images/logo-nuit.svg'), 'utf8');
const font = 'file://' + path.join(root, 'nouvelle-landing/fonts/inter-latin-3b51f6f1.woff2');
const langs = {
  fr: { out: 'og-accueil-parcours-fr-2.png', l1: 'Pitchez. Collaborez.', l2: 'Implémentez. Vendez.', b: 'Musique de jeu vidéo :', t: ' de la prise de contact à la vente de l’OST, en un seul lien' },
  en: { out: 'og-accueil-parcours-en-3.png', l1: 'Pitch. Collaborate.', l2: 'Implement. Sell.', b: 'Game music:', t: ' from first contact to selling the OST, in one single link' },
};
for (const k of Object.keys(langs)) {
  const L = langs[k];
  const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:I;src:url(${font});font-weight:100 900}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;font-family:I,sans-serif;color:#fff;position:relative;
background:radial-gradient(ellipse 520px 380px at 80% 82%,#1e4f82 0%,#0d1b2e 55%,#0a111b 100%)}
.bar{position:absolute;height:42px;border-radius:21px}
.col{position:absolute;left:285px;width:630px;top:0;height:630px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.logo{width:330px;margin-bottom:26px}.logo svg{width:100%;height:auto;display:block}
h1{font-weight:800;font-size:55px;line-height:1.08;letter-spacing:-1.2px}
h1 .l2{text-shadow:2px 2px 0 #0a111b,4px 4px 0 #55c7e0,6px 6px 0 #2f80c0}
p{margin-top:30px;font-size:25px;line-height:1.35;color:#a9b8cc;font-weight:500}p b{color:#fff;font-weight:700}
.url{margin-top:22px;font-size:23px;font-weight:600;color:#7fb5f0}
</style>
<div class="bar" style="right:0;top:222px;width:140px;background:#e1f1fd"></div>
<div class="bar" style="right:0;top:292px;width:210px;background:#55c7e0"></div>
<div class="bar" style="right:0;top:362px;width:110px;background:#2f80c0"></div>
<div class="col"><div class="logo">${logo}</div>
<h1>${L.l1}<br><span class="l2">${L.l2}</span></h1>
<p><b>${L.b}</b>${L.t}</p><div class="url">layerpitch.com</div></div>`;
  const tmp = path.join(os.tmpdir(), 'og-' + k + '.html');
  fs.writeFileSync(tmp, html);
  execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=1200,630', '--virtual-time-budget=3000', '--screenshot=' + path.join(root, 'nouvelle-landing/assets', L.out), 'file://' + tmp], { stdio: 'ignore' });
  console.log('écrit', L.out);
}
