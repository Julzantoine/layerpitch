// Bloc « Apparence du backstage » repliable : état mémorisé, ouvert par défaut, stockage bloqué toléré ; phrase d'intro retirée.
const fs = require('fs');
const vm = require('vm');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const js = fs.readFileSync(__dirname + '/src/backstage/15-selecteur-de-morceaux.js', 'utf-8');
const m = js.match(/\/\/ Bloc repliable \(clic[\s\S]*?\n\}\)\(\);\n/);
check('le code du bloc repliable existe', !!m);
function run(storage) {
  const handlers = {}; const attrs = {};
  const legend = { setAttribute: (k, v) => { attrs[k] = v; }, addEventListener: (t, f) => { handlers[t] = f; } };
  const host = { hidden: false };
  const document = { getElementById: id => id === 'backstageAppearanceLegend' ? legend : host };
  vm.runInNewContext(m[0], { document, localStorage: storage });
  return { handlers, attrs, host };
}
const mem = {}; const store = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; } };
let r = run(store);
check('ouvert par défaut', r.host.hidden === false && r.attrs['aria-expanded'] === 'true');
r.handlers.click();
check('clic : replié, mémorisé, aria-expanded=false', r.host.hidden === true && r.attrs['aria-expanded'] === 'false' && mem.layerpitch_backstage_appearance_collapsed === '1');
r = run(store);
check('rechargement : reste replié', r.host.hidden === true && r.attrs['aria-expanded'] === 'false');
let prevented = 0;
r.handlers.keydown({ key: 'Enter', preventDefault: () => prevented++ });
check('Entrée : déplie et mémorise', r.host.hidden === false && mem.layerpitch_backstage_appearance_collapsed === '0' && prevented === 1);
r.handlers.keydown({ key: ' ', preventDefault: () => prevented++ });
check('Espace : replie', r.host.hidden === true);
r.handlers.keydown({ key: 'a', preventDefault: () => prevented++ });
check('autre touche : rien', r.host.hidden === true && prevented === 2);
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
r = run(blocked); r.handlers.click();
check('stockage bloqué toléré', r.host.hidden === true);
const html = fs.readFileSync(__dirname + '/src/backstage/03-ecran-et-scripts.html', 'utf-8');
check('titre accessible (role, tabindex, aria-expanded)', /<legend id="backstageAppearanceLegend" role="button" tabindex="0" aria-expanded="true"/.test(html));
check('phrase d\'intro retirée (HTML + i18n)', !html.includes('data-i18n="introText"') && !/^\s*introText:/m.test(fs.readFileSync(__dirname + '/layerpitch-i18n.js', 'utf-8')));
process.exit(failures ? 1 : 0);
