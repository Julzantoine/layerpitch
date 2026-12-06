// Couleurs secondaires tirées du thème (03/12, retour de Jules-Antoine sur le thème Cramoisi) : texte atténué
// de la bio, cartes et bordures sur fond sombre, couleur des commandes (curseurs, barres, liens « Pack »),
// tête de lecture des couches, flèche de lecture visible. Même harnais JSDOM que test_night_mode_toggle.js.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

let failures = 0;
function check(label, cond) { console.log((cond ? 'OK   - ' : 'FAIL - ') + label); if (!cond) failures++; }

(async () => {
  const i18nSrc = fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf-8');
  const playerSrc = fs.readFileSync(path.join(__dirname, 'player.js'), 'utf-8').replace(/<\/script/gi, '<\\/script');
  const dom = new JSDOM(`<!DOCTYPE html><html><body>
  <input type="checkbox" id="contrastToggle"><input type="checkbox" id="nightModeToggle">
  <script>${i18nSrc}</script><script>${playerSrc}</script></body></html>`, {
    url: 'http://localhost/test.html', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(win) {
      function FakeAudioContext() { this.destination = {}; }
      win.AudioContext = FakeAudioContext;
      win.ResizeObserver = win.ResizeObserver || function () { return { observe() {}, disconnect() {} }; };
    }
  });
  const { window } = dom;
  await new Promise(r => setTimeout(r, 50));
  const Core = window.LayerPlayerCore;
  const f = Core.themeDerivedColorVars;
  check('themeDerivedColorVars exporté', typeof f === 'function');

  // Jamais de color-mix() : les formes d'onde (canvas) relisent ces variables et l'ignoreraient.
  const crimson = f('#1A0A0A', '#D9B8B8', '#E63946');
  check('aucune valeur en color-mix (canvas)', Object.values(crimson).every(v => !/color-mix/.test(v)));
  check('Cramoisi : texte atténué tiré du contenu', crimson['--text-dim'] === 'rgba(217, 184, 184, 0.7)');
  check('Cramoisi : cartes sombres (plus de blanc)', /^#[0-9a-f]{6}$/.test(crimson['--bg-card']) && crimson['--bg-card'] !== '#ffffff');
  check('Cramoisi : bordure tirée du fond', /^#[0-9a-f]{6}$/.test(crimson['--border']));
  check('Cramoisi : commandes = couleur des titres', crimson['--accent'] === '#E63946');

  const def = f('#f5f6f8', '#24262b', '#24262b');
  check('thème clair par défaut : cartes et bordures inchangées', !('--bg-card' in def) && !('--border' in def));
  check('titre neutre : bleu du site gardé', !('--accent' in def));
  check('couleur des commandes réglée : prioritaire', f('#1A0A0A', '#D9B8B8', '#E63946', '#00ff00')['--accent'] === '#00ff00');

  // La page entière : applyVisualModes pose bien ces variables, et le mode nuit / contraste passent toujours par-dessus.
  Core.setupContrastToggle('contrastToggle', '#1A0A0A', '#D9B8B8', '#E63946');
  const root = window.document.documentElement;
  check('page : --accent posé', root.style.getPropertyValue('--accent') === '#E63946');
  check('page : --text-dim posé', root.style.getPropertyValue('--text-dim') === 'rgba(217, 184, 184, 0.7)');
  const ct = window.document.getElementById('contrastToggle');
  ct.checked = true; ct.dispatchEvent(new window.Event('change'));
  check('contraste renforcé l’emporte toujours', root.style.getPropertyValue('--text-dim') === '#1a1a1a');

  const css = fs.readFileSync(path.join(__dirname, 'player.css'), 'utf-8');
  check('flèche de lecture peinte avec la couleur du bouton', /\.play-btn svg \{[^}]*fill: currentColor/.test(css));
  check('tête de lecture des couches stylée', /\.vert-wave-head \{/.test(css));
  const reel = fs.readFileSync(path.join(__dirname, 'reel.js'), 'utf-8');
  check('réglage par bloc : couleurs secondaires recalculées', /reelApplyBlockColorVars/.test(reel));
  const bs = fs.readFileSync(path.join(__dirname, 'layerpitch-backstage.html'), 'utf-8');
  check('Backstage : réglage « Couleur des commandes »', /id="appThemeAccentColor"/.test(bs) && /handleThemeFieldChange\('accentColor'/.test(bs));

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
