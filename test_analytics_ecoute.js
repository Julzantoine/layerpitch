// Statistiques d'écoute réelles (03/12) : le compteur du lecteur (src/player/01) et la migration (agrégats SQL).
const fs = require('fs');
const vm = require('vm');
let failed = 0;
const check = (label, ok) => { console.log((ok ? 'OK  ' : 'FAIL') + ' - ' + label); if (!ok) failed++; };

const src = fs.readFileSync('src/player/01-contexte-audio-ios.js', 'utf8');
const code = src.slice(src.indexOf('const lpListenMeters'), src.indexOf('// captureExtra :'));
let t = 0, tick = null, hide = null; const sent = [];
const sandbox = {
  performance: { now: () => t * 1000 }, setInterval: f => { tick = f; return 1; }, clearInterval: () => { tick = null; },
  lpDeviceType: () => 'desktop', Math,
  window: { __lpTrackContext: { type: 'adreel', id: 'main', sessionId: 's' }, addEventListener: (n, f) => { hide = f; },
    LayerPitchAnalytics: { logAnalyticsEvent: (ty, id, sid, name, detail) => sent.push(detail) } },
};
vm.runInNewContext(code + '\nthis.make = createListenMeter;', sandbox);
const m = sandbox.make('A', () => 100);
const id = m.newPlay();
m.start(); t = 15; tick(); t = 20; m.stop();
check('tranches envoyées : 15 s puis 5 s', sent.map(d => d.seconds).join() === '15,5');
check('même playId et durée transmise', sent.every(d => d.playId === id && d.durationSec === 100));
t = 60; m.start(); t = 62; hide(); m.stop();
check('la pause n\'est pas comptée ; fermeture de page envoyée une seule fois', sent.length === 3 && sent[2].seconds === 2);
check('nouvelle lecture : nouvel identifiant', m.newPlay() !== id);
const loop = sandbox.make('B', () => null); loop.start(); t = 70; loop.stop();
check('morceau sans durée : pas de durationSec', !('durationSec' in sent[sent.length - 1]));
process.exit(failed ? 1 : 0);
