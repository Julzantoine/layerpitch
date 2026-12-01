// Remplacer un fichier audio (01/12) : chaque envoi porte un nom neuf, l'ancien n'est donc jamais écrasé (il sert peut-être à la version
// d'un fan, et un historique des versions viendra), et remplacer ne met aucun ancien fichier en file d'effacement. La vraie publication du
// Backstage dans jsdom : on publie un fichier à chaque emplacement possible, puis on les remplace tous sans changer un libellé.
const { loadBackstage } = require('./scripts/test-harness.js');

(async () => {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-notify.js', 'layerpitch-help.js', 'player.js'] });
  const w = dom.window;
  const ev = code => w.eval(code);
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const settle = () => new Promise(r => setTimeout(r, 20));

  w.fetchSiteData = async () => ({ library: [], libraryFolders: [], packs: [], collections: [], sfxLibrary: [], socials: [], adReels: [], customFonts: [] });
  ev("currentUserIsAdmin = true; myFlags = new Proxy({}, { get: () => true }); myEntitlements = new Proxy({}, { get: () => ({ allowed: true, level: 'saved', amount: null }) });");
  await ev('loadData(true)'); await settle();

  // Services simulés : seuls les envois et les effacements nous intéressent.
  const puts = [], deletes = [];
  w.__puts = puts; w.__deletes = deletes;
  const ok = async () => ({ ok: true, error: null });
  const service = new Proxy({}, { get: () => ok });
  ['LayerPitchTracks', 'LayerPitchSfx', 'LayerPitchPacks', 'LayerPitchAdReels', 'LayerPitchCollections', 'LayerPitchSettings'].forEach(n => { w[n] = service; });
  w.LayerPitchSubscriptions = { getTrialStatus: async () => ({ status: { plan: 'pro' }, error: null }) };
  w.LayerPitchAuth = Object.assign({}, w.LayerPitchAuth, { ensureMyComposerProfile: async () => ({ composerId: 'compo', error: null }) });
  ev(`loadPostgresReadScripts = async () => {};
      r2PutFile = async key => { window.__puts.push(key); };
      r2DeleteFileLogged = key => { window.__deletes.push(key); };
      wavFileToOgg = async () => ({ bytes: new Uint8Array(1), duration: 4, measure: null });
      flagOpen = () => false;`);
  const logs = [];
  w.__logs = logs;
  ev("{ const realLog = log; log = (m, kind) => { if (kind === 'err') window.__logs.push(m); return realLog(m, kind); }; }");

  // Un morceau avec un emplacement de chaque sorte, et un Sfx. `pick` : donne un nouveau fichier à chacun, libellés inchangés.
  ev(`
    window.__slots = () => {
      const t = library[0], s = t.segmentSlots[0], sec = t.sections[0], l = t.loops[0];
      return {
        couche: t.layers[0], intro: t.intro, outro: t.outro,
        'alternative d\\'emplacement': s.alternatives[0], 'transition d\\'embranchement': s.nextOptions[0].transition,
        'transition de section': sec.transition, 'transition de branche': sec.branches[0].transition,
        'alternative de réserve': sec.pools[0].alternatives[0], boucle: l, 'transition de boucle': l.transition,
        Sfx: sfxLibrary[0].alternatives[0],
      };
    };
    window.__pick = () => Object.values(window.__slots()).forEach(o => { o.pendingFile = new File(['x'], 'essai.wav'); });
    const f = label => ({ label, remoteFile: null, pendingFile: null, bars: 4 });
    library = [{ id: 'tA', title: 'A', mode: 'vertical', duration: 0, base: '', layers: [Object.assign(f('Piano'), { gain: 1 })],
      intro: f('Intro'), outro: f('Outro'),
      segmentSlots: [{ id: 'S1', label: 'A', alternatives: [f('a')], nextOptions: [{ targetId: 'S1', transition: f('t') }] }],
      sections: [{ id: 'sec1', label: 'V', transition: f(''), branches: [{ id: 'br1', targetId: 'sec1', transition: f('') }],
        pools: [{ id: 'po1', label: 'P', alternatives: [f('p')] }] }],
      loops: [Object.assign(f('Boucle'), { id: 'lo1', isInitial: true, transition: f('vers') })] }];
    sfxLibrary = [{ id: 'sx', title: 'Porte', alternatives: [f('porte')] }];
    packs = []; collections = []; adReels = []; hasUnsavedEdits = true;
  `);
  const names = () => ev('Object.fromEntries(Object.entries(window.__slots()).map(([k, o]) => [k, o.remoteFile]))');
  const publish = async () => {
    puts.length = 0; logs.length = 0;
    ev('buildDataSnapshot = () => ({ library: [], sfxLibrary: [], packs: [], adReels: [], collections: [], libraryFolders: [], sfxFolders: [], adReelFolders: [] }); finishAtelierMontage = undefined; renderLibrary = renderSfxLibrary = renderSocials = rebuildAllCards = renderPacks = () => {};');
    await ev('publishAll()'); await settle();
  };

  ev('window.__pick()');
  await publish();
  const first = JSON.parse(JSON.stringify(names())), firstPuts = puts.slice();
  check('première publication sans erreur' + (logs.length ? ' : ' + logs.join(' | ') : ''), logs.length === 0);
  check('première publication : les 11 fichiers sont envoyés', firstPuts.length === 11 && Object.values(first).every(Boolean));
  await new Promise(r => setTimeout(r, 5));
  ev('window.__pick()');
  await publish();
  const second = JSON.parse(JSON.stringify(names()));
  check('remplacement publié sans erreur' + (logs.length ? ' : ' + logs.join(' | ') : ''), logs.length === 0 && puts.length === 11);
  Object.keys(first).forEach(k => check(`${k} : nom neuf au remplacement (${first[k]} -> ${second[k]})`, first[k] !== second[k]));
  check('aucun ancien fichier réécrit', puts.every(p => !firstPuts.includes(p)));
  check('aucun ancien fichier effacé', deletes.length === 0);
  check('nom affiché sans le suffixe technique', ev(`(() => { const el = document.createElement('span'); updateFileStatus(el, null, '${second.couche}', null); return el.textContent; })()`).endsWith('0-piano.ogg ✓'));
  check('nom d\'origine toujours préféré', ev(`(() => { const el = document.createElement('span'); updateFileStatus(el, null, '${second.couche}', 'Mon piano.wav'); return el.textContent; })()`).endsWith('Mon piano.wav ✓'));

  // Les deux éditeurs de l'hybride à sections mettaient le fichier remplacé en file d'effacement : avec des noms neufs il serait effacé.
  ev(`
    pendingOrphanR2Keys.clear();
    library = [
      { id: 'src', title: 'Source', mode: 'vertical', layers: [{ label: 'L', remoteFile: 'l.ogg' }] },
      { id: 'hy', title: 'Hybride', mode: 'sequential-hybrid', sections: [
        { id: 'h1', trackId: 'src', label: 'un', switchMode: 'end', transition: { remoteFile: 'ancienne-section.ogg' }, branches: [{ id: 'b1', targetId: 'h2', switchMode: 'end', transition: { remoteFile: 'ancienne-branche.ogg' } }] },
        { id: 'h2', trackId: 'src', label: 'deux', switchMode: 'end', branches: [] }] }];
    renderLibrary = () => {};
    window.__host = document.createElement('div');
    renderHybridEditor(window.__host, library[1], 1);
  `);
  const inputs = [...w.__host.querySelectorAll('[data-role="fileInput"]')];
  inputs.forEach(input => {
    Object.defineProperty(input, 'files', { value: [new w.File(['x'], 'neuf.wav')], configurable: true });
    input.dispatchEvent(new w.Event('change'));
  });
  const sec = ev('library[1].sections[0]');
  check('hybride : les deux fichiers de transition sont remplacés', !!(sec.transition.pendingFile && sec.branches[0].transition.pendingFile));
  check('hybride : remplacer ne met rien en file d\'effacement (' + (ev('[...pendingOrphanR2Keys].join()') || 'vide') + ')', ev('pendingOrphanR2Keys.size') === 0);

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
