/* ---------------- Import d'un dossier de fichiers -> nouveau morceau (11/10, cadrage MCP) ----------------
   Le compositeur dépose (ou choisit) un dossier de fichiers audio : le moteur de lecture des noms existant
   (groupFilesByNameFamily, guessSequentialRole, parseAudioFilenameHints, openGroupedDropDialog -- 16-bibliotheque-de-morceaux.js)
   propose une structure, le compositeur confirme ou corrige, puis un NOUVEAU morceau est créé dans la bibliothèque.
   Un morceau de la bibliothèque n'est publié que par « Publier » : l'import produit donc toujours un brouillon.
   Réservé au feu vert bulk_drop (même famille que les dépôts groupés). Décisions : layerpitch-docs/decisions/2026-10-11-mcp-et-import-de-dossier.md.
   Volontairement : seuls les fichiers de la RACINE du dossier sont importés ; les sous-dossiers sont signalés, pas
   avalés (un dossier « V2 » ne doit pas doubler les couches). */
if (typeof window !== 'undefined') { window.isTransitionFile = isTransitionFile; window.folderImportNumber = folderImportNumber; window.pairLoopsWithTransitions = pairLoopsWithTransitions; }

if (typeof window !== 'undefined') window.guessFolderStructure = guessFolderStructure;

// ---- Lecture d'un dossier : glisser-déposer (entrées du système de fichiers) ou sélecteur de dossier ----
function folderEntryReadAll(reader) {
  return new Promise((resolve, reject) => {
    const all = [];
    (function next() {
      reader.readEntries(batch => { if (!batch.length) resolve(all); else { all.push(...batch); next(); } }, reject);
    })();
  });
}
function folderEntryFile(entry) { return new Promise((resolve, reject) => entry.file(resolve, reject)); }
async function folderEntryCountAudio(dirEntry, depth) {
  if (depth > 4) return 0;
  let n = 0;
  for (const e of await folderEntryReadAll(dirEntry.createReader())) {
    if (e.isFile && FOLDER_IMPORT_AUDIO_RE.test(e.name)) n++;
    else if (e.isDirectory) n += await folderEntryCountAudio(e, depth + 1);
  }
  return n;
}
async function readFolderEntry(dirEntry) {
  const files = [], ignored = [];
  for (const e of await folderEntryReadAll(dirEntry.createReader())) {
    if (e.isFile && FOLDER_IMPORT_AUDIO_RE.test(e.name)) files.push(await folderEntryFile(e));
    else if (e.isDirectory) { const count = await folderEntryCountAudio(e, 1); if (count) ignored.push({ name: e.name, count }); }
  }
  return { name: dirEntry.name || '', files: files.sort(folderImportByName), ignored };
}
// À appeler DANS le gestionnaire de dépôt (les entrées ne survivent pas à un await) ; renvoie une promesse.
function readDroppedFolder(dt) {
  const entries = [...(dt.items || [])]
    .map(i => (typeof i.webkitGetAsEntry === 'function' ? i.webkitGetAsEntry() : null)).filter(Boolean);
  const loose = [...(dt.files || [])].filter(f => FOLDER_IMPORT_AUDIO_RE.test(f.name));
  const dir = entries.find(e => e.isDirectory);
  if (dir) return readFolderEntry(dir);
  return Promise.resolve({ name: '', files: loose.sort(folderImportByName), ignored: [] }); // fichiers en vrac : pas de nom de dossier
}
function readFolderFromInput(fileList) {
  const all = [...fileList];
  const rootName = all.length && all[0].webkitRelativePath ? all[0].webkitRelativePath.split('/')[0] : '';
  const files = [], sub = new Map();
  all.forEach(f => {
    if (!FOLDER_IMPORT_AUDIO_RE.test(f.name)) return;
    const parts = (f.webkitRelativePath || f.name).split('/');
    if (parts.length <= 2) files.push(f); else sub.set(parts[1], (sub.get(parts[1]) || 0) + 1);
  });
  return { name: rootName, files: files.sort(folderImportByName), ignored: [...sub].map(([name, count]) => ({ name, count })) };
}

// ---- Création du morceau ----
function newFolderImportTrack(title, mode) {
  const t = { id: genId(), title, description: '', mode, duration: 0, base: '', loopable: false, startTrackBeat: 0, maxLoops: null, maxChainLoops: null, normalizeVolume: false, layers: [], stingers: [], sfxIds: [], folderId: null };
  if (mode === 'vertical-random') {
    t.intro = { label: 'Intro', bars: 8, remoteFile: null, pendingFile: null };
    t.outro = { label: 'Outro', remoteFile: null, pendingFile: null };
    t.sections = []; t.randomizeSections = false;
  }
  if (mode === 'sequential') {
    t.bpm = 120; t.beatsPerBar = 4;
    t.intro = { label: 'Intro', bars: 8, remoteFile: null, pendingFile: null };
    t.outro = { label: 'Outro', bars: 8, remoteFile: null, pendingFile: null };
    t.segmentSlots = [];
  }
  if (mode === 'embranchement-vertical') { t.bpm = 120; t.beatsPerBar = 4; t.loops = []; }
  return t;
}
// Import déposé par un assistant (3/11) : appelé une fois, quand le morceau est créé (16b-imports-en-attente.js efface alors la zone d'attente).
let activeFolderImport = null;
function registerImportedTrack(track, fileCount) {
  library.push(track);
  manageLibrarySelectedId = track.id;
  hasUnsavedEdits = true;
  trackBackstageEvent('track_add', { via: 'folder_import', mode: track.mode, count: fileCount });
  renderLibrary();
  if (blockTracksRefresh) blockTracksRefresh(); packTracksRefreshers.forEach(fn => fn());
  window.LayerPitchNotify.info(tr('importFolderDone', { title: track.title, n: fileCount }));
  const done = activeFolderImport; activeFolderImport = null;
  if (done) done([track]);
}
if (typeof window !== 'undefined') window.groupFilesBySequentialSlot = groupFilesBySequentialSlot;

function probeImportedDurations(track, pairs) { // pairs : [[objet portant .duration, fichier]]
  pairs.forEach(([obj, f]) => probeAudioDuration(f).then(dur => { obj.duration = dur; recomputeTrackDuration(track); renderLibrary(); }));
}

// Grille de rôles (11/10, décision de Jules-Antoine : peu de règles tirées d'une nomenclature, le reste par questions) :
// une ligne par fichier, un menu de rôle ; ce que le nom dit explicitement (Transition, Intro, Outro) pré-remplit la ligne,
// toujours modifiable. opts : title, files, roles [{ value, label }], defaultRole(file), extraHtml(state), onRolesChanged(state),
// onExtraChange(target, state), requiredRole (au moins un fichier doit l'avoir), onConfirm(state).
function openRoleGridDialog(opts) {
  const files = opts.files;
  const state = { roles: files.map(f => opts.defaultRole(f)) };
  if (opts.onRolesChanged) opts.onRolesChanged(state);
  const overlay = document.createElement('div');
  overlay.className = 'vrs-batch-overlay';
  const modal = document.createElement('div');
  modal.className = 'vrs-batch-modal';
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  function render() {
    const okEnabled = state.roles.some(r => r === opts.requiredRole);
    modal.innerHTML = `
      <h3>${escapeHtml(opts.title)}</h3>
      <div class="hint-inline">${opts.summary || ''}</div>
      <div class="vrs-batch-body">
        ${files.map((f, i) => `
          <div class="vrs-batch-file">
            <span title="${escapeAttr(f.name)}">${escapeHtml(f.name)}</span>
            <select data-rg="${i}">${opts.roles.map(r => `<option value="${r.value}"${state.roles[i] === r.value ? ' selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}</select>
          </div>`).join('')}
        ${opts.extraHtml ? opts.extraHtml(state) : ''}
      </div>
      <div class="actions vrs-batch-actions">
        <button class="btn btn-small" type="button" data-rg-btn="cancel">${tr('cancel')}</button>
        <button class="btn btn-small btn-primary" type="button" data-rg-btn="ok"${okEnabled ? '' : ' disabled'}>${tr('importFolderConfirmBtn')}</button>
      </div>`;
  }
  modal.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.rg !== undefined) { state.roles[+t.dataset.rg] = t.value; if (opts.onRolesChanged) opts.onRolesChanged(state); render(); }
    else if (t.dataset.rgx !== undefined && opts.onExtraChange) { opts.onExtraChange(t, state); render(); }
  });
  modal.addEventListener('click', e => {
    const b = e.target.closest('[data-rg-btn]');
    if (!b) return;
    if (b.dataset.rgBtn === 'cancel') { close(); return; }
    if (b.disabled) return;
    close();
    opts.onConfirm(state);
  });
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  render();
}
if (typeof window !== 'undefined') window.openRoleGridDialog = openRoleGridDialog;

// Fiche de réglages dictée à l'assistant (28/11), déjà vérifiée par checkRecipe : posée sur un morceau à couches additives.
function applyVerticalRecipe(track, layerFiles, recipe) {
  const names = new Map((recipe.layers || []).map(l => [l.file, l.name]));
  track.layers.forEach((l, i) => { const n = names.get(recipeFileKey(layerFiles[i].name)); if (n) l.label = n; });
  if (recipe.bpm) track.bpm = recipe.bpm;
  if (recipe.beatsPerBar || recipe.bpm) track.beatsPerBar = recipe.beatsPerBar || 4;
  if (recipe.loopEngine === 'simple') track.loopEngine = 'simple';
  else if (recipe.loopEngine === 'quantized' || recipe.loopEndBar) {
    track.loopEngine = 'quantized';
    track.startTrackBeat = 0;
    if (recipe.introBars) track.loopInBeat = recipe.introBars * track.beatsPerBar;
    if (recipe.loopEndBar) track.loopOutBeat = recipe.loopEndBar * track.beatsPerBar; // absente : fin du fichier
    track.maxLoops = typeof recipe.loopCount === 'number' ? recipe.loopCount : null;
  }
  if (recipe.normalizeVolume !== undefined) track.normalizeVolume = recipe.normalizeVolume;
  if (recipe.description) track.description = recipe.description;
  if (recipe.tags) track.tags = recipe.tags.join(', ');
  if (recipe.note) track.implementationNote = recipe.note;
  if (recipe.control === 'slider' && track.layers.length >= 2) {
    if (!fxOpen('rtpc')) { window.LayerPitchNotify.error(tr('importRecipeSliderClosed')); return; }
    // Une couche écartée dans la fenêtre change le nombre de zones : les limites dictées ne valent plus, découpage égal.
    const points = (recipe.sliderPoints || []).length === track.layers.length - 1 ? recipe.sliderPoints.map(v => v / 100) : [];
    track.fxSliders = [{ id: genId(), label: recipe.sliderLabel || tr('importRecipeSliderName'), defaultValue: recipe.sliderStart !== undefined ? recipe.sliderStart / 100 : 1,
      smoothSec: 0.15, visible: true, bindings: [], thresholds: [], intensity: { bounds: points } }];
  }
}
// Ce que la fenêtre de confirmation montre de la fiche, pour que le compositeur le voie AVANT de créer le morceau.
function recipeSummaryHtml(recipe) {
  const bits = [];
  if (recipe.loops) {
    bits.push(tr('importRecipeLoops', { n: recipe.loops.length }));
    const sw = recipe.loops.filter(l => l.switch).length, det = recipe.loops.filter(l => l.detour).length, ret = recipe.loops.filter(l => l.autoReturn).length;
    if (sw) bits.push(tr('importRecipeSwitch', { n: sw }));
    if (det) bits.push(tr('importRecipeDetours', { n: det }));
    if (ret) bits.push(tr('importRecipeReturns', { n: ret }));
  }
  if (recipe.loop !== undefined) bits.push(tr(recipe.loop ? 'importRecipeLooped' : 'importRecipeOnce'));
  if (recipe.freeLayers) bits.push(tr('importRecipeFree'));
  if (recipe.slots) bits.push(tr('importRecipeSlots', { n: recipe.slots.length }));
  if (recipe.pools) bits.push(tr('importRecipePools', { n: recipe.pools.length }));
  if (recipe.intro) bits.push(tr('importRecipeHasIntro'));
  if (recipe.outro) bits.push(tr('importRecipeHasOutro'));
  if (recipe.control) bits.push(tr(recipe.control === 'slider' ? 'importRecipeSlider' : 'importRecipeButtons'));
  if (recipe.loopEngine) bits.push(tr(recipe.loopEngine === 'simple' ? 'importRecipeSimple' : 'importRecipeQuantized'));
  if (recipe.bpm) bits.push(recipe.bpm + ' BPM');
  if (recipe.loopEndBar) bits.push(tr('importRecipeLoop', { from: (recipe.introBars || 0) + 1, to: recipe.loopEndBar }));
  if (typeof recipe.loopCount === 'number') bits.push(tr('importRecipeCount', { n: recipe.loopCount }));
  if (recipe.normalizeVolume) bits.push(tr('importRecipeNormalize'));
  if (recipe.tags) bits.push(recipe.tags.join(', '));
  return bits.length ? '<br><strong>' + tr('importRecipeIntro') + '</strong> ' + escapeHtml(bits.join(' · ')) : '';
}
// Vertical : une couche par fichier. Rien n'est supposé : chaque fichier est une couche, sauf ceux que le compositeur écarte.
// Morceau statique : l'unique fichier devient la piste ; titre, tempo et mesures lus dans son nom comme au choix d'un fichier.
function importFolderAsStatic(title, files, recipe) {
  const f = files[0];
  const track = newFolderImportTrack(title, 'static');
  const layer = { id: genId(), label: titleFromFilenameStrippingHints(f.name), remoteFile: null, pendingFile: f };
  track.layers.push(layer);
  applyStaticFileNameHints(track, f);
  if (recipe) { // mêmes réglages de boucle que les couches additives ; « loop » est propre au statique
    applyVerticalRecipe(track, [f], recipe);
    if (recipe.loop !== undefined) track.loopable = recipe.loop;
  }
  registerImportedTrack(track, 1);
  probeImportedDurations(track, [[layer, f]]);
}
// Plusieurs morceaux statiques d'un coup (01/12, demande de Jules-Antoine) : un morceau par fichier, titre / tempo / mesures lus
// dans chaque nom. Les durées sont décodées l'une après l'autre : un gros lot n'ouvre pas des dizaines d'AudioContext à la fois.
function importFilesAsStaticTracks(files) {
  const pairs = files.map(f => {
    const track = newFolderImportTrack(titleFromFilenameStrippingHints(f.name), 'static');
    const layer = { id: genId(), label: track.title, remoteFile: null, pendingFile: f };
    track.layers.push(layer);
    applyStaticFileNameHints(track, f);
    library.push(track);
    return { track, layer, f };
  });
  manageLibrarySelectedId = pairs[0].track.id;
  hasUnsavedEdits = true;
  trackBackstageEvent('track_add', { via: 'folder_import', mode: 'static', count: files.length, batch: true });
  renderLibrary();
  if (blockTracksRefresh) blockTracksRefresh(); packTracksRefreshers.forEach(fn => fn());
  window.LayerPitchNotify.info(tr('importStaticBatchDone', { n: files.length }));
  const done = activeFolderImport; activeFolderImport = null;
  if (done) done(pairs.map(p => p.track));
  (async () => {
    for (const { track, layer, f } of pairs) {
      layer.duration = await probeAudioDuration(f);
      recomputeTrackDuration(track);
      renderLibrary();
    }
  })();
}
function importFolderAsVertical(title, files, recipe) {
  if (recipe && recipe.layers) { // ordre dicté des couches
    const rank = new Map(recipe.layers.map((l, i) => [l.file, i]));
    files = files.slice().sort((a, b) => rank.get(recipeFileKey(a.name)) - rank.get(recipeFileKey(b.name)));
  }
  openRoleGridDialog({
    title: tr('importFolderGroupedTitle', { title }), files, requiredRole: 'layer',
    summary: tr('importFolderVerticalSummary', { files: files.length }) + (recipe ? recipeSummaryHtml(recipe) : ''),
    roles: [{ value: 'layer', label: tr('importFolderRoleLayer') }, { value: 'skip', label: tr('vrsBatchSkipOption') }],
    defaultRole: () => 'layer',
    onConfirm: st => {
      const chosen = files.filter((f, i) => st.roles[i] === 'layer');
      const track = newFolderImportTrack(title, 'vertical');
      chosen.forEach(f => track.layers.push({ id: genId(), label: titleFromFilenameStrippingHints(f.name), remoteFile: null, pendingFile: f }));
      if (recipe) applyVerticalRecipe(track, chosen, recipe);
      registerImportedTrack(track, chosen.length);
      probeImportedDurations(track, track.layers.map((l, i) => [l, chosen[i]]));
      // Boucle dictée : rien à proposer ; moteur simple ou intro dictée : le tempo seul (les mesures des noms ne l'écrasent pas).
      if (!(recipe && recipe.loopEndBar)) offerTrackTempoFromFilenames(track, chosen, !(recipe && (recipe.loopEngine === 'simple' || recipe.introBars)));
    }
  });
}

// Une boucle nommée d'embranchement, avec sa transition (facultative) -- partagée entre l'import de dossier et le dépôt
// groupé « + Boucle » de l'éditeur (11/10). Mesures d'intro (« intro2M ») : le rebouclage est posé après elles.
function makeEmbranchementLoop(track, file, transitionFile, isInitial) {
  const h = parseAudioFilenameHints(file.name), intro = parseIntroBarsHint(file.name);
  const loop = {
    id: genId(), label: titleFromFilenameStrippingHints(file.name), bars: h.bars || 8, isInitial: !!isInitial,
    remoteFile: null, pendingFile: file, switchQuantize: 'immediate', autoReturnEnabled: false, autoReturnValue: 4, autoReturnUnit: 'bars',
    detourMode: 'once', endLoopButtonLabel: '', isDetour: false, cutStyle: 'fade', customCutFadeSec: null,
    transition: transitionFile ? { label: titleFromFilenameStrippingHints(transitionFile.name), remoteFile: null, pendingFile: transitionFile } : null
  };
  if (intro) {
    loop.beatsPerBar = track.beatsPerBar || 4; loop.loopInBeat = intro * loop.beatsPerBar;
    // « 18M_intro2M » : 18 mesures au total, la boucle va de la mesure 3 à la mesure 18 (16 mesures).
    if (h.bars && h.bars > intro) loop.loopOutBeat = h.bars * loop.beatsPerBar;
  }
  return loop;
}
// Dépôt groupé sur les boucles d'un embranchement déjà créé : les « Transition #N » se rattachent à la boucle de même
// numéro (parmi les fichiers déposés, puis parmi les boucles existantes sans transition) ; renvoie ce qui a été fait.
function addFilesToEmbranchementLoops(track, files) {
  const loopFiles = files.filter(f => !isTransitionFile(f.name));
  const added = [], attached = [];
  let leftovers;
  if (loopFiles.length) {
    const paired = pairLoopsWithTransitions(files);
    // Les boucles déjà présentes mais sans fichier (ex. « Boucle 1 » créée avec « + Boucle ») reçoivent d'abord les
    // premiers fichiers, dans l'ordre, au lieu de rester vides pendant que le lot crée des boucles à la suite.
    const emptyLoops = track.loops.filter(l => !l.pendingFile && !l.remoteFile);
    paired.pairs.forEach((pr, i) => {
      const target = emptyLoops[i];
      const made = makeEmbranchementLoop(track, pr.loop, pr.transition, track.loops.length === 0 && added.length === 0);
      if (target) {
        // On garde l'identité de la boucle (id, rôle de référence) et on lui donne le contenu lu dans le fichier.
        const keep = { id: target.id, isInitial: target.isInitial };
        Object.keys(target).forEach(k => { delete target[k]; });
        Object.assign(target, made, keep);
        added.push({ loop: target, file: pr.loop, transition: pr.transition });
      } else {
        track.loops.push(made); added.push({ loop: made, file: pr.loop, transition: pr.transition });
      }
    });
    leftovers = paired.unassigned || [];
  } else {
    leftovers = files.filter(f => isTransitionFile(f.name)); // seulement des transitions : pour les boucles déjà là
  }
  // Transitions sans boucle déposée avec elles : rattachées aux boucles existantes sans transition, par numéro puis par ordre.
  leftovers.forEach(t => {
    const n = folderImportNumber(t.name);
    const free = track.loops.filter(l => !(l.transition && (l.transition.pendingFile || l.transition.remoteFile)));
    const target = (n && free.find(l => folderImportNumber(l.label) === n)) || free[0];
    if (!target) return;
    target.transition = { label: titleFromFilenameStrippingHints(t.name), remoteFile: null, pendingFile: t };
    attached.push({ loop: target, file: t });
  });
  return { added, attached };
}
if (typeof window !== 'undefined') window.addFilesToEmbranchementLoops = addFilesToEmbranchementLoops;
function buildEmbranchementTrack(title, pairs) {
  const track = newFolderImportTrack(title, 'embranchement-vertical');
  pairs.forEach((pr, i) => track.loops.push(makeEmbranchementLoop(track, pr.loop, pr.transition, i === 0)));
  return track;
}
function finishEmbranchementImport(track, pairs, files, dictatedTempo) {
  registerImportedTrack(track, files.length);
  probeImportedDurations(track, track.loops.map((l, i) => [l, pairs[i].loop]));
  track.loops.forEach((l, i) => { if (l.transition && pairs[i].transition) probeAudioDuration(pairs[i].transition).then(dur => { l.transition.duration = dur; renderLibrary(); }); });
  if (!dictatedTempo) offerTrackTempoFromFilenames(track, pairs.map(p => p.loop), false);
}
// Embranchement : grille de rôles (boucle / transition / ne pas importer) ; les transitions sont rattachées par le numéro
// commun, sinon par l'ordre, et le compositeur corrige chaque rattachement et choisit la boucle de départ.
// Réglages dictés posés sur le morceau construit ; chaque boucle est retrouvée par son fichier (le compositeur a pu en changer le rôle).
function applyEmbranchementRecipe(track, loopFiles, recipe) {
  if (recipe.bpm) track.bpm = recipe.bpm;
  if (recipe.beatsPerBar) track.beatsPerBar = recipe.beatsPerBar;
  if (recipe.normalizeVolume !== undefined) track.normalizeVolume = recipe.normalizeVolume;
  if (recipe.description) track.description = recipe.description;
  if (recipe.tags) track.tags = recipe.tags.join(', ');
  if (recipe.note) track.implementationNote = recipe.note;
  const byFile = new Map((recipe.loops || []).map(l => [l.file, l]));
  track.loops.forEach((loop, i) => {
    const r = byFile.get(recipeFileKey(loopFiles[i].name));
    if (!r) return;
    if (r.name) loop.label = r.name;
    if (r.bars) loop.bars = r.bars;
    if (r.switch) loop.switchQuantize = r.switch;
    if (r.cut) loop.cutStyle = r.cut;
    if (loop.isInitial) return; // détour et retour automatique n'existent pas pour la boucle de départ
    if (r.detour) { loop.isDetour = true; loop.detourMode = r.detourMode || 'once'; }
    if (r.autoReturn) { loop.autoReturnEnabled = true; loop.autoReturnValue = r.autoReturn.after; loop.autoReturnUnit = r.autoReturn.unit; }
  });
}
function importFolderAsEmbranchement(title, files, recipe) {
  const dictated = new Map(((recipe && recipe.loops) || []).map(l => [l.file, l]));
  const dictatedTransitions = new Set([...dictated.values()].map(l => l.transition).filter(Boolean));
  const roleFor = f => {
    if (dictated.size) return dictatedTransitions.has(recipeFileKey(f.name)) ? 'transition' : 'loop';
    return isTransitionFile(f.name) && files.some(x => !isTransitionFile(x.name)) ? 'transition' : 'loop';
  };
  function recompute(st) { // rattachement par défaut, recalculé à chaque changement de rôle
    const loops = files.filter((f, i) => st.roles[i] === 'loop');
    const trans = files.filter((f, i) => st.roles[i] === 'transition');
    const paired = pairLoopsWithTransitions(loops.concat(trans).map(f => f));
    st.loops = loops; st.trans = trans;
    st.choice = loops.map(l => {
      const pr = (paired.pairs || []).find(x => x.loop === l);
      return pr && pr.transition ? trans.indexOf(pr.transition) : -1;
    });
    st.initial = 0;
    if (dictated.size) { // rattachements et boucle de départ dictés, à la place des rapprochements par le nom
      loops.forEach((l, i) => {
        const r = dictated.get(recipeFileKey(l.name));
        if (!r) return;
        st.choice[i] = r.transition ? trans.findIndex(t => recipeFileKey(t.name) === r.transition) : -1;
        if (r.initial) st.initial = i;
      });
    }
  }
  const extra = st => {
    if (!st.loops.length) return '';
    return `<div class="vrs-batch-group"><div class="vrs-batch-group-head"><strong>${tr('importFolderEmbrPairsTitle')}</strong></div>
      <div class="hint-inline">${tr('importFolderEmbrPairsHint')}</div>
      ${st.loops.map((l, i) => `
        <div class="vrs-batch-file">
          <span><label style="display:inline-flex;gap:6px;align-items:center"><input type="radio" name="rgInitial" data-rgx="initial" value="${i}"${st.initial === i ? ' checked' : ''} style="width:auto;margin:0">${escapeHtml(titleFromFilenameStrippingHints(l.name))}</label></span>
          <select data-rgx="trans" data-i="${i}">
            <option value="-1"${st.choice[i] === -1 ? ' selected' : ''}>${tr('importFolderEmbrNone')}</option>
            ${st.trans.map((t, k) => `<option value="${k}"${st.choice[i] === k ? ' selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
          </select>
        </div>`).join('')}
    </div>`;
  };
  openRoleGridDialog({
    title: tr('importFolderGroupedTitle', { title }), files, requiredRole: 'loop',
    summary: tr('importFolderEmbrGridSummary', { files: files.length }) + (recipe ? recipeSummaryHtml(recipe) : ''),
    roles: [{ value: 'loop', label: tr('importFolderRoleLoop') }, { value: 'transition', label: tr('importFolderRoleTransition') }, { value: 'skip', label: tr('vrsBatchSkipOption') }],
    defaultRole: roleFor,
    onRolesChanged: recompute,
    extraHtml: extra,
    onExtraChange: (t, st) => {
      if (t.dataset.rgx === 'initial') st.initial = +t.value;
      else if (t.dataset.rgx === 'trans') st.choice[+t.dataset.i] = +t.value;
    },
    onConfirm: st => {
      const pairs = st.loops.map((l, i) => ({ loop: l, transition: st.choice[i] >= 0 ? st.trans[st.choice[i]] : null }));
      const track = buildEmbranchementTrack(title, pairs);
      track.loops.forEach((l, i) => { l.isInitial = i === st.initial; });
      if (recipe) applyEmbranchementRecipe(track, st.loops, recipe);
      finishEmbranchementImport(track, pairs, st.loops.concat(pairs.map(p => p.transition).filter(Boolean)), !!(recipe && recipe.bpm));
    }
  });
}

// Fiche -> groupes de la fenêtre, avec les vrais fichiers ; le compositeur les corrige à l'écran avant de valider.
function recipeGroupsGuess(files, list, recipe) {
  const byName = new Map(files.map(f => [recipeFileKey(f.name), f]));
  return { intro: byName.get(recipe.intro) || null, outro: byName.get(recipe.outro) || null,
    groups: list.map(g => ({ label: g.name, silent: !!g.silent, files: g.files.map(n => byName.get(n)).filter(Boolean) })) };
}
// Réglages d'un groupe retrouvés par ses fichiers (le compositeur a pu renommer le groupe).
function recipeGroupFor(list, group) {
  return list.find(r => group.files.some(f => r.files.includes(recipeFileKey(f.name)))) || null;
}
function applyRecipeCommon(track, recipe) {
  if (recipe.normalizeVolume !== undefined) track.normalizeVolume = recipe.normalizeVolume;
  if (recipe.description) track.description = recipe.description;
  if (recipe.tags) track.tags = recipe.tags.join(', ');
  if (recipe.note) track.implementationNote = recipe.note;
}
function applySequentialRecipe(track, slotFiles, recipe) {
  applyRecipeCommon(track, recipe);
  if (recipe.bpm) track.bpm = recipe.bpm;
  if (recipe.beatsPerBar) track.beatsPerBar = recipe.beatsPerBar;
  track.segmentSlots.forEach((slot, i) => {
    const r = recipeGroupFor(recipe.slots, slotFiles[i]);
    if (!r) return;
    if (r.bpm) slot.bpm = r.bpm;
    if (r.cut) slot.cutStyle = r.cut;
    if (r.noRepeat !== undefined) slot.avoidImmediateRepeat = r.noRepeat;
  });
}
function applyRandomRecipe(track, section, recipe) {
  applyRecipeCommon(track, recipe);
  if (recipe.freeLayers) { // même réserve que la case à l'écran (réservée aux admins)
    if (currentUserIsAdmin) section.freeLayers = true; else window.LayerPitchNotify.info(tr('importRecipeFreeClosed'));
  }
  if (recipe.bpm) section.bpm = recipe.bpm;
  if (recipe.beatsPerBar) section.beatsPerBar = recipe.beatsPerBar;
  const bpb = section.beatsPerBar || 4;
  if (recipe.introBars) section.loopInBeat = recipe.introBars * bpb;
  if (recipe.loopEndBar) section.loopOutBeat = recipe.loopEndBar * bpb;
}
function importFolderAsVerticalRandom(title, files, recipe) {
  const guess = recipe && recipe.pools ? recipeGroupsGuess(files, recipe.pools, recipe) : groupFilesByNameFamily(files, true);
  const found = firstFilenameHints(files);
  openGroupedDropDialog({
    files, groupKind: 'pool', withIntroOutro: true, withSilent: true,
    title: tr('importFolderGroupedTitle', { title }),
    groups: guess.groups, intro: guess.intro, outro: guess.outro, note: recipe ? recipeSummaryHtml(recipe) : '',
    checks: found && !(recipe && recipe.bpm) ? [{ id: 'hints', checked: true, text: tr('vrsBatchApplyHintsLabel', { hints: hintsText(found.hints), file: escapeHtml(found.file.name) }) }] : [],
    confirmLabel: tr('importFolderConfirmBtn'),
    onConfirm: res => {
      const track = newFolderImportTrack(title, 'vertical-random');
      const section = { id: genId(), label: '', bars: 8, pools: [] };
      track.sections.push(section);
      registerImportedTrack(track, files.length);
      applyVrsBatchDrop(track, section, files, res, res.checks.hints && found ? found.hints : null);
      if (recipe) applyRandomRecipe(track, section, recipe);
    }
  });
}
function importFolderAsSequential(title, files, recipe) {
  const guess = recipe && recipe.slots ? recipeGroupsGuess(files, recipe.slots, recipe) : groupFilesBySequentialSlot(files);
  const found = firstFilenameHints(files);
  openGroupedDropDialog({
    files, groupKind: 'pool', withIntroOutro: true, withSilent: false,
    labels: { summary: 'importFolderSlotsSummary', option: 'importFolderSlotOption', fallback: 'importFolderSlotFallback', empty: 'importFolderSlotEmpty', placeholder: 'slotNamePlaceholder', addGroup: 'addSegmentSlotBtn' },
    title: tr('importFolderGroupedTitle', { title }),
    groups: guess.groups, intro: guess.intro, outro: guess.outro, note: recipe ? recipeSummaryHtml(recipe) : '',
    checks: found && found.hints.bpm && !(recipe && recipe.bpm) ? [{ id: 'hints', checked: true, text: tr('hintsConfirmTrackBpm', { bpm: found.hints.bpm, file: escapeHtml(found.file.name) }) }] : [],
    confirmLabel: tr('importFolderConfirmBtn'),
    onConfirm: res => {
      const track = newFolderImportTrack(title, 'sequential');
      const touched = [];
      res.groups.forEach(g => {
        const slot = { id: genId(), label: g.label, avoidImmediateRepeat: true, alternatives: [] };
        g.files.forEach(f => {
          const h = parseAudioFilenameHints(f.name);
          if (h.bpm && !slot.bpm) slot.bpm = h.bpm;
          slot.alternatives.push({ label: titleFromFilenameStrippingHints(f.name), bars: h.bars || 8, remoteFile: null, pendingFile: f });
          touched.push(f);
        });
        track.segmentSlots.push(slot);
      });
      if (res.intro) {
        const h = parseAudioFilenameHints(res.intro.name);
        track.intro.pendingFile = res.intro; track.intro.label = titleFromFilenameStrippingHints(res.intro.name);
        if (h.bars) track.intro.bars = h.bars;
        if (h.bpm) track.intro.bpm = h.bpm;
        touched.push(res.intro);
      }
      if (res.outro) { track.outro.pendingFile = res.outro; track.outro.label = titleFromFilenameStrippingHints(res.outro.name); touched.push(res.outro); }
      if (res.checks.hints && found && found.hints.bpm) track.bpm = found.hints.bpm;
      if (recipe) applySequentialRecipe(track, res.groups, recipe);
      registerImportedTrack(track, files.length);
      Promise.all(touched.map(probeAudioDuration)).then(durs => {
        const maxDur = Math.max(0, ...durs);
        if (maxDur > (track.duration || 0)) { track.duration = maxDur; renderLibrary(); }
      });
    }
  });
}

// Fenêtre 1 : titre + structure (proposition pré-sélectionnée, avec sa raison). Aucune écriture avant « Continuer ».
function openFolderImportDialog(folder) {
  const files = folder.files || [];
  if (!files.length) { window.LayerPitchNotify.info(tr('importFolderNoAudio')); return; }
  const guess = guessFolderStructure(folder.name, files);
  // Aucun indice dans les noms (why = 'default') : pas de présélection, la structure doit être choisie (11/10, retour de
  // Jules-Antoine : « le moteur croit toujours que c'est du layering »). Le défaut vertical n'est qu'un repli interne.
  // Décision du 11/10 : on ne présélectionne QUE si le nom du dossier le dit ; toute autre devinette est une suggestion
  // affichée, que le compositeur accepte d'un clic (chaque compositeur nomme ses fichiers à sa manière).
  // Dossier déposé par un assistant (3/11) : la structure qu'il propose est présélectionnée, modifiable comme toute proposition.
  const preset = folder.presetMode || null;
  if (preset) { guess.mode = preset; guess.why = 'assistant'; }
  activeFolderImport = folder.onRegistered || null; // un import manuel ultérieur n'efface jamais une zone d'attente
  const noClue = !preset && guess.why !== 'name';
  const state = { mode: noClue ? '' : guess.mode, title: folder.name || titleFromFilenameStrippingHints(files[0].name) };
  const overlay = document.createElement('div');
  overlay.className = 'vrs-batch-overlay';
  const modal = document.createElement('div');
  modal.className = 'vrs-batch-modal';
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  const optionLabel = { 'static-batch': 'importStaticBatchOption', static: 'modeOptionStatic', 'vertical-random': 'modeOptionVerticalRandom', vertical: 'modeOptionVertical', sequential: 'modeOptionSequential', 'embranchement-vertical': 'modeOptionEmbranchementVertical' };
  const ignored = folder.ignored || [];
  modal.innerHTML = `
    <h3>${tr('importFolderTitle')}</h3>
    <div class="hint-inline">${tr('importFolderSummary', { files: files.length, folder: escapeHtml(folder.name || '…') })}</div>
    <div class="vrs-batch-body">
      <div data-fi-wrap="title"><label>${tr('importFolderTitleLabel')}</label>
      <input type="text" data-fi="title" value="${escapeAttr(state.title)}"></div>
      <label style="margin-top:12px">${tr('importFolderStructureLabel')}</label>
      <select data-fi="mode">${noClue ? `<option value="" selected>${tr('importFolderChoosePlaceholder')}</option>` : ''}${[files.length === 1 ? 'static' : 'static-batch', ...FOLDER_IMPORT_MODES].map(m => `<option value="${m}"${m === state.mode ? ' selected' : ''}>${tr(optionLabel[m], { n: files.length })}</option>`).join('')}</select>
      <div class="hint-inline">${!noClue ? tr('importFolderGuess', { why: tr(preset ? 'importFolderWhy_assistant' : 'importFolderWhy_name') })
        : (guess.why === 'default' ? tr('importFolderNoClue')
        : (guess.why === 'transitionsUnclear' ? tr('importFolderNoClueTransition')
        : tr('importFolderSuggestion', { mode: tr(optionLabel[guess.mode]), why: tr('importFolderWhy_' + guess.why) })))}
        ${noClue && guess.why !== 'default' && guess.why !== 'transitionsUnclear' ? `<button class="btn btn-small" type="button" data-fi-btn="suggest" style="margin-left:6px">${tr('importFolderUseSuggestion')}</button>` : ''}</div>
      ${noClue ? `
        <div class="vrs-batch-group" style="margin-top:12px">
          <div class="vrs-batch-group-head"><strong>${tr('importFolderWhatAreTheyTitle')}</strong></div>
          ${[...(files.length > 1 ? [['static-batch', 'importFolderWhatSeparate']] : []), ['vertical-random', 'importFolderWhatRandom'], ['vertical', 'importFolderWhatLevels'], ['sequential', 'importFolderWhatSteps'], ['embranchement-vertical', 'importFolderWhatLoops']].map(([m, k]) => `
            <label class="vrs-batch-check"><input type="radio" name="fiWhat" data-fi-radio="${m}" style="width:auto;margin:0"><span>${tr(k)}</span></label>`).join('')}
        </div>` : ''}
      ${ignored.length ? `<div class="hint-inline" style="color:#b45309;margin-top:10px">${tr('importFolderIgnored', { list: escapeHtml(ignored.map(s => `${s.name} (${s.count})`).join(', ')) })}</div>` : ''}
      <div class="hint-inline" style="margin-top:10px">${tr('importFolderDraftNote')}</div>
    </div>
    <div class="actions vrs-batch-actions">
      <button class="btn btn-small" type="button" data-fi-btn="cancel">${tr('cancel')}</button>
      <button class="btn btn-small btn-primary" type="button" data-fi-btn="go"${noClue ? ' disabled' : ''}>${tr('importFolderContinue')}</button>
    </div>`;
  const syncTitle = () => { modal.querySelector('[data-fi-wrap="title"]').hidden = state.mode === 'static-batch'; }; // chaque morceau prend le nom de son fichier
  syncTitle();
  modal.addEventListener('input', e => { if (e.target.dataset.fi === 'title') state.title = e.target.value; });
  modal.addEventListener('change', e => {
    if (e.target.dataset.fiRadio) { // réponse en langage clair : règle la structure (et la liste ci-dessus)
      state.mode = e.target.dataset.fiRadio;
      modal.querySelector('[data-fi="mode"]').value = state.mode;
      modal.querySelector('[data-fi-btn="go"]').disabled = false;
      syncTitle();
      return;
    }
    if (e.target.dataset.fi !== 'mode') return;
    state.mode = e.target.value;
    modal.querySelectorAll('[data-fi-radio]').forEach(r => { r.checked = r.dataset.fiRadio === state.mode; });
    modal.querySelector('[data-fi-btn="go"]').disabled = !state.mode;
    syncTitle();
  });
  modal.addEventListener('click', e => {
    const b = e.target.closest('[data-fi-btn]');
    if (!b) return;
    if (b.dataset.fiBtn === 'cancel') { close(); return; }
    if (b.dataset.fiBtn === 'suggest') {
      state.mode = guess.mode;
      modal.querySelector('[data-fi="mode"]').value = guess.mode;
      modal.querySelector('[data-fi-btn="go"]').disabled = false;
      syncTitle();
      return;
    }
    if (!state.mode) return; // rien choisi : on ne devine pas à sa place
    close();
    const title = (state.title || '').trim() || tr('defaultTrackTitle');
    if (state.mode === 'static-batch') importFilesAsStaticTracks(files);
    else if (state.mode === 'static') importFolderAsStatic(title, files, state.mode === folder.presetMode ? folder.recipe : null);
    else if (state.mode === 'vertical-random') importFolderAsVerticalRandom(title, files, state.mode === folder.presetMode ? folder.recipe : null);
    else if (state.mode === 'sequential') importFolderAsSequential(title, files, state.mode === folder.presetMode ? folder.recipe : null);
    else if (state.mode === 'embranchement-vertical') importFolderAsEmbranchement(title, files, state.mode === folder.presetMode ? folder.recipe : null);
    // La fiche ne vaut que pour la structure pour laquelle elle a été écrite : changée à l'écran, elle est laissée de côté.
    else importFolderAsVertical(title, files, state.mode === folder.presetMode ? folder.recipe : null);
  });
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
}
if (typeof window !== 'undefined') window.openFolderImportDialog = openFolderImportDialog;

(function wireFolderImport() {
  const btn = document.getElementById('btnImportFolder');
  const input = document.getElementById('importFolderInput');
  const zone = document.getElementById('libraryFolderDrop');
  if (!btn || !input || !zone) return;
  btn.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { const folder = readFolderFromInput(input.files); input.value = ''; openFolderImportDialog(folder); });
  zone.addEventListener('dragover', e => {
    if (![...((e.dataTransfer && e.dataTransfer.types) || [])].includes('Files')) return;
    e.preventDefault(); zone.classList.add('drag-over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', e => {
    e.preventDefault(); e.stopPropagation(); // jamais d'ouverture du fichier par le navigateur
    zone.classList.remove('drag-over');
    if (!flagOpen('bulk_drop')) return;
    readDroppedFolder(e.dataTransfer).then(openFolderImportDialog)
      .catch(err => window.LayerPitchNotify.error(tr('importFolderReadError', { error: err && err.message ? err.message : String(err) })));
  });
})();
