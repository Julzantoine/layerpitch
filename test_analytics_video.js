// test_analytics_video.js — 8/12 : suivi des vidéos d'AdReel, statistiques conservées quand Umami est bloqué, cartes
// « Pays » et « Vidéos » du Backstage. Extrait les vraies fonctions des fichiers servis.
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const fn = (src, name) => { const m = src.match(new RegExp(`function ${name}\\([^\\n]*(\\}\\n|\\n[\\s\\S]*?\\n\\}\\n)`)); if (!m) throw new Error(name + ' introuvable'); return m[0]; };
let failures = 0;
const check = (label, ok) => { console.log((ok ? 'OK  ' : 'FAIL') + ' - ' + label); if (!ok) failures++; };

// ---- Sans Umami (bloqueur), les deux trackPublicEvent écrivent quand même dans nos statistiques ----
for (const file of ['public-page.js', 'player.js']) {
  const logged = [];
  const sandbox = { window: { __lpTrackContext: { type: 'adreel', id: 'r1', sessionId: 's1' }, LayerPitchAnalytics: { logAnalyticsEvent: (...a) => logged.push(a[3]) } }, captureMark() {}, lpDeviceType: () => 'desktop' };
  vm.createContext(sandbox);
  vm.runInContext(fn(read(file), 'trackPublicEvent') + 'this.t = trackPublicEvent;', sandbox);
  sandbox.t('social_click', {});
  check(`${file} : événement enregistré sans Umami`, logged[0] === 'social_click');
}

// ---- Vidéo : une seule « lecture » par visite, secondes réellement lues ----
{
  const events = [], listeners = {};
  let now = 0;
  const sandbox = { trackPublicEvent: (n, d) => events.push([n, d]), performance: { now: () => now * 1000 }, setInterval: () => 1, clearInterval() {}, window: { addEventListener() {} } };
  vm.createContext(sandbox);
  const src = read('reel.js');
  vm.runInContext(fn(src, 'reelVideoKey') + fn(src, 'reelTrackVideo') + 'this.t = reelTrackVideo;', sandbox);
  const video = { duration: 90, addEventListener: (n, f) => { listeners[n] = f; } };
  sandbox.t(video, { title: 'Demo' });
  listeners.playing(); now = 12; listeners.pause();
  listeners.playing(); now = 20; listeners.ended();
  listeners.pause();
  check('une seule video_play', events.filter(e => e[0] === 'video_play').length === 1);
  const watched = events.filter(e => e[0] === 'video_watch').map(e => e[1].seconds);
  check('secondes lues : 12 puis 8', watched.join() === '12,8');
}

// ---- Cartes du Backstage ----
{
  const src = read('layerpitch-backstage.html');
  const sandbox = { tr: (k, v) => k + (v ? JSON.stringify(v) : ''), escapeHtml: s => String(s).replace(/</g, '&lt;'), currentLang: () => 'fr', Intl, analyticsDuration: s => s + ' s' };
  vm.createContext(sandbox);
  vm.runInContext(fn(src, 'analyticsCountryName') + fn(src, 'analyticsExtrasCards') + 'this.t = analyticsExtrasCards;', sandbox);
  const html = sandbox.t({ countries: [{ country: 'GB', visits: 2 }, { country: null, visits: 1 }], videos: [{ video: '<Demo>', visits: 1, avgSeconds: 20 }] });
  check('pays en toutes lettres', html.includes('Royaume-Uni') && html.includes('analyticsUnknownCountry'));
  check('titre de vidéo échappé', html.includes('&lt;Demo>') && !html.includes('<Demo>'));
  check('rien pour un compte non admin', sandbox.t(undefined) === '');
}
process.exit(failures ? 1 : 0);
