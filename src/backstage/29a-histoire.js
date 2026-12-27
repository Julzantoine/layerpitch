/* ---------------- Bloc « Histoire guidée » (27/12) ----------------
   Éditeur du bloc { type:'story', id, trackId, endText, steps } : format et bornes dans src/player/13-histoire.js, rendu public
   dans src/reel/. Ajout sous le feu vert 'adreel_story' (14-connexion-abonnement-admin.js) ; un bloc déjà posé reste modifiable.
   Les actions proposées suivent ce que le lecteur sait piloter (wrapper.lpControl, 32-pause-reprise-lecture.js) : un morceau
   hybride-séquentiel ou d'un mode non lisible n'en propose aucune. */

// Toute la Bibliothèque (28/12) : ceux de l'AdReel d'abord, avec le titre que la page montrera (surcharge de l'AdReel comprise).
function storyTracks() {
  const own = trackIds.map(id => library.find(t => t.id === id)).filter(Boolean);
  const others = library.filter(t => !own.includes(t));
  return own.concat(others).map(t => ({ track: t, id: t.id, inReel: own.includes(t),
    title: (trackOverrides[t.id] && trackOverrides[t.id].title) || t.title || t.id }));
}

// Actions possibles pour un morceau : [{ group, label, action }].
function storyActionChoices(track) {
  const core = window.LayerPlayerCore;
  const out = [];
  if (track && track.mode === 'hybrid-sequential') return storyHybridChoices(track);
  if (!track || !['static', 'vertical', 'vertical-random', 'sequential', 'embranchement-vertical'].includes(track.mode)) return out;
  const add = (groupKey, label, action) => out.push({ group: tr(groupKey), label, action });
  if (track.mode === 'vertical' && (track.layers || []).length > 1) {
    track.layers.forEach((l, i) => {
      const name = (l && l.label) ? ' (' + l.label + ')' : '';
      add('storyGroupLayers', tr(i ? 'storyLayerUpTo' : 'storyLayerFirst', { n: i + 1 }) + name, { type: 'level', index: i });
    });
  }
  if (track.mode === 'embranchement-vertical' && (track.loops || []).length > 1) {
    track.loops.forEach((l, i) => add('storyGroupLoops', (l && l.label) || tr('storyLoopFallback', { n: i + 1 }), { type: 'level', index: i }));
  }
  if (track.mode === 'sequential') {
    (track.segmentSlots || []).forEach((sl, i) => add('storyGroupSlots', (sl && sl.label) || tr('storySlotFallback', { n: i + 1 }), { type: 'sequence', index: i }));
  }
  const events = core.expandTriggerSteps(track.fxTriggers || [])
    .filter(d => d && d.id && d.fx && core.fxTargetKeyFromTarget(d.target) && !d.stepOf);
  const eventLabel = (d, i) => d.label || tr('storyEventFallback', { n: i + 1 });
  events.forEach((d, i) => add('storyGroupEventsOn', tr('storyEventOn', { name: eventLabel(d, i) }), { type: 'event', eventId: String(d.id), on: true }));
  events.forEach((d, i) => add('storyGroupEventsOff', tr('storyEventOff', { name: eventLabel(d, i) }), { type: 'event', eventId: String(d.id), on: false }));
  const labels = Object.assign({}, track.sfxLabelOverrides, (trackOverrides[track.id] || {}).sfx);
  (track.sfxIds || []).map(id => sfxLibrary.find(s => s.id === id)).filter(Boolean)
    .forEach((s, i) => add('storyGroupSfx', labels[s.id] || s.title || 'Sfx ' + (i + 1), { type: 'sfx', sfxId: String(s.id) }));
  return out;
}

// Hybride à sections : aller à une section, puis les couches, événements et Sfx de chacune. L'indice est celui du lecteur
// (sections jouables seulement).
function storyHybridChoices(track) {
  const core = window.LayerPlayerCore;
  const sections = core.hybridPlayableSections(Object.assign({}, track, {
    sections: (track.sections || []).map(s => Object.assign({}, s, { track: s.track || library.find(t => t.id === s.trackId) }))
  }));
  const names = sections.map((s, i) => s.label || s.track.title || tr('storySectionFallback', { n: i + 1 }));
  const out = sections.map((s, i) => ({ group: tr('storyGroupSections'), label: tr('storySectionGo', { name: names[i] }), action: { type: 'section', index: i } }));
  sections.forEach((s, i) => storyActionChoices(s.track).filter(c => ['level', 'event', 'sfx'].includes(c.action.type))
    .forEach(c => out.push({ group: names[i] + ' — ' + c.group, label: c.label, action: Object.assign({}, c.action, { section: i }) })));
  return out;
}

function storyActionKey(a) {
  return a ? JSON.stringify([a.type, a.index, a.eventId, a.sfxId, a.on, a.section]) : '';
}

function storyBlockSummary(block) {
  const chosen = storyTracks().find(t => t.id === block.trackId);
  const n = (block.steps || []).length;
  return (chosen ? truncateSummary(chosen.title) : tr('storyNoTrackSummary')) + ' · ' + trCount(n, 'storyStepSingular', 'storyStepPlural');
}

function buildStoryBlockCard(block) {
  const core = window.LayerPlayerCore;
  Object.assign(block, core.normalizeStoryBlock(block));
  const { card, body } = makeCardShell(block);
  // Zone à part : buildCardForBlock ajoute ensuite « Apparence de ce bloc » dans body, qu'un rendu ne doit pas effacer.
  const main = document.createElement('div');
  body.appendChild(main);
  let signature = '';
  // Ce qui, venant d'ailleurs (bloc Musique, Bibliothèque), oblige à redessiner : la liste des morceaux et des actions possibles.
  const currentSignature = () => {
    const tracks = storyTracks();
    const chosen = tracks.find(t => t.id === block.trackId);
    return JSON.stringify([tracks.map(t => [t.id, t.title]), block.trackId, chosen ? storyActionChoices(chosen.track) : null]);
  };
  const changed = redraw => {
    hasUnsavedEdits = true;
    if (redraw) render();
    refreshAllBlockSummaries();
  };

  function actionRowHtml(action, si, ai, choices) {
    const key = storyActionKey(action);
    const known = choices.some(c => storyActionKey(c.action) === key);
    let options = '', group = null;
    choices.forEach((c, i) => {
      if (c.group !== group) { options += (group === null ? '' : '</optgroup>') + `<optgroup label="${escapeAttr(c.group)}">`; group = c.group; }
      options += `<option value="${i}"${storyActionKey(c.action) === key ? ' selected' : ''}>${escapeHtml(c.label)}</option>`;
    });
    if (group !== null) options += '</optgroup>';
    return `<div style="display:flex;gap:6px;margin-top:6px">
      <select data-story="action" data-si="${si}" data-ai="${ai}" style="flex:1;min-width:0">
        ${known ? '' : `<option value="" selected>${tr('storyActionMissing')}</option>`}${options}
      </select>
      <button type="button" class="btn btn-icon" data-story="removeAction" data-si="${si}" data-ai="${ai}" title="${tr('storyRemoveAction')}" aria-label="${tr('storyRemoveAction')}"><span class="lp-i lp-i-x" aria-hidden="true"></span></button>
    </div>`;
  }

  function stepHtml(step, si, choices) {
    const iconBtn = (act, icon, key, disabled, extra) => `<button type="button" class="btn btn-icon${extra || ''}" data-story="${act}" data-si="${si}" title="${tr(key)}" aria-label="${tr(key)}"${disabled ? ' disabled' : ''}><span class="lp-i lp-i-${icon}" aria-hidden="true"></span></button>`;
    return `<div class="list-block" data-story-step="${si}">
      <div class="list-block-head">
        <strong>${tr('storyStepTitle', { n: si + 1 })}</strong>
        <div style="display:flex;gap:4px">
          ${iconBtn('up', 'chevron-up', 'storyMoveUp', si === 0)}
          ${iconBtn('down', 'chevron-down', 'storyMoveDown', si === block.steps.length - 1)}
          ${iconBtn('removeStep', 'x', 'storyRemoveStep', false, ' btn-danger')}
        </div>
      </div>
      <label>${tr('storyImageLabel')}</label>
      <div data-story-image="${si}"></div>
      ${step.image || step.pendingImage ? `<div class="actions"><button type="button" class="btn btn-small" data-story="removeImage" data-si="${si}">${tr('removeImageBtn')}</button></div>` : ''}
      <label>${tr('storyTextLabel')}</label>
      <textarea data-story="text" data-si="${si}" rows="2" maxlength="300">${escapeHtml(step.text)}</textarea>
      <div class="row">
        <div><label>${tr('storyButtonLabel')}</label><input type="text" data-story="button" data-si="${si}" maxlength="60" value="${escapeAttr(step.button)}"></div>
        <div><label>${tr('storyClicksLabel')}</label><input type="number" data-story="clicks" data-si="${si}" min="1" max="10" step="1" value="${step.clicks}"></div>
      </div>
      <label>${tr('storyActionsLabel')}</label>
      ${step.actions.map((a, ai) => actionRowHtml(a, si, ai, choices)).join('')}
      ${choices.length && step.actions.length < 8 ? `<div class="actions"><button type="button" class="btn btn-small" data-story="addAction" data-si="${si}">${tr('storyAddAction')}</button></div>` : ''}
    </div>`;
  }

  function render() {
    const tracks = storyTracks();
    const chosen = tracks.find(t => t.id === block.trackId);
    const choices = chosen ? storyActionChoices(chosen.track) : [];
    signature = currentSignature();
    main.innerHTML = `
      <div class="hint-inline">${tr('storyHint')}</div>
      <label>${tr('storyTrackLabel')}</label>
      ${chosen ? `<div class="layer-row" data-story-current><span style="flex:1">${escapeHtml(chosen.title)}</span></div>` : ''}
      ${block.trackId && !chosen ? `<div class="hint-inline hint-keep">${tr('storyTrackMissing')}</div>` : ''}
      <div data-story-picker></div>
      ${tracks.length ? '' : `<div class="hint-inline hint-keep">${tr('storyNoTracks')}</div>`}
      ${chosen && !choices.length ? `<div class="hint-inline hint-keep">${tr('storyNoActions')}</div>` : ''}
      ${choices.some(c => c.action.type === 'sequence') ? `<div class="hint-inline">${tr('storySlotHint')}</div>` : ''}
      <div style="margin-top:10px">${block.steps.map((s, si) => stepHtml(s, si, choices)).join('')}</div>
      ${block.steps.length < 40 ? `<div class="actions"><button type="button" class="btn btn-small" data-story="addStep">${tr('storyAddStep')}</button></div>` : ''}
      <label>${tr('storyEndLabel')}</label>
      <textarea data-story="endText" rows="2" maxlength="300">${escapeHtml(block.endText)}</textarea>
      <div class="actions"><button type="button" class="btn btn-small" data-story="test"${chosen && block.steps.length ? '' : ' disabled'}>${tr('storyTest')}</button></div>
      <div class="hint-inline">${tr('storyTestHint')}</div>
    `;
    main.querySelectorAll('[data-story-image]').forEach(host => {
      const step = block.steps[+host.dataset.storyImage];
      host.innerHTML = fileCtrlHtml(tr('chooseImage'));
      wireFileControl(host, 'image/*', () => step.pendingImage, () => step.image,
        f => { step.pendingImage = f; changed(false); setTimeout(render, 0); }, () => step.imageOriginalName);
    });
    // Même menu que le bloc Musique (recherche, dossiers, tri) ; les exemples n'y sont que dans l'AdReel d'exemple.
    const offered = new Set(exampleChoices(library, isExample(currentAdReelObj())).map(t => t.id));
    const items = tracks.filter(t => offered.has(t.id) || t.inReel).map(t => ({ id: t.id, title: t.title, folderId: t.track.folderId }));
    if (items.length) buildAddPicker(main.querySelector('[data-story-picker]'), items, libraryFolders,
      tr(chosen ? 'storyChangeTrack' : 'storyPickTrack'), id => { block.trackId = id; changed(true); });
  }
  const chosenChoices = () => {
    const chosen = storyTracks().find(t => t.id === block.trackId);
    return chosen ? storyActionChoices(chosen.track) : [];
  };

  main.addEventListener('input', e => {
    const d = e.target.dataset, step = block.steps[+d.si];
    if (d.story === 'endText') block.endText = e.target.value;
    else if (d.story === 'text' || d.story === 'button') step[d.story] = e.target.value;
    else if (d.story === 'clicks') step.clicks = Math.min(10, Math.max(1, Math.round(+e.target.value) || 1));
    else return;
    changed(false);
  });
  main.addEventListener('change', e => {
    const d = e.target.dataset;
    if (d.story === 'clicks') e.target.value = block.steps[+d.si].clicks; // valeur hors bornes ramenée à ce qui est gardé
    else if (d.story === 'action') {
      const choice = e.target.value === '' ? null : chosenChoices()[+e.target.value];
      if (!choice) return;
      block.steps[+d.si].actions[+d.ai] = Object.assign({}, choice.action);
      changed(true);
    }
  });
  main.addEventListener('click', e => {
    const btn = e.target.closest('button[data-story]');
    if (!btn) return;
    const act = btn.dataset.story, si = +btn.dataset.si, steps = block.steps;
    // Essai sans publier : l'aperçu du Backstage (rechargé à chaque changement), ouvert sur ce bloc (&story=).
    if (act === 'test') {
      const adreel = currentAdReelId === 'main' ? '' : `&adreel=${encodeURIComponent(currentAdReelId)}`;
      openPreview(`./index.html?preview=1${adreel}&lang=${currentLang()}&story=${encodeURIComponent(block.id)}`);
      return;
    }
    if (act === 'addStep') steps.push({ text: '', button: '', clicks: 1, actions: [] }); // à la fin : les étapes se suivent
    else if (act === 'removeStep') {
      const removed = steps.splice(si, 1)[0];
      undoRegister({ label: tr('storyStepTitle', { n: si + 1 }), kind: 'delete', undo() {
        if (block.steps !== steps || !blocks.includes(block)) return false;
        steps.splice(Math.min(si, steps.length), 0, removed);
        render();
        refreshAllBlockSummaries();
      } });
    }
    else if (act === 'up' && si > 0) [steps[si - 1], steps[si]] = [steps[si], steps[si - 1]];
    else if (act === 'down' && si < steps.length - 1) [steps[si + 1], steps[si]] = [steps[si], steps[si + 1]];
    else if (act === 'addAction') {
      const first = chosenChoices()[0];
      if (!first) return;
      steps[si].actions.push(Object.assign({}, first.action));
    }
    else if (act === 'removeImage') { delete steps[si].image; delete steps[si].imageOriginalName; delete steps[si].pendingImage; }
    else if (act === 'removeAction') steps[si].actions.splice(+btn.dataset.ai, 1);
    else return;
    changed(true);
  });

  card._storyRefresh = () => { if (currentSignature() !== signature) render(); };
  card.addEventListener('pointerenter', card._storyRefresh);
  render();
  return card;
}

document.getElementById('btnAddStoryBlock').addEventListener('click', () => {
  if (!(currentUserIsAdmin || flagOpen('adreel_story'))) return;
  const b = { id: genId(), type: 'story', trackId: trackIds.length === 1 ? trackIds[0] : null, endText: '', steps: [] };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'story' });
  layoutBlocks();
});
