// Image de fond d'un bloc (7/12) : cocher « Personnaliser » ne recopie plus l'image générale (elle se redessinait dans le
// rectangle du bloc, en voile sombre) ; décocher abandonne aussi le fichier choisi mais pas encore publié.
const { loadBackstage } = require('./scripts/test-harness.js');

let failures = 0;
function check(label, cond) { console.log((cond ? 'OK   ' : 'FAIL ') + label); if (!cond) failures++; }

(async () => {
  const dom = await loadBackstage();
  const w = dom.window;
  const run = code => w.eval(code);
  run("profile.theme = Object.assign({}, DEFAULT_THEME, { bgImage: 'cmp1/theme-bg-main.jpg' })");
  run("var testBlock = { id: 'b1', type: 'tracks' }; var testHost = document.createElement('div'); renderBlockAppearanceFields(testHost, testBlock)");
  const toggle = checked => {
    const cb = run('testHost').querySelector('[data-role="toggle"][data-field="bgImage"]');
    cb.checked = checked;
    cb.dispatchEvent(new w.Event('change'));
  };

  toggle(true);
  check('case cochée : le bloc ne reprend pas l\'image générale', run('testBlock.appearance.bgImage') === null);
  check('case cochée : elle reste cochée et propose de choisir un fichier',
    run('testHost').querySelector('[data-role="toggle"][data-field="bgImage"]').checked && !!run('testHost').querySelector('[data-role="imageCtrl"]'));

  run("testBlock._pending_bgImage = new File([new Uint8Array([1])], 'neuve.png', { type: 'image/png' })");
  toggle(false);
  check('case décochée : plus de réglage sur le bloc', run('testBlock.appearance') === undefined);
  check('case décochée : fichier en attente abandonné', !run('testBlock._pending_bgImage'));

  run("testBlock.appearance = { bgImage: 'cmp1/theme-bg-main.jpg' }; renderBlockAppearanceFields(testHost, testBlock)");
  toggle(false);
  check('bloc déjà touché : décocher retire l\'image', run('testBlock.appearance') === undefined);
  check('l\'image générale reste en place', run('profile.theme.bgImage') === 'cmp1/theme-bg-main.jpg');

  console.log(failures ? `\n${failures} ÉCHEC(S)` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
