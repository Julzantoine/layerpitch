// Atelier vidéo, enregistrement raté (audit robustesse I4, 9/12) : nouvel essai tout seul, bandeau tant que ce n'est pas enregistré,
// question du navigateur avant de quitter l'onglet, retouche enregistrée avant d'ouvrir un autre montage ou de changer de vidéo.
// Le code de relance est extrait du panneau de capture et rejoué dans un faux contexte (pas de navigateur).
const fs = require('fs'), path = require('path');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const src = fs.readFileSync(path.join(__dirname, 'src/atelier/18-panneau-de-capture.js'), 'utf8');
const a = src.indexOf('  const SAVE_RETRY_MS');
const b = src.indexOf('  async function saveCaptureNow()');
check('code de relance trouvé dans le panneau de capture', a > 0 && b > a);
const body = src.slice(a, b);

const make = () => {
  const env = { listeners: {}, timers: [], banners: [], saves: 0, failNext: true };
  const fn = new Function('env', `
    const window = { addEventListener: (t, f) => { env.listeners[t] = f; }, removeEventListener: (t) => { delete env.listeners[t]; } };
    const document = { body: { appendChild: el => { env.banners.push(el); } }, createElement: () => {
      const btn = { textContent: '', addEventListener: (t, f) => { btn.click = f; } }, span = { textContent: '' };
      const el = { className: '', setAttribute() {}, set innerHTML(v) {}, querySelector: s => (s === 'span' ? span : btn), remove() { env.banners.splice(env.banners.indexOf(el), 1); }, span, btn };
      return el; } };
    const setTimeout = (f, ms) => { const t = { f, ms }; env.timers.push(t); return t; };
    const clearTimeout = t => { const i = env.timers.indexOf(t); if (i >= 0) env.timers.splice(i, 1); };
    const tr = k => k;
    const atelierParams = new URLSearchParams('');
    let disposed = false, videoCaptureState = null, lastEvents = [{ a: 1 }], lastSavedKey = 'old';
    const captureCanSave = true, packId = 'p1';
    const captureStateKey = () => JSON.stringify(lastEvents);
    const cleanups = [];
    async function saveCaptureNow() {
      env.saves++;
      if (env.failNext) { showSaveFailure('réseau'); throw new Error('réseau'); }
      lastSavedKey = captureStateKey(); clearSaveFailure();
    }
    ${body}
    return { montageUnsaved, showSaveFailure, retrySave, clearSaveFailure, cleanups,
      set videoCaptureState(v) { videoCaptureState = v; }, set disposed(v) { disposed = v; },
      get lastSavedKey() { return lastSavedKey; }, set lastSavedKey(v) { lastSavedKey = v; } };`);
  return { api: fn(env), env };
};
const flush = () => new Promise(r => setImmediate(r));

{ // échec : bandeau + nouvel essai programmé à 10 s
  const { api, env } = make();
  api.showSaveFailure('réseau');
  check('échec : un bandeau d’alerte apparaît', env.banners.length === 1);
  check('échec : un nouvel essai est programmé dans 10 secondes', env.timers.length === 1 && env.timers[0].ms === 10000);
  api.showSaveFailure('encore');
  check('deuxième échec : toujours un seul bandeau et un seul essai en attente', env.banners.length === 1 && env.timers.length === 1);
}
(async () => {
  {
    const { api, env } = make();
    api.showSaveFailure('réseau');
    env.failNext = false;
    env.timers[0].f(); await flush();
    check('essai réussi : l’enregistrement est refait', env.saves === 1 && api.lastSavedKey === JSON.stringify([{ a: 1 }]));
    check('essai réussi : bandeau retiré et plus d’essai en attente', env.banners.length === 0 && env.timers.length === 0);
  }
  {
    const { api, env } = make();
    api.showSaveFailure('réseau');
    env.timers[0].f(); await flush();
    check('essai raté : le bandeau reste et un autre essai est programmé', env.banners.length === 1 && env.timers.length === 1);
  }
  {
    const { api, env } = make();
    api.showSaveFailure('réseau');
    api.videoCaptureState = {};
    env.timers[0].f(); await flush();
    check('prise en cours : pas d’enregistrement, on réessaie plus tard', env.saves === 0 && env.timers.length === 1);
  }
  {
    const { api, env } = make();
    api.showSaveFailure('réseau');
    api.disposed = true;
    env.timers[0].f(); await flush();
    check('panneau fermé : plus aucun essai', env.saves === 0 && env.timers.length === 0);
  }
  {
    const { api, env } = make();
    check('retouche pas enregistrée : la fermeture de l’onglet est signalée', api.montageUnsaved() === true);
    const ev = { prevented: false, preventDefault() { this.prevented = true; } };
    env.listeners.beforeunload(ev);
    check('beforeunload : le navigateur demande confirmation', ev.prevented === true);
    api.lastSavedKey = JSON.stringify([{ a: 1 }]);
    const ev2 = { prevented: false, preventDefault() { this.prevented = true; } };
    env.listeners.beforeunload(ev2);
    check('tout est enregistré : aucune question', api.montageUnsaved() === false && ev2.prevented === false);
    api.videoCaptureState = {};
    check('prise en cours : la fermeture est signalée', api.montageUnsaved() === true);
    api.cleanups.forEach(f => f());
    check('fermeture du panneau : écouteurs retirés', !env.listeners.beforeunload && !env.listeners.online);
  }
  check('la retouche est enregistrée avant d’ouvrir un autre montage', /clearTimeout\(autosaveTimer\); await saveCaptureNow\(\); \} \/\/ la retouche en cours/.test(src));
  check('fermer le panneau avec une retouche perdue demande confirmation', /montageUnsaved\(\) && !\(await window\.LayerPitchNotify\.confirm\(tr\('captureCloseUnsavedAsk'\)/.test(src));
  const dlg = fs.readFileSync(path.join(__dirname, 'src/atelier/19-bouton-de-capture.js'), 'utf8');
  check('choisir une autre vidéo enregistre d’abord la retouche', /__lpFlushAutosave\(\);[^\n]*\n?[^\n]*captureUnsavedKeepOpen/.test(dlg));
  const i18n = fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf8');
  for (const k of ['captureUnsavedBanner', 'captureRetryNow', 'captureUnsavedKeepOpen', 'captureCloseUnsavedAsk', 'captureCloseUnsavedBtn'])
    check('texte ' + k + ' en français et en anglais', (i18n.match(new RegExp(k + ':', 'g')) || []).length === 2);
  console.log(failures ? failures + ' échec(s)' : 'Tous les tests passent.');
  process.exit(failures ? 1 : 0);
})();
