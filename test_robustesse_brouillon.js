// Audit robustesse, lot 1, I2 (23/11) -- un brouillon repris ne supprime plus ce qui a été créé ailleurs.
//
// Avant : reprendre un brouillon remplaçait tout le catalogue ; un morceau créé depuis dans un autre onglet (ou un autre
// appareil, ou par l'assistant IA) était absent du brouillon, donc vu comme « retiré ici », et SUPPRIMÉ en base à
// l'enregistrement suivant. Désormais le brouillon garde le catalogue de son époque ; seul un élément présent alors ET retiré
// dans le brouillon compte comme supprimé.
// Scénario (vrai Backstage, vraie reprise offerDraftRestore() + vraie publication publishAll(), base simulée) :
//   brouillon : catalogue d'époque {A, Y} ; dans le brouillon, A est modifié et Y retiré ;
//   base aujourd'hui : A, Y et Z (Z créé ailleurs, rangé dans un dossier créé ailleurs aussi).
//   -> après reprise et enregistrement : Z conservé (jamais supprimé), son dossier aussi ; Y supprimé ; A enregistré modifié.
// Brouillon ancien (sans catalogue d'époque) : rien n'est considéré comme supprimé.
const { loadBackstage, readLocal } = require('./scripts/test-harness.js');

let failures = 0;
function check(label, cond) { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; }

async function scenario(withBaseline) {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-notify.js', 'layerpitch-help.js', 'player.js'] });
  const { window } = dom;
  const ev = code => window.eval(code);
  const ok = { ok: true, error: null };
  const deleted = [], upserted = {}, folders = {};
  window.loadPostgresReadScripts = async () => {};
  window.LayerPitchSubscriptions = { getTrialStatus: async () => ({ status: { plan: 'pro', trialEndsAt: null }, error: null }) };
  window.LayerPitchAuth = Object.assign({}, window.LayerPitchAuth, { ensureMyComposerProfile: async () => ({ composerId: '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa', error: null }) });
  window.LayerPitchSettings = { getSettings: async () => ({ settings: { publishedAt: 500 }, error: null }), upsertSettings: async () => ok, upsertSocials: async () => ok };
  window.LayerPitchTracks = {
    syncFolders: async (kind, f) => { folders[kind] = f.map(x => x.id); return ok; },
    upsertTrack: async t => { upserted[t.id] = t; return ok; },
    deleteTrack: async id => { deleted.push('tracks:' + id); return ok; }, setTrackProtected: async () => ok,
  };
  window.LayerPitchSfx = { upsertSfx: async () => ok, deleteSfx: async id => { deleted.push('sfx:' + id); return ok; } };
  window.LayerPitchPacks = { upsertPack: async () => ok, deletePack: async id => { deleted.push('packs:' + id); return ok; } };
  window.LayerPitchAdReels = { upsertAdReel: async () => ok, deleteAdReel: async id => { deleted.push('adReels:' + id); return ok; } };
  window.LayerPitchCollections = { upsertCollection: async () => ok, deleteCollection: async id => { deleted.push('collections:' + id); return ok; } };
  window.finishAtelierMontage = async () => 'nothing';
  window.r2PutFile = async () => {}; window.r2DeleteFileLogged = () => {};
  const infos = [];
  const realInfo = window.LayerPitchNotify.info;
  window.LayerPitchNotify.info = (m, o) => { infos.push(String(m)); return realInfo(m, o); };
  window.LayerPitchNotify.confirm = async () => true; // « Reprendre »

  const track = (id, title, folderId) => `{ id: '${id}', title: '${title}', mode: 'vertical', duration: 8, layers: [{ id: 'l-${id}', label: 'L', remoteFile: '0-l.ogg', pendingFile: null }], folderId: ${folderId ? `'${folderId}'` : 'null'} }`;
  const adReel = `{ id: 'main', label: 'Main', blocks: [], profile: { title: '', theme: Object.assign({}, DEFAULT_THEME) }, testimonials: [], trackIds: [], trackOverrides: {} }`;
  // 1) Le brouillon, tel qu'il a été enregistré : catalogue d'époque {A, Y}, puis A modifié et Y retiré.
  ev(`library = [${track('A', 'A')}, ${track('Y', 'Y')}]; libraryFolders = []; sfxLibrary = []; sfxFolders = []; packs = []; collections = []; adReels = [${adReel}]; adReelFolders = [];
      currentAdReelId = 'main'; blocks = adReels[0].blocks; profile = adReels[0].profile; testimonials = adReels[0].testimonials; trackIds = adReels[0].trackIds; trackOverrides = adReels[0].trackOverrides;
      rememberPublishedCatalog();
      library = library.filter(t => t.id !== 'Y'); library[0].title = 'A modifié';`);
  const draftJson = ev(`{ const st = draftState(); ${withBaseline ? '' : 'delete st.publishedCatalog;'} JSON.stringify(draftEncode(st, new Map())); }`);
  check(`${withBaseline ? '' : '[ancien brouillon] '}le brouillon garde le catalogue d'époque`, withBaseline ? /"publishedCatalog"/.test(draftJson) : true);

  // 2) La base aujourd'hui (tout juste chargée) : A, Y, et Z créé ailleurs dans un dossier créé ailleurs.
  ev(`library = [${track('A', 'A')}, ${track('Y', 'Y')}, ${track('Z', 'Z créé ailleurs', 'fz')}]; libraryFolders = [{ id: 'fz', label: 'Dossier d\\'ailleurs' }];
      sfxLibrary = []; sfxFolders = []; packs = []; collections = []; adReels = [${adReel}]; adReelFolders = [];
      loadedPublishedAt = 500; loadedComposerId = 'c1'; dataLoadOk = true; rememberPublishedCatalog(); pendingR2Deletes.clear(); pendingOrphanR2Keys.clear();`);
  // Faux IndexedDB : le brouillon ci-dessus, sans fichier.
  window.indexedDB = window.indexedDB || {};
  window.__draft = { v: 2, savedAt: Date.now(), baselinePublishedAt: 500, state: draftJson };
  ev(`draftTx = (store, mode, fn) => Promise.resolve().then(() => {
        const out = fn(store === 'drafts' ? { get: () => ({ result: window.__draft }), put() {}, delete() {} }
                                          : { openCursor() { const req = {}; setTimeout(() => req.onsuccess && req.onsuccess(), 0); return req; }, getAllKeys: () => ({ result: [] }) });
        return out && 'result' in out ? out.result : undefined; });`);
  await ev('offerDraftRestore()');
  await new Promise(r => setTimeout(r, 20));

  const ids = ev(`library.map(t => t.id).join()`);
  const tag = withBaseline ? '' : '[ancien brouillon] ';
  check(`${tag}reprise : A (modifié) et Z (créé ailleurs) présents`, ids.split(',').includes('A') && ids.split(',').includes('Z') && ev(`library.find(t => t.id === 'A').title`) === 'A modifié');
  check(`${tag}reprise : le dossier de Z revient aussi`, ev(`libraryFolders.map(f => f.id).join()`) === 'fz' && ev(`library.find(t => t.id === 'Z').folderId`) === 'fz');
  check(`${tag}reprise : message qui cite l'élément gardé`, infos.some(m => /créé\(s\) ailleurs depuis ce brouillon ont été gardés/.test(m) && /Z créé ailleurs/.test(m)));
  if (withBaseline) check('reprise : Y, retiré dans le brouillon, reste retiré', !ids.split(',').includes('Y'));
  else check('[ancien brouillon] reprise : sans catalogue d\'époque, Y est gardé (rien n\'est supprimé par erreur)', ids.split(',').includes('Y'));

  await ev('publishAll()');
  await new Promise(r => setTimeout(r, 20));
  check(`${tag}enregistrement : Z conservé (jamais supprimé, réécrit tel quel)`, !deleted.includes('tracks:Z') && upserted.Z && upserted.Z.title === 'Z créé ailleurs');
  check(`${tag}enregistrement : le dossier de Z est gardé en base`, (folders.tracks || []).includes('fz'));
  check(`${tag}enregistrement : A enregistré avec la modification du brouillon`, upserted.A && upserted.A.title === 'A modifié');
  if (withBaseline) check('enregistrement : Y supprimé (vrai retrait fait dans le brouillon)', deleted.join() === 'tracks:Y');
  else check('[ancien brouillon] enregistrement : aucune suppression', deleted.length === 0);
  dom.window.close();
}

(async () => {
  await scenario(true);
  await scenario(false);
  const i18n = readLocal('layerpitch-i18n.js');
  check('texte « brouillon périmé » corrigé en FR et EN', /draftRestoreStale: 'Attention : ton catalogue a été enregistré ailleurs depuis ce brouillon[^']*Ce qui a été créé ailleurs sera gardé/.test(i18n)
    && /draftRestoreStale: 'Careful: your catalogue was saved somewhere else since this draft[^']*What was created elsewhere will be kept/.test(i18n));
  console.log('\n' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'));
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
