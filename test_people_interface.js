// Lot 5 (17/12) : layerpitch-people.js — fenêtre « Comment tu t'appelles ? », avatar, repli sans adresse.
const fs = require('fs');
const { JSDOM } = require('jsdom');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const tick = () => new Promise(r => setTimeout(r, 30));

async function page(url, stored) {
  const dom = new JSDOM('<!doctype html><html lang="fr"><body></body></html>', { url, runScripts: 'outside-only' });
  const w = dom.window, saves = [];
  w.LayerPitchAuth = { getSession: async () => ({ session: { user: { id: 'u1' } } }), onAuthStateChange: () => {} };
  w.LayerPitchSupabaseClient = { getClient: () => ({ rpc: async (name, p) => {
    if (name === 'get_my_identity') return { data: stored, error: null };
    saves.push(p); stored = { name: p.p_name, role: p.p_role }; return { data: stored, error: null };
  } }) };
  w.eval(fs.readFileSync('layerpitch-i18n.js', 'utf8'));
  w.eval(fs.readFileSync('layerpitch-people.js', 'utf8'));
  await tick();
  return { w, d: w.document, saves };
}

(async () => {
  let p = await page('https://x.test/projet.html', { name: null, role: null });
  const P = p.w.LayerPitchPeople;
  check('sans nom : « Un membre », initiales « ? »', P.label(null) === 'Un membre' && P.initials('') === '?');
  check('initiales : prénom seul, ou prénom et nom', P.initials('alexandre') === 'A' && P.initials('Jean-Marc de Villiers') === 'JV');
  check('avatar : note, manette, ou initiales seules', /lp-i-music/.test(P.avatar('A', 'composer')) && /lp-i-gamepad-2/.test(P.avatar('A', 'studio')) && !/lp-i-/.test(P.avatar('A', null)));
  check('avatar : un nom ne peut pas injecter de HTML', !/<img/.test(P.avatar('<img src=x onerror=1>', null)));
  check('la fenêtre s\'ouvre à un compte sans nom', !!p.d.querySelector('.lp-who-back'));
  const form = p.d.querySelector('.lp-who-back form'), input = p.d.getElementById('lpWhoName');
  const submit = async () => { form.dispatchEvent(new p.w.Event('submit', { cancelable: true })); await tick(); };
  await submit();
  check('nom vide : rien n\'est envoyé', p.saves.length === 0);
  input.value = 'a@b.fr'; await submit();
  check('adresse refusée comme nom', p.saves.length === 0);
  const radio = p.d.querySelector('input[value=studio]');
  radio.click(); radio.click();
  check('un second clic retire la réponse', !radio.checked);
  radio.click(); input.value = ' Alexandre '; await submit();
  check('enregistrement puis fermeture', p.saves.length === 1 && p.saves[0].p_name === 'Alexandre' && p.saves[0].p_role === 'studio' && !p.d.querySelector('.lp-who-back'));

  p = await page('https://x.test/projet.html', { name: null, role: null });
  p.d.querySelector('[data-who-later]').click(); await tick();
  check('« Plus tard » ferme sans rien enregistrer', !p.d.querySelector('.lp-who-back') && p.saves.length === 0);
  p = await page('https://x.test/projet.html', { name: 'Déjà', role: null });
  check('compte avec un nom : pas de fenêtre', !p.d.querySelector('.lp-who-back'));
  p = await page('https://x.test/projet.html?tuto=1', { name: null, role: null });
  check('tutoriel : jamais de fenêtre', !p.d.querySelector('.lp-who-back'));

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon');
  process.exit(failures ? 1 : 0);
})();
