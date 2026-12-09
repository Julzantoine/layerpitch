// Relecture du lot 1 robustesse (9/12), défaut 1 : un pack dont la base refuse la suppression (utilisé par un projet vidéo, ou
// déjà vendu) perdait sa place. Au clic, il était retiré des collections et des blocs « packs » ; les AdReels et les collections
// étaient enregistrés SANS lui, puis la base refusait de le supprimer : il revenait au rechargement, affiché nulle part.
// Désormais (vrai Backstage, vrai bouton, vraie publication, base simulée) :
//   * le pack est supprimé juste après l'écriture des packs, AVANT les AdReels et les collections ;
//   * refusé : il est remis à sa place exacte (liste, collection, bloc) et AdReels et collections sont enregistrés avec lui ;
//   * accepté : il disparaît bien partout, et n'est pas supprimé une 2e fois.
const { loadBackstage } = require('./scripts/test-harness.js');

let failures = 0;
function check(label, cond) { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; }

(async () => {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-notify.js', 'layerpitch-help.js', 'player.js'] });
  const { window } = dom;
  const doc = window.document;
  const ev = code => window.eval(code);
  const ok = { ok: true, error: null };
  const journal = [], savedCollections = {}, savedAdReels = {}, savedPacks = {};
  const deleteAnswer = {};
  let reloads = 0;
  window.loadPostgresReadScripts = async () => {};
  window.LayerPitchSubscriptions = { getTrialStatus: async () => ({ status: { plan: 'pro', trialEndsAt: null }, error: null }) };
  window.LayerPitchAuth = Object.assign({}, window.LayerPitchAuth, { ensureMyComposerProfile: async () => ({ composerId: '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa', error: null }) });
  let publishedAt = 1000;
  window.LayerPitchSettings = { getSettings: async () => ({ settings: { publishedAt }, error: null }), upsertSettings: async s => { publishedAt = s.publishedAt; return ok; }, upsertSocials: async () => ok };
  window.LayerPitchTracks = { syncFolders: async () => ok, upsertTrack: async () => ok, deleteTrack: async () => ok, setTrackProtected: async () => ok };
  window.LayerPitchSfx = { upsertSfx: async () => ok, deleteSfx: async () => ok };
  window.LayerPitchPacks = {
    upsertPack: async p => { journal.push('upsertPack ' + p.id); savedPacks[p.id] = p; return ok; },
    deletePack: async id => { journal.push('deletePack ' + id); return deleteAnswer[id] || ok; },
  };
  window.LayerPitchAdReels = { upsertAdReel: async a => { journal.push('upsertAdReel'); savedAdReels[a.id] = JSON.parse(JSON.stringify(a)); return ok; }, deleteAdReel: async () => ok };
  window.LayerPitchCollections = { upsertCollection: async c => { journal.push('upsertCollection'); savedCollections[c.id] = JSON.parse(JSON.stringify(c)); return ok; }, deleteCollection: async () => ok };
  window.finishAtelierMontage = async () => { journal.push('montage'); return 'nothing'; };
  window.r2PutFile = async () => {}; window.r2DeleteFileLogged = () => {};
  window.loadData = async () => { reloads++; };
  const errors = [];
  const realError = window.LayerPitchNotify.error;
  window.LayerPitchNotify.error = (m, o) => { errors.push(String(m)); return realError(m, o); };
  window.LayerPitchNotify.confirm = async () => true; // « Supprimer »
  const settle = () => new Promise(r => setTimeout(r, 30));

  ev(`library = [{ id: 'T', title: 'Morceau T', mode: 'vertical', duration: 8, layers: [] }]; sfxLibrary = []; customFonts = [];
      packs = [{ id: 'p-a', title: 'Pack A', trackIds: [], sfxIds: [] }, { id: 'p-video', title: 'Pack vidéo', trackIds: ['T'], sfxIds: [], linkedAdReelId: 'main' }, { id: 'p-libre', title: 'Pack libre', trackIds: [], sfxIds: [] }];
      collections = [{ id: 'c1', title: 'Collection', packIds: ['p-a', 'p-video', 'p-libre'] }];
      adReels = [{ id: 'main', label: 'Main', blocks: [{ id: 'blk', type: 'packs', packIds: ['p-video', 'p-a', 'p-libre'] }], profile: { title: '', theme: Object.assign({}, DEFAULT_THEME) }, testimonials: [], trackIds: [], trackOverrides: {} }];
      currentAdReelId = 'main'; blocks = adReels[0].blocks; profile = adReels[0].profile; testimonials = adReels[0].testimonials; trackIds = adReels[0].trackIds; trackOverrides = adReels[0].trackOverrides;
      loadedPublishedAt = 1000; dataLoadOk = true; rememberPublishedCatalog(); pendingR2Deletes.clear(); pendingOrphanR2Keys.clear(); removedPackContexts.clear();
      renderPacks();`);

  const clickRemove = async id => {
    const btn = [...doc.querySelectorAll('[data-action="remove-pack"]')].find(b => ev('packs')[parseInt(b.dataset.pi, 10)].id === id);
    check(`bouton de suppression de « ${id} » présent`, !!btn);
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await settle();
  };
  await clickRemove('p-video');
  await clickRemove('p-libre');
  // Pendant que le pack est de côté, son morceau T est supprimé (le geste de suppression ne voit plus le pack).
  ev(`library = library.filter(t => t.id !== 'T')`);
  check('au clic : les deux packs sont retirés de la collection et du bloc', ev(`collections[0].packIds.join()`) === 'p-a' && ev(`adReels[0].blocks[0].packIds.join()`) === 'p-a');

  deleteAnswer['p-video'] = { ok: false, blocked: true, blockedReason: 'montages', detail: 'Pub Barque', error: 'refus' };
  await ev('publishAll()');
  await settle();

  const iDel = journal.indexOf('deletePack p-video');
  check('suppression des packs tentée AVANT l\'écriture des AdReels et des collections',
    iDel > 0 && iDel < journal.indexOf('upsertAdReel') && iDel < journal.indexOf('upsertCollection') && iDel > journal.indexOf('upsertPack p-a'));
  check('pack refusé : remis dans la liste, à sa place', ev(`packs.map(p => p.id).join()`) === 'p-a,p-video');
  check('pack refusé : collection enregistrée AVEC lui, à sa place', savedCollections.c1 && savedCollections.c1.packIds.join() === 'p-a,p-video');
  const savedBlock = savedAdReels.main && (savedAdReels.main.blocks || []).find(b => b.id === 'blk');
  check('pack refusé : bloc « packs » de l\'AdReel enregistré AVEC lui, en tête comme avant', savedBlock && savedBlock.packIds.join() === 'p-video,p-a');
  check('pack refusé : réécrit tel qu\'il est dans le Backstage', !!savedPacks['p-video'] && savedPacks['p-video'].linkedAdReelId === 'main');
  check('pack refusé : le morceau supprimé entre-temps n\'y est plus (sinon la base refuserait)', savedPacks['p-video'].trackIds.length === 0 && ev(`packs[1].trackIds.length`) === 0);
  check('suppression des packs APRÈS le montage (un nouveau projet vidéo garde son pack)', journal.indexOf('montage') >= 0 && journal.indexOf('montage') < iDel);
  check('pack accepté : supprimé une seule fois, absent partout', journal.filter(j => j === 'deletePack p-libre').length === 1
    && !savedCollections.c1.packIds.includes('p-libre') && !savedBlock.packIds.includes('p-libre'));
  check('pack refusé : pas de 2e tentative de suppression', journal.filter(j => j === 'deletePack p-video').length === 1);
  check('message : le pack est resté à sa place, avec le projet vidéo cité', errors.some(m => /restés à leur place/.test(m) && /Pub Barque/.test(m)));
  check('pas de rechargement nécessaire', reloads === 0);
  check('plus rien en attente pour ces packs', ev('removedPackContexts.size') === 0);

  // Publication suivante : rien n'est retenté.
  journal.length = 0;
  await ev('publishAll()');
  await settle();
  check('publication suivante : aucune suppression de pack', !journal.some(j => /^deletePack/.test(j)));

  console.log('\n' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'));
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
