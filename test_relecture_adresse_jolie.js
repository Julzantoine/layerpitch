const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

// Relecture d'un morceau (11/12, essai réel) : une fois l'adresse devenue /relecture/<nom>, le lecteur doit toujours être demandé à la
// racine du site (/player.js?v=…), pas à /relecture/player.js (introuvable : la page disait « lien plus actif »).
(async () => {
  const html = fs.readFileSync(path.join(__dirname, 'relecture.html'), 'utf-8');
  const dom = new JSDOM(html, { url: 'https://beta.layerpitch.com/relecture.html?s=x-y&__pretty=%2Frelecture%2Fx-y#k=abc', runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(html.match(/function assetUrl[\s\S]*?\n}\n/)[0]);
  w.history.replaceState(null, '', '/relecture/x-y#k=abc');
  const urls = ['player.js', 'api/tracks.js', 'api/sfx.js', 'player.css'].map(f => w.eval(`assetUrl(${JSON.stringify(f)})`));
  const v = (html.match(/layerpitch-i18n\.js\?v=(\d+)/) || [])[1];
  const ok = urls.every((u, i) => u === 'https://beta.layerpitch.com/' + ['player.js', 'api/tracks.js', 'api/sfx.js', 'player.css'][i] + '?v=' + v);
  console.log((ok ? 'OK  ' : 'FAIL') + ' - lecteur demandé à la racine, avec la version, même sous /relecture/<nom>');
  if (!ok) console.log(urls);
  process.exit(ok ? 0 : 1);
})();
