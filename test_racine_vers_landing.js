// Racine nue de beta.layerpitch.com -> landing ; liens partagés intacts.
const fs = require('fs'), vm = require('vm');
const script = fs.readFileSync(__dirname + '/layerpitch-racine.js', 'utf-8');
check0();
function check0() { if (!/layerpitch-racine\.js/.test(fs.readFileSync(__dirname + '/index.html', 'utf-8'))) { console.log('FAIL - index.html charge layerpitch-racine.js'); process.exit(1); } }
let failures = 0;
const check = (l, c) => { console.log((c ? 'OK  ' : 'FAIL') + ' - ' + l); if (!c) failures++; };
function go(host, pathname, search, hash) {
  let t = null;
  const location = { hostname: host, pathname, search: search || '', hash: hash || '', replace: u => { t = u; } };
  vm.runInNewContext(script, { location, URLSearchParams });
  return t;
}
const B = 'beta.layerpitch.com';
check('racine nue -> landing', go(B, '/') === 'https://www.layerpitch.com/');
check('/index.html nu -> landing', go(B, '/index.html') === 'https://www.layerpitch.com/');
check('?lang=en -> /en/', go(B, '/', '?lang=en') === 'https://www.layerpitch.com/en/?lang=en');
check('utm gardé', go(B, '/', '?utm_source=x') === 'https://www.layerpitch.com/?utm_source=x');
check('?adreel= intact', go(B, '/', '?adreel=abc') === null);
check('?u= intact', go(B, '/index.html', '?u=jean') === null);
check('?preview=1 intact', go(B, '/', '?preview=1') === null);
check('#k= intact', go(B, '/', '', '#k=abc') === null);
check('chemin joli réécrit intact', go(B, '/jean/') === null);
check('localhost intact', go('localhost', '/') === null);
process.exit(failures ? 1 : 0);
