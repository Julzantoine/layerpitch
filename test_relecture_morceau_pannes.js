const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

// Relecture d'un morceau : une PANNE (réseau, serveur, morceau illisible) ne doit plus se faire passer pour « lien plus actif » (11/12,
// essai réel : le message ne disait pas la vraie cause). Un lien refusé (null) garde, lui, « plus actif ».
(async () => {
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf-8').replace(/<\/script/gi, '<\\/script');
  let html = fs.readFileSync(path.join(__dirname, 'relecture.html'), 'utf-8');
  html = html.replace(/<script src="https:[^>]*><\/script>/g, '').replace(/<script src="api\/supabase-client\.js[^>]*><\/script>/, '')
    .replace(/<script src="([^"?]+)(\?v=[^"]*)?"><\/script>/g, (m, f) => `<script>${read(f)}</script>`);
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const run = async (rpcImpl, getTrack) => {
    const dom = new JSDOM(html, { url: 'http://localhost/relecture.html?s=x-y&lang=fr#k=' + 'K'.repeat(64), runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(win) {
        win.console.error = () => {};
        win.LayerPitchSupabaseClient = { url: 'https://db.example', publishableKey: 'pk', getClient: () => ({ rpc: rpcImpl }) };
        win.LayerPlayerCore = { buildTrackRow: () => win.document.createElement('div'), initTrackPlayer: () => {}, setSfxLibrary: () => {} };
        win.LayerPitchTracks = { getTrack }; win.LayerPitchSfx = { listSfxByIds: async () => ({ sfx: [] }) };
      } });
    await new Promise(r => setTimeout(r, 200));
    const t = dom.window.document.querySelector('.empty') ? dom.window.document.querySelector('.empty').textContent : '';
    dom.window.close(); return t;
  };
  const ok = (name, data) => async n => (n === 'get_review_access' ? { data: { mode: 'magic', kind: 'track' }, error: null } : { data, error: null });
  const tk = { kind: 'track', trackId: 't1', title: 'T', comments: [] };
  check('clé refusée (null) : « plus actif »', /plus actif/.test(await run(ok('a', null), async () => ({ track: {} }))));
  check('panne au chargement : message de panne, pas « plus actif »', /Impossible de charger/.test(await run(async n => (n === 'get_review_access' ? { data: { mode: 'magic', kind: 'track' }, error: null } : { data: null, error: { message: 'boom' } }), async () => ({ track: {} }))));
  check('accès impossible à lire (panne) : message de panne', /Impossible de charger/.test(await run(async () => ({ data: null, error: { message: 'boom' } }), async () => ({ track: {} }))));
  check('morceau illisible : message du lecteur, pas « plus actif »', /pas pu être chargé dans le lecteur/.test(await run(ok('a', tk), async () => ({ track: null, error: 'rls' }))));
  check('getTrack qui plante : même message', /pas pu être chargé dans le lecteur/.test(await run(ok('a', tk), async () => { throw new Error('x'); })));
  console.log(failures ? `\n${failures} échec(s)` : '\nTous les tests passent.');
  process.exit(failures ? 1 : 0);
})();
