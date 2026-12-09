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
  ['LayerPitchTracks', 'LayerPitchSfx', 'LayerPitchPacks', 'LayerPitchAdReels', 'LayerPitchCollections'].forEach(n => { w[n] = service; });
  // Réglages : la date de publication « en base » est celle que l'onglet connaît (contrôle d'onglet périmé, B1), puis suit les enregistrements.
  const settingsOverrides = {
    getSettings: async () => ({ settings: { publishedAt: ev('loadedPublishedAt') }, error: null }),
    // Réservation de la publication (claim_my_publication, 9/12) : la base est toujours à la date que l'onglet connaît.
    claimPublication: async (expected, newAt) => ({ claimed: true, missing: false, livePublishedAt: newAt, error: null }),
  };
  w.LayerPitchSettings = new Proxy({}, { get: (_, k) => settingsOverrides[k] || ok });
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
    ev('buildDataSnapshot = () => ({ publishedAt: Date.now(), library: [], sfxLibrary: [], packs: [], adReels: [], collections: [], libraryFolders: [], sfxFolders: [], adReelFolders: [] }); finishAtelierMontage = undefined; renderLibrary = renderSfxLibrary = renderSocials = rebuildAllCards = renderPacks = () => {};');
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

  // ---- Historique des versions (04/12) : chaque remplacement est noté avant l'écriture en base, retour en arrière compris ----
  const rpcs = [];
  w.__rpcs = rpcs;
  w.__versions = [];
  w.fetch = async () => ({ ok: false, headers: { get: () => null } });
  ev(`
    flagOpen = k => k === 'audio_history';
    audioHistoryRpc = async (name, args) => {
      window.__rpcs.push([name, args]);
      if (name === 'record_audio_version') return { data: { removed: args.p_old_file === 'ancienne.ogg' ? ['tres-vieille.ogg'] : [] } };
      if (name === 'list_audio_versions') return { data: window.__versions };
      if (name === 'my_audio_history_usage') return { data: { count: 1, bytes: 2097152 } };
      return { data: null };
    };
    library = [{ id: 'tA', title: 'A', mode: 'vertical', duration: 4, base: '', layers: [{ label: 'Piano', remoteFile: 'ancienne.ogg', pendingFile: new File(['x'], 'neuf.wav'), duration: 4 }] }];
    sfxLibrary = []; pendingOrphanR2Keys.clear();
    publishedCatalog = { tracks: new Map([['tA', 'A']]), sfx: new Map(), packs: new Map(), collections: new Map(), adReels: new Map() };
  `);
  deletes.length = 0;
  await publish();
  const recorded = () => rpcs.filter(r => r[0] === 'record_audio_version').map(r => r[1]);
  const neuf = ev('library[0].layers[0].remoteFile');
  check('remplacement noté : ancien et nouveau fichier', recorded().length === 1 && recorded()[0].p_old_file === 'ancienne.ogg' && recorded()[0].p_new_file === neuf && recorded()[0].p_new_name === 'neuf.wav');
  check('version sortie de l\'historique : effacement demandé', deletes.join() === 'audio/tA/tres-vieille.ogg');

  // Retour en arrière : la fenêtre propose l'ancienne, « Rétablir » la remet dans l'emplacement, la publication le note.
  w.__versions = [{ id: 2, lineage: 'L', file: neuf, replacedAt: null }, { id: 1, lineage: 'L', file: 'ancienne.ogg', replacedAt: '2026-12-04T10:00:00Z', originalName: 'v1.wav', settings: { duration: 9, gain: 0.5 } }];
  ev(`publishedCatalog = { tracks: new Map([['tA', 'A']]), sfx: new Map(), packs: new Map(), collections: new Map(), adReels: new Map() };`);
  await ev(`openAudioHistory({ kind: 'track', item: library[0], obj: library[0].layers[0] })`);
  const win = w.document.querySelector('.lp-audio-history');
  check('fenêtre : une ancienne version, avec écoute', !!win && win.querySelectorAll('audio').length === 1 && win.textContent.includes('v1.wav'));
  win.querySelector('[data-ah="restore"]').click();
  const layer = ev('library[0].layers[0]');
  check('rétablir : fichier et réglages liés repris, rien d\'enregistré tant qu\'on ne publie pas', layer.remoteFile === 'ancienne.ogg' && layer.duration === 9 && layer.gain === 0.5 && recorded().length === 1);
  await publish();
  check('publication : retour en arrière noté', recorded().length === 2 && recorded()[1].p_old_file === neuf && recorded()[1].p_new_file === 'ancienne.ogg' && !layer._restoredFrom);

  ev('flagOpen = () => false');
  check('feu vert fermé : aucun bouton « Versions »', ev(`(() => { const d = document.createElement('div'); addAudioHistoryButton(d, () => 'a.ogg'); return d.children.length; })()`) === 0);
  check('feu vert ouvert : bouton sur un fichier publié', ev(`(() => { flagOpen = () => true; const d = document.createElement('div'); addAudioHistoryButton(d, () => 'a.ogg'); const n = d.children.length; flagOpen = () => false; return n; })()`) === 1);

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
