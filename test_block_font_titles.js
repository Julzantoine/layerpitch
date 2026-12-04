// Police d'un bloc (03/12, retour de Jules-Antoine : « j'ai changé la police de mon titre mais ça ne marche pas »).
// Le réglage « Police » de « Apparence de ce bloc » doit s'appliquer à TOUT le texte du bloc, titres compris
// (.header-title a sa propre police dans reel.css, que --font-body n'atteint pas). « Personnaliser par élément »
// passe après et l'emporte. Une police posée seulement par élément doit être chargée sur la page publique.
const { JSDOM } = require('jsdom');
const { render } = require('./test_reel_snapshots.js');

let failures = 0;
function check(label, ok) { console.log((ok ? 'OK   - ' : 'FAIL - ') + label); if (!ok) failures++; }
const frag = html => new JSDOM(`<div>${html}</div>`).window.document;

const profile = plan => ({ title: 'Julzantoine', subtitle: 'Games-Films-Docs Composer', effectivePlan: plan, theme: { font: 'default' } });
const customFonts = [{ id: 'f1', name: 'iknowaghost', file: 'c/f1.ttf' }, { id: 'f2', name: 'Autre', file: 'c/f2.ttf' }];
const reel = (plan, header) => ({ id: 'a', label: 'A', lang: 'fr', blocks: [Object.assign({ id: 'h', type: 'header' }, header)], trackIds: [], profile: profile(plan) });

(async () => {
  // 1. Police du bloc seule : titre ET sous-titre la prennent.
  let out = await render(reel('starter', { appearance: { font: 'custom:f1' } }), { customFonts });
  let d = frag(out.blocks);
  check('police du bloc -> titre', /iknowaghost/.test(d.querySelector('.header-title').style.fontFamily));
  check('police du bloc -> sous-titre', /iknowaghost/.test(d.querySelector('.header-subtitle').style.fontFamily));

  // 2. Palier Free : aucun réglage par bloc.
  out = await render(reel('free', { appearance: { font: 'custom:f1' } }), { customFonts });
  d = frag(out.blocks);
  check('palier Free : titre inchangé', !d.querySelector('.header-title').style.fontFamily);

  // 3. Une police par élément sur le titre l'emporte ; le sous-titre garde celle du bloc.
  out = await render(reel('pro', { appearance: { font: 'custom:f1' }, elementAppearance: { title: { font: 'custom:f2' } } }), { customFonts });
  d = frag(out.blocks);
  check('par élément l\'emporte sur le titre', /Autre/.test(d.querySelector('.header-title').style.fontFamily));
  check('sous-titre garde la police du bloc', /iknowaghost/.test(d.querySelector('.header-subtitle').style.fontFamily));

  // 4. « Par défaut » par élément (couleur seule réglée) ne retire pas la police du bloc.
  out = await render(reel('pro', { appearance: { font: 'custom:f1' }, elementAppearance: { title: { color: '#00ff00', font: 'default' } } }), { customFonts });
  d = frag(out.blocks);
  check('élément « Par défaut » garde la police du bloc', /iknowaghost/.test(d.querySelector('.header-title').style.fontFamily));

  // 5. Police posée seulement par élément : le fichier est bien chargé.
  out = await render(reel('pro', { elementAppearance: { title: { font: 'custom:f2' } } }), { customFonts });
  check('police par élément seule : fichier chargé', /f2\.ttf/.test(out.head));

  // 6. Taille par élément (03/12) : % de la taille normale ; 100 % ou rien = inchangé ; bornée 50-300 %.
  {
    const fs = require('fs');
    const win = new JSDOM(`<!DOCTYPE html><html><head><style>.header-title{font-size:40px}.header-subtitle{font-size:11px}</style></head><body>
      <div id="c"><div class="header"><div class="header-title">T</div><div class="header-subtitle">S</div></div></div></body></html>`, { runScripts: 'outside-only' }).window;
    win.eval(fs.readFileSync(require('path').join(__dirname, 'src/reel/30-themes-et-apparence.js'), 'utf-8').replace(/^const /gm, 'var ').replace(/^let /gm, 'var '));
    const c = win.document.getElementById('c');
    win.applyElementAppearance(c, { type: 'header', elementAppearance: { title: { size: 150 }, subtitle: { color: '#ffffff' } } }, 'pro', []);
    check('taille 150 % sur le titre (40 px -> 60 px)', c.querySelector('.header-title').style.fontSize === '60px');
    check('sans taille : sous-titre inchangé', !c.querySelector('.header-subtitle').style.fontSize);
    win.applyElementAppearance(c, { type: 'header', elementAppearance: { subtitle: { size: 1000 } } }, 'pro', []);
    check('taille bornée à 300 % (11 px -> 33 px)', c.querySelector('.header-subtitle').style.fontSize === '33px');
    win.applyElementAppearance(c, { type: 'header', elementAppearance: { title: { size: 150 } } }, 'pro', []);
    check('réappliquer ne cumule pas (toujours 60 px)', c.querySelector('.header-title').style.fontSize === '60px');
    const c2 = win.document.createElement('div'); c2.innerHTML = '<div class="header-title">T</div>'; win.document.body.appendChild(c2);
    win.applyElementAppearance(c2, { type: 'header', elementAppearance: { title: { size: 150 } } }, 'starter', []);
    check('palier Starter : taille non appliquée', !c2.querySelector('.header-title').style.fontSize);
  }

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
