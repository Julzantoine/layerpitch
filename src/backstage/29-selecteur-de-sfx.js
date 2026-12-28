/* ---------------- Sélecteur de Sfx (bibliothèque Sfx -> bloc "Sfx" d'un AdReel) ---------------- */
// allowExamples (4/11) : les Sfx d'exemple ne sont proposés que dans un morceau, le pack ou l'AdReel d'exemple (exampleChoices).
function buildSfxSelectorWidget(hostEl, selectedIds, onChange, allowExamples) {
  function render() {
    hostEl.innerHTML = '';
    if (sfxLibrary.length === 0) {
      hostEl.innerHTML = `<div class="hint">${tr('noSfxCreated')}</div>`;
      return;
    }
    selectedIds.slice().forEach((id, idx) => {
      const sfx = sfxLibrary.find(s => s.id === id);
      if (!sfx) return;
      const row = document.createElement('div');
      row.className = 'layer-row';
      row.innerHTML = `
        <span style="flex:1">${escapeAttr(sfx.title) || tr('sfxFallback', { n: idx + 1 })}</span>
        <button type="button" class="btn btn-icon" aria-label="${tr('moveUp')}" title="${tr('moveUp')}" data-sel-action="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}><span class="lp-i lp-i-arrow-up" aria-hidden="true"></span></button>
        <button type="button" class="btn btn-icon" aria-label="${tr('moveDown')}" title="${tr('moveDown')}" data-sel-action="down" data-idx="${idx}" ${idx === selectedIds.length - 1 ? 'disabled' : ''}><span class="lp-i lp-i-arrow-down" aria-hidden="true"></span></button>
        <button type="button" class="btn btn-icon btn-danger" data-sel-action="remove" data-idx="${idx}">${tr('removeBtn')}</button>
      `;
      hostEl.appendChild(row);
    });
    const unselected = exampleChoices(sfxLibrary.filter(s => !selectedIds.includes(s.id)), allowExamples);
    const addRow = document.createElement('div');
    addRow.style.marginTop = '8px';
    hostEl.appendChild(addRow);
    if (unselected.length) {
      buildAddPicker(addRow, unselected, sfxFolders, tr('addSfxOption'), id => { selectedIds.push(id); onChange(); render(); });
    } else {
      addRow.innerHTML = `<div class="hint-inline">${tr('allSfxIncluded')}</div>`;
    }
    hostEl.querySelectorAll('button[data-sel-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.selAction;
        const idx = parseInt(btn.dataset.idx, 10);
        if (action === 'up' && idx > 0) { const tmp = selectedIds[idx - 1]; selectedIds[idx - 1] = selectedIds[idx]; selectedIds[idx] = tmp; }
        else if (action === 'down' && idx < selectedIds.length - 1) { const tmp = selectedIds[idx + 1]; selectedIds[idx + 1] = selectedIds[idx]; selectedIds[idx] = tmp; }
        else if (action === 'remove') { selectedIds.splice(idx, 1); }
        onChange();
        render();
      });
    });
  }
  render();
  return render;
}
function buildSfxBlockCard(block) {
  const { card, body } = makeCardShell(block);
  body.innerHTML = `<div class="hint" style="margin-bottom:10px">${tr('sfxBlockHint')}</div><div data-role="selector"></div>`;
  const host = body.querySelector('[data-role="selector"]');
  if (!block.sfxIds) block.sfxIds = [];
  buildSfxSelectorWidget(host, block.sfxIds, () => { hasUnsavedEdits = true; refreshAllBlockSummaries(); }, isExample(currentAdReelObj()));
  return card;
}

function buildContactBlockCard(block) {
  const { card, body } = makeCardShell(block);
  body.innerHTML = `
    <label data-help="headerContactEmail">${tr('contactEmailLabel')}</label>
    <input type="text" data-role="email" placeholder="${tr('contactEmailPlaceholder')}">
    <div data-role="endpointHint"></div>
  `;
  const emailEl = body.querySelector('[data-role="email"]');
  const hintEl = body.querySelector('[data-role="endpointHint"]');
  function renderHint() {
    hintEl.innerHTML = hasContactFormEndpoint()
      ? `<div class="hint-inline">${tr('formspreeOkHint')}</div>`
      : `<div class="hint-inline" style="color:#b45309">${tr('noFormspreeWarning')}</div>`;
  }
  // Même propriété que le champ "Email de contact" du bloc Header (profile.contactEmail) --
  // affiché ici aussi (5 septembre, retour de Jules-Antoine : configurer le destinataire du bloc
  // Contact en éditant un tout autre bloc n'était pas intuitif) plutôt que dupliqué en deux valeurs
  // distinctes, pour rester la même adresse partout (mailto public du Header ET relais du formulaire).
  emailEl.value = profile.contactEmail || '';
  renderHint();
  emailEl.addEventListener('input', e => {
    profile.contactEmail = e.target.value;
    hasUnsavedEdits = true;
    renderHint();
    refreshAllBlockSummaries();
  });
  return card;
}

// Bloc « Réseaux sociaux » (28/09) : pas de nouvelle saisie, les liens viennent de la rubrique Réseaux sociaux
// (variable socials, une seule liste pour tous les AdReels) ; le bloc garde seulement les identifiants cochés. Changer
// un lien dans la rubrique change donc tous les AdReels qui l'affichent.
function socialsShownInBlock(block) {
  const chosen = new Set(block.socialIds || []);
  return socials.filter(s => chosen.has(s.id) && window.LayerPitchSocialIcons && window.LayerPitchSocialIcons.safeUrl(s.url));
}
function buildSocialsBlockCard(block) {
  const { card, body } = makeCardShell(block);
  if (!Array.isArray(block.socialIds)) block.socialIds = [];
  const Icons = window.LayerPitchSocialIcons;
  function render() {
    const chosen = new Set(block.socialIds);
    const rows = socials.map(s => {
      const href = Icons ? Icons.safeUrl(s.url) : '';
      const key = Icons ? Icons.detect(href, s.platform) : 'link';
      return `<label style="display:flex;align-items:center;gap:8px;font-weight:normal;margin:0 0 6px">
        <input type="checkbox" data-social-id="${escapeAttr(s.id)}" style="width:auto;margin:0" ${chosen.has(s.id) ? 'checked' : ''} ${href ? '' : 'disabled'}>
        ${Icons ? Icons.svg(key, 16) : ''}
        <span>${escapeHtml(tr('socialPlatform_' + s.platform))}</span>
        <span class="hint-inline" style="margin:0;word-break:break-all">${href ? escapeHtml(href.replace(/^https?:\/\//, '')) : tr('socialsBlockNoUrl')}</span>
      </label>`;
    }).join('');
    body.innerHTML = `<div class="hint-inline" style="margin:0 0 10px">${tr('socialsBlockHint')}</div>
      ${rows || `<div class="hint-inline" style="margin:0 0 8px">${tr('socialsBlockEmpty')}</div>`}
      <div class="actions"><button class="btn btn-small" type="button" data-role="goSocials">${tr('socialsBlockGoTo')}</button></div>`;
  }
  body.addEventListener('change', e => {
    const id = e.target.dataset.socialId;
    if (!id) return;
    const set = new Set(block.socialIds);
    if (e.target.checked) set.add(id); else set.delete(id);
    // Rangés dans l'ordre de la rubrique, pour que la page publique affiche le même ordre.
    block.socialIds = socials.map(s => s.id).filter(sid => set.has(sid));
    hasUnsavedEdits = true;
    refreshAllBlockSummaries();
  });
  body.addEventListener('click', e => { if (e.target.closest('[data-role="goSocials"]')) switchTab('socials'); });
  card._refreshSocials = render;
  render();
  return card;
}
// La rubrique Réseaux sociaux a changé (ajout, suppression, lien modifié) : les cartes des blocs suivent.
function refreshSocialsBlockCards() {
  blocks.forEach(b => { if (b.type === 'socials' && blockCards[b.id] && blockCards[b.id]._refreshSocials) blockCards[b.id]._refreshSocials(); });
  refreshAllBlockSummaries();
}

// Bloc invisible « Aperçu du lien » (22/11) : titre, description et image de la carte qu'affichent les messageries quand on colle le
// lien de CET AdReel. Rien ne s'affiche sur la page publique (le moteur d'affichage ignore ce type) ; get_share_preview le lit en
// priorité, avant le réglage du compte (rubrique Réseaux sociaux) puis le profil. Un seul par AdReel. L'image choisie attend la
// publication (block.pendingFile), comme les autres images, et est ajustée au format 1200 × 630 si la case est cochée.
function buildLinkPreviewBlockCard(block) {
  const { card, body } = makeCardShell(block);
  if (block.autoFit === undefined) block.autoFit = true;
  if (block.fitMode !== 'contain') block.fitMode = 'fill';
  if (!/^#[0-9a-f]{6}$/i.test(block.fitColor || '')) block.fitColor = '#ffffff';
  body.innerHTML = `<div class="hint-inline" style="margin:0 0 10px">${tr('linkPreviewBlockHint')}</div>
    <label>${tr('sharePreviewTitleLabel')}</label>
    <input type="text" data-role="lpTitle" maxlength="90">
    <label>${tr('sharePreviewDescLabel')}</label>
    <textarea data-role="lpDesc" rows="3" maxlength="200"></textarea>
    <label>${tr('sharePreviewImageLabel')}</label>
    <div data-role="lpImageCtrl"></div>
    <div class="hint-inline">${tr('sharePreviewImageHint')}</div>
    <label style="display:flex;align-items:flex-start;gap:8px;font-weight:normal;margin:10px 0 0"><input type="checkbox" data-role="lpAutoFit" style="width:auto;margin:2px 0 0 0"><span style="font-size:12px;line-height:1.5">${tr('sharePreviewAutoFitLabel')}</span></label>
    <select data-role="lpFitMode" style="max-width:360px;margin-top:6px"><option value="fill">${tr('sharePreviewFitFill')}</option><option value="contain">${tr('sharePreviewFitContain')}</option></select>
    <label data-role="lpFitColorWrap" style="display:flex;align-items:center;gap:6px;margin:6px 0 0;font-weight:normal;font-size:12px"><span>${tr('sharePreviewFitColorLabel')}</span><input type="color" data-role="lpFitColor" style="width:44px;padding:0"></label>
    <div data-role="lpMock" style="margin-top:12px;border:1px solid var(--border);border-radius:8px;overflow:hidden;max-width:420px;background:var(--bg-card, #fff)"></div>`;
  const $ = r => body.querySelector(`[data-role="${r}"]`);
  let pendingUrl = null;
  const redraw = () => {
    $('lpMock').innerHTML = sharePreviewMockHtml(block, block.pendingFile ? (pendingUrl || '') : '');
    $('lpFitMode').disabled = block.autoFit === false;
    $('lpFitColorWrap').style.display = block.fitMode === 'contain' && block.autoFit !== false ? 'flex' : 'none';
    refreshAllBlockSummaries();
  };
  const touch = () => { hasUnsavedEdits = true; redraw(); };
  $('lpTitle').value = block.title || ''; $('lpDesc').value = block.description || '';
  $('lpAutoFit').checked = block.autoFit !== false; $('lpFitMode').value = block.fitMode; $('lpFitColor').value = block.fitColor;
  $('lpTitle').addEventListener('input', e => { block.title = e.target.value; touch(); });
  $('lpDesc').addEventListener('input', e => { block.description = e.target.value; touch(); });
  $('lpAutoFit').addEventListener('change', e => { block.autoFit = e.target.checked; touch(); });
  $('lpFitMode').addEventListener('change', e => { block.fitMode = e.target.value; touch(); });
  $('lpFitColor').addEventListener('input', e => { block.fitColor = e.target.value; touch(); });
  const ctrl = $('lpImageCtrl');
  ctrl.innerHTML = fileCtrlHtml(tr('chooseSharePreviewImage'), `<button type="button" class="btn btn-small btn-danger" data-role="lpRemoveImage">${tr('removeSharePreviewImage')}</button>`);
  const rm = ctrl.querySelector('[data-role="lpRemoveImage"]');
  const refreshRm = () => { rm.hidden = !(block.pendingFile || block.image); };
  wireFileControl(ctrl, 'image/*', () => block.pendingFile || null, () => block.image || null, f => {
    if (pendingUrl) { URL.revokeObjectURL(pendingUrl); pendingUrl = null; }
    block.pendingFile = f || null;
    if (f) pendingUrl = URL.createObjectURL(f);
    refreshRm(); touch();
  }, () => block.imageOriginalName || null);
  refreshRm();
  rm.addEventListener('click', () => {
    // L'image publiée est effacée du stockage à la prochaine publication (file d'orphelins), comme pour le réglage du compte.
    if (block.image) queueR2Delete('images/' + block.image);
    block.image = null; block.imageOriginalName = null; block.pendingFile = null;
    if (pendingUrl) { URL.revokeObjectURL(pendingUrl); pendingUrl = null; }
    fillCtrl(); refreshRm(); touch();
  });
  function fillCtrl() { const st = ctrl.querySelector('[data-role="fileStatus"]'); if (st) updateFileStatus(st, null, null, null); }
  redraw();
  return card;
}

function buildVideoCard(block) {
  const { card, body } = makeCardShell(block);
  // « Atelier vidéo » (21/10) : faire une vidéo avec la musique d'un pack (onglet Vidéo → Atelier), puis la choisir ici dans la bibliothèque.
  body.innerHTML = `<div data-role="list"></div><div class="actions"><button class="btn btn-small" data-role="addBtn">${tr('addVideoBtn')}</button>${flagOpen('video_upload') ? ` <button class="btn btn-small" type="button" data-role="openAtelier">${tr('videoBlockOpenAtelier')}</button>` : ''}</div>`;
  const listEl = body.querySelector('[data-role="list"]');
  // Bibliothèque vidéo (composer_videos, Postgres) chargée à part de data.json -- pas préchargée au
  // niveau de l'app comme sfxLibrary/packs/collections, donc récupérée à l'ouverture de ce bloc.
  let libraryVideos = [];
  let libraryLoaded = false;
  // « Un de mes montages » (06/11) : choisir directement un montage de l'atelier, sans passer par la bibliothèque ni par son fichier
  // technique (l'image du montage, « … — montage »). Le bloc est enregistré comme avant (source 'library', vidéo = l'image du montage,
  // montageId posé par fillVersionRows) : rien ne change pour la page publique. montageMode = vidéos du bloc dont ce choix vient d'être
  // fait et qui n'ont pas encore de montage retenu (rien de plus n'est stocké dans le bloc).
  let montageIdx = null;
  const montageMode = new WeakSet();
  const montageAllowed = () => flagOpen('video_upload') && entitlementLevel('versioning') === 'saved';
  const montageChoices = () => ((montageIdx && montageIdx.captures) || []).filter(x => x.siblings.length); // publiés : l'image seule existe dès le choix de la vidéo (01/12)
  function resetVideoLink(v) { v.libraryVideoId = null; v.url = ''; v.montageId = null; v.defaultVersion = null; v.hiddenVersions = []; }
  function renderList() {
    listEl.innerHTML = '';
    block.videos.forEach((v, i) => {
      // Le choix "Bibliothèque vidéo" n'a de sens que pour l'admin : l'onglet Vidéo du Backstage est
      // grisé pour tout autre compositeur (16 septembre, compression trop lente pour un vrai usage --
      // voir layerpitch_video_compression_single_thread_limit.md), donc aucun non-admin ne peut avoir
      // de bibliothèque à piocher dedans. Pas de bascule à montrer dans ce cas, juste le lien externe.
      const isMontage = montageAllowed() && (montageMode.has(v) || (v.source === 'library' && !!v.montageId));
      const source = isMontage ? 'montage' : (flagOpen('video_upload') && v.source === 'library' ? 'library' : 'url');
      const choices = montageChoices();
      const el = document.createElement('div');
      el.className = 'list-block';
      el.innerHTML = `
        <div class="list-block-head"><strong>${tr('videoFallback', { n: i + 1 })}</strong><button class="btn btn-small btn-danger" data-action="remove" data-i="${i}">${tr('deleteBtn')}</button></div>
        <label data-help="videoThumbnail">${tr('thumbnailLabel')}</label>
        <div data-role="thumbCtrl"></div>
        <label style="margin-top:8px">${tr('titleLabel')}</label><input type="text" data-field="title" data-i="${i}" value="${escapeAttr(v.title)}">
        ${flagOpen('video_upload') ? `
        <label>${tr('videoSourceLabel')}</label>
        <div style="display:flex;gap:16px;align-items:center;margin-bottom:6px">
          <label style="display:flex;align-items:center;gap:4px;font-weight:normal"><input type="radio" name="videoSource-${block.id}-${i}" data-role="sourceRadio" data-i="${i}" value="url" style="width:auto;margin:0" ${source === 'url' ? 'checked' : ''}> ${tr('videoSourceUrl')}</label>
          ${montageAllowed() ? `<label style="display:flex;align-items:center;gap:4px;font-weight:normal"><input type="radio" name="videoSource-${block.id}-${i}" data-role="sourceRadio" data-i="${i}" value="montage" style="width:auto;margin:0" ${source === 'montage' ? 'checked' : ''}> ${tr('videoSourceMontage')}</label>` : ''}
          <label style="display:flex;align-items:center;gap:4px;font-weight:normal"><input type="radio" name="videoSource-${block.id}-${i}" data-role="sourceRadio" data-i="${i}" value="library" style="width:auto;margin:0" ${source === 'library' ? 'checked' : ''}> ${tr('videoSourceLibrary')}</label>
        </div>` : ''}
        <div data-role="urlWrap" ${source !== 'url' ? 'style="display:none"' : ''}>
          <label data-help="videoLink">${tr('videoLinkLabel')}</label><input type="text" data-field="url" data-i="${i}" value="${escapeAttr(source === 'url' ? (v.url || '') : '')}">
        </div>
        ${flagOpen('video_upload') ? `
        <div data-role="libraryWrap" ${source === 'url' ? 'style="display:none"' : ''}>
          <div data-role="montageWrap" ${source === 'montage' ? '' : 'style="display:none"'}>
            <label>${tr('videoMontageSelectLabel')}</label>
            <select data-lp-picker="montage" data-role="montageSelect" data-i="${i}">
              <option value="">${tr('videoMontageSelectPlaceholder')}</option>
              ${choices.map(x => `<option value="${escapeAttr(x.capture.id)}" ${v.montageId === x.capture.id ? 'selected' : ''}>${escapeAttr(x.capture.title || (x.capture.videoFilename || '').replace(/\.[^.]+$/, '') || tr('videoVersioningUntitled'))}</option>`).join('')}
            </select>
            ${montageIdx && !choices.length ? `<div class="hint-inline">${tr('videoMontageSelectEmpty')}</div>` : ''}
          </div>
          <div data-role="fileWrap" ${source === 'library' ? '' : 'style="display:none"'}>
          <label>${tr('videoLibrarySelectLabel')}</label>
          <select data-lp-picker="video" data-role="librarySelect" data-i="${i}">
            <option value="">${tr('videoLibrarySelectPlaceholder')}</option>
            ${libraryVideos.filter(lv => lv.kind !== 'capture_base' || lv.id === v.libraryVideoId).map(lv => `<option value="${lv.id}" ${v.libraryVideoId === lv.id ? 'selected' : ''}>${escapeAttr(lv.title || lv.originalName || lv.file)}</option>`).join('')}
          </select>
          ${libraryLoaded && !libraryVideos.length ? `<div class="hint-inline">${tr('videoLibrarySelectEmpty')}</div>` : ''}
          </div>
          <div data-role="versionRow" data-i="${i}"></div>
        </div>` : ''}
        <label>${tr('commentLabel')}</label><textarea data-field="comment" data-i="${i}" rows="2">${escapeAttr(v.comment || '')}</textarea>
      `;
      const ctrlHost = el.querySelector('[data-role="thumbCtrl"]');
      ctrlHost.innerHTML = fileCtrlHtml(tr('chooseThumbnail'));
      wireFileControl(ctrlHost, 'image/*',
        () => v.pendingThumbnail, () => v.thumbnail,
        f => { v.pendingThumbnail = f; hasUnsavedEdits = true; }, () => v.thumbnailOriginalName);
      listEl.appendChild(el);
    });
    fillVersionRows();
  }
  // Versioning depuis le bloc (21/10) : si la vidéo choisie vient d'un montage, on propose de choisir parmi ses versions rendues, ou d'en créer une.
  function fillVersionRows() {
    if (!flagOpen('video_upload') || typeof loadVideoVersioningIndex !== 'function') return;
    loadVideoVersioningIndex().then(idx => {
      listEl.querySelectorAll('[data-role="versionRow"]').forEach(row => {
        const v = block.videos[parseInt(row.dataset.i, 10)];
        const info = v && v.libraryVideoId && idx.byVideoId[v.libraryVideoId];
        if (!info) { row.innerHTML = ''; if (v && v.montageId) { v.montageId = null; v.defaultVersion = null; v.hiddenVersions = []; } return; }
        // La vidéo vient d'un montage : l'AdReel pointe désormais vers le montage (toutes ses versions, toujours à jour), la vidéo choisie
        // devient la version proposée par défaut.
        // Version par défaut : celle déjà choisie pour ce bloc, sinon celle de la vidéo choisie, sinon la musique d'origine. Les versions
        // publiées en son seul (vidéo muette + son, migration 20261021040000) ne sont pas des vidéos de la bibliothèque : on les choisit par clé.
        const picked = info.siblings.find(sib => sib.videoId === v.libraryVideoId);
        const options = info.siblings;
        const defKey = (v.montageId === info.capture.id && options.some(o => o.key === v.defaultVersion)) ? v.defaultVersion : (picked ? picked.key : (options[0] ? options[0].key : 'original'));
        if (v.montageId !== info.capture.id || v.defaultVersion !== defKey) {
          v.montageId = info.capture.id; v.defaultVersion = defKey; if (!Array.isArray(v.hiddenVersions)) v.hiddenVersions = [];
        }
        // Le montage n'est connu qu'ici, après le dessin de la liste : le menu restait sur « Choisir un montage… ».
        const msel = row.parentElement && row.parentElement.querySelector('[data-role="montageSelect"]');
        if (msel && msel.value !== v.montageId) msel.value = v.montageId;
        row.innerHTML = `
          <label style="margin-top:8px">${tr('videoBlockVersionLabel')}</label>
          <select data-role="versionSelect" data-i="${row.dataset.i}">${options.map(sib => `<option value="${escapeAttr(sib.key)}" ${sib.key === v.defaultVersion ? 'selected' : ''}>${escapeAttr(sib.title || tr('videoVersioningUntitled'))}</option>`).join('')}</select>
          ${options.length > 1 ? `<label style="margin-top:8px">${tr('videoBlockVersionMenuLabel')}</label>
          ${options.map(sib => `<label style="display:flex;align-items:center;gap:6px;font-weight:normal"><input type="checkbox" data-role="versionShown" data-i="${row.dataset.i}" data-key="${escapeAttr(sib.key)}" style="width:auto;margin:0" ${(v.hiddenVersions || []).includes(sib.key) ? '' : 'checked'} ${sib.key === v.defaultVersion ? 'disabled' : ''}> ${escapeAttr(sib.title || tr('videoVersioningUntitled'))}</label>`).join('')}` : ''}
          <div class="actions" style="margin-top:6px"><button class="btn btn-small" type="button" data-role="versionNew" data-pack="${escapeAttr(info.capture.packId)}" data-montage="${escapeAttr(info.capture.id)}">${tr('videoBlockVersionNew')}</button></div>
          <div class="hint-inline">${tr('videoBlockVersionHint')}</div>`;
      });
    });
  }
  if (flagOpen('video_upload')) loadMyVideos().then(({ videos }) => {
    libraryVideos = videos || [];
    libraryLoaded = true;
    renderList();
  });
  if (montageAllowed()) loadVideoVersioningIndex().then(ix => { montageIdx = ix; renderList(); });
  const atelierBtn = body.querySelector('[data-role="openAtelier"]');
  if (atelierBtn) atelierBtn.addEventListener('click', () => openVideoAtelier());
  body.querySelector('[data-role="addBtn"]').addEventListener('click', () => {
    block.videos.push({ title: '', url: '', comment: '', thumbnail: null, pendingThumbnail: null, source: 'url', libraryVideoId: null });
    hasUnsavedEdits = true;
    renderList();
    refreshAllBlockSummaries();
  });
  listEl.addEventListener('click', e => {
    // « Créer une version vidéo » : le montage de cette vidéo s'ouvre dans l'atelier (onglet Vidéo → Atelier).
    const newVersion = e.target.closest('[data-role="versionNew"]');
    if (newVersion) { openVideoAtelier({ packId: newVersion.dataset.pack, montageId: newVersion.dataset.montage }); return; }
    const btn = e.target.closest('[data-action="remove"]');
    if (!btn) return;
    block.videos.splice(parseInt(btn.dataset.i, 10), 1);
    hasUnsavedEdits = true;
    renderList();
    refreshAllBlockSummaries();
  });
  listEl.addEventListener('input', e => {
    const field = e.target.dataset.field;
    if (!field) return;
    hasUnsavedEdits = true;
    block.videos[parseInt(e.target.dataset.i, 10)][field] = e.target.value;
  });
  listEl.addEventListener('change', e => {
    const radio = e.target.closest('[data-role="sourceRadio"]');
    if (radio) {
      const v = block.videos[parseInt(radio.dataset.i, 10)];
      v.source = radio.value === 'montage' ? 'library' : radio.value;
      // Changer de source repart de zéro : ni vidéo ni montage retenus (un montage choisi puis « Bibliothèque vidéo » ne doit pas rester relié).
      if (radio.value === 'montage') montageMode.add(v); else montageMode.delete(v);
      if (radio.value === 'url') { v.libraryVideoId = null; v.montageId = null; v.defaultVersion = null; v.hiddenVersions = []; } else { resetVideoLink(v); }
      hasUnsavedEdits = true;
      renderList();
      refreshAllBlockSummaries();
      // Bibliothèque relue au choix de « Bibliothèque vidéo » ou de « Un de mes montages » : une vidéo ou un montage envoyé APRÈS la création du bloc y figure alors aussi.
      if (v.source === 'library' && flagOpen('video_upload')) {
        loadMyVideos().then(({ videos }) => { libraryVideos = videos || []; libraryLoaded = true; renderList(); });
        if (radio.value === 'montage') loadVideoVersioningIndex(true).then(ix => { montageIdx = ix; renderList(); });
      }
      return;
    }
    const shown = e.target.closest('[data-role="versionShown"]');
    if (shown) {
      const v = block.videos[parseInt(shown.dataset.i, 10)];
      const set = new Set(v.hiddenVersions || []);
      if (shown.checked) set.delete(shown.dataset.key); else set.add(shown.dataset.key);
      v.hiddenVersions = [...set]; hasUnsavedEdits = true;
      return;
    }
    const vsel = e.target.closest('[data-role="versionSelect"]');
    if (vsel) {
      // Version proposée par défaut (clé) ; une ancienne version en vidéo complète devient aussi la vidéo de repli du bloc.
      const v = block.videos[parseInt(vsel.dataset.i, 10)];
      v.defaultVersion = vsel.value;
      hasUnsavedEdits = true;
      loadVideoVersioningIndex().then(ix => {
        const info = ix.byVideoId[v.libraryVideoId];
        const sib = info && info.siblings.find(o => o.key === vsel.value);
        const full = sib && libraryVideos.find(lv => lv.id === sib.videoId);
        if (full) { v.libraryVideoId = full.id; v.url = full.base + full.file; }
        renderList(); refreshAllBlockSummaries();
      });
      return;
    }
    const msel = e.target.closest('[data-role="montageSelect"]');
    if (msel) {
      const v = block.videos[parseInt(msel.dataset.i, 10)];
      hasUnsavedEdits = true;
      if (!msel.value) { resetVideoLink(v); renderList(); refreshAllBlockSummaries(); return; }
      (async () => {
        const ix = await loadVideoVersioningIndex(); montageIdx = ix;
        const entry = (ix.captures || []).find(x => x.capture.id === msel.value);
        if (!entry) return;
        // L'image du montage (sa vidéo sans le son) ; à défaut, la vidéo de son premier export. Le son suit, version par version.
        const vid = entry.capture.baseVideoId || (entry.siblings[0] && entry.siblings[0].videoId);
        let lv = libraryVideos.find(l => l.id === vid);
        if (!lv) { const r = await loadMyVideos(); libraryVideos = r.videos || []; libraryLoaded = true; lv = libraryVideos.find(l => l.id === vid); }
        if (!lv) { window.LayerPitchNotify.info(tr('videoMontageNoVideo')); resetVideoLink(v); renderList(); return; }
        v.libraryVideoId = vid; v.url = lv.base + lv.file; v.montageId = null; // montageId et version par défaut : fillVersionRows (renderList)
        if (!v.title) v.title = entry.capture.title || '';
        renderList(); refreshAllBlockSummaries();
      })();
      return;
    }
    const sel = e.target.closest('[data-role="librarySelect"]');
    if (sel) {
      const v = block.videos[parseInt(sel.dataset.i, 10)];
      const chosen = libraryVideos.find(lv => lv.id === sel.value);
      v.libraryVideoId = sel.value || null;
      v.url = chosen ? (chosen.base + chosen.file) : '';
      hasUnsavedEdits = true;
      refreshAllBlockSummaries();
    }
  });
  renderList();
  return card;
}

// Bloc « Carte interactive » (5/12) : une carte publiée depuis un Projet, et ce que le visiteur en voit.
function buildMapBlockCard(block) {
  const { card, body } = makeCardShell(block);
  let maps = null, failed = false;
  // Zone à part : buildCardForBlock ajoute ensuite « Apparence de ce bloc » dans body, qu'un rendu ne doit pas effacer.
  const main = document.createElement('div');
  body.appendChild(main);
  function render() {
    if (!maps) { main.innerHTML = `<div class="hint-inline hint-keep" style="margin:0">${failed ? tr('mapBlockLoadError') : '…'}</div>`; return; }
    if (!maps.length && !block.mapId) {
      main.innerHTML = `<div class="hint-inline hint-keep" style="margin:0"><b>${tr('mapBlockEmpty')}</b><ol style="margin:6px 0 0;padding-left:20px"><li>${tr('mapBlockStep1')}</li><li>${tr('mapBlockStep2')}</li><li>${tr('mapBlockStep3')}</li></ol></div>
        <div class="actions"><a class="btn btn-small" style="text-decoration:none" target="_blank" rel="noopener" href="./projets.html?lang=${currentLang()}">${tr('mapBlockOpenProjects')}</a> <button type="button" class="btn btn-small" data-role="reloadMaps">${tr('mapBlockReload')}</button></div>`;
      return;
    }
    const chosen = maps.find(m => m.mapId === block.mapId), known = !!chosen, all = block.versions === 'all';
    // La carte ne se modifie que dans son Projet : lien direct, dans un autre onglet pour ne pas perdre les réglages non enregistrés.
    const edit = chosen ? `<div class="actions" style="margin:8px 0"><a class="btn btn-small" style="text-decoration:none" target="_blank" rel="noopener" href="./projet.html?id=${encodeURIComponent(chosen.projectId)}&tab=map&map=${encodeURIComponent(chosen.mapId)}&lang=${currentLang()}">${tr('mapBlockEdit')}</a></div>` : '';
    main.innerHTML = `<label>${tr('mapBlockPick')}</label>
      <select data-role="map"><option value="">${tr('mapBlockNone')}</option>${block.mapId && !known ? `<option value="${escapeAttr(block.mapId)}" selected>${escapeHtml(block.mapTitle || tr('mapBlockUntitled'))}</option>` : ''}${maps.map(m => `<option value="${escapeAttr(m.mapId)}" ${m.mapId === block.mapId ? 'selected' : ''}>${escapeHtml(m.projectTitle + ' — ' + (m.title || tr('mapBlockUntitled')))}</option>`).join('')}</select>${edit}
      <label>${tr('mapBlockTitle')}</label><input type="text" data-role="title" maxlength="80" value="${escapeAttr(block.mapTitle || '')}">
      <label>${tr('mapBlockVersions')}</label>
      <select data-role="versions"><option value="latest">${tr('mapBlockLatest')}</option><option value="all" ${all ? 'selected' : ''}>${tr('mapBlockAll')}</option></select>
      <label>${tr('mapBlockSkin')}</label>
      <select data-role="skin">${['dark', 'light', 'page'].map(v => `<option value="${v}" ${(block.skin || 'dark') === v ? 'selected' : ''}>${tr('mapBlockSkin_' + v)}</option>`).join('')}</select>
      <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-role="accentOn" ${block.accent ? 'checked' : ''}> ${tr('mapBlockAccent')}${block.accent ? ` <input type="color" data-role="accent" value="${escapeAttr(block.accent)}">` : ''}</label>
      <div class="hint-inline hint-keep" style="margin:8px 0 0">${tr(all ? 'mapBlockAllHint' : 'mapBlockPublicHint')}</div>`;
  }
  main.addEventListener('change', e => {
    const role = e.target.dataset.role;
    if (role === 'map') {
      block.mapId = e.target.value || null;
      const m = (maps || []).find(x => x.mapId === block.mapId);
      if (m) block.mapTitle = m.title || '';
    } else if (role === 'versions') block.versions = e.target.value === 'all' ? 'all' : 'latest';
    else if (role === 'title') block.mapTitle = e.target.value;
    else if (role === 'skin') block.skin = e.target.value;
    else if (role === 'accentOn') block.accent = e.target.checked ? '#2f80c0' : '';
    else if (role === 'accent') block.accent = e.target.value;
    else return;
    hasUnsavedEdits = true;
    refreshAllBlockSummaries();
    render();
  });
  function load() {
    maps = null; failed = false; render();
    Promise.resolve()
      .then(() => window.LayerPitchSupabaseClient.getClient().rpc('list_my_published_maps'))
      .then(r => { if (r.error) throw r.error; maps = r.data || []; render(); })
      .catch(e => { console.warn('cartes publiées', e); failed = true; render(); });
  }
  main.addEventListener('click', e => { if (e.target.closest('[data-role="reloadMaps"]')) load(); });
  load();
  return card;
}

const CARD_BUILDERS = { map: buildMapBlockCard, header: buildHeaderCard, bio: buildBioCard, testimonials: buildTestimonialsCard, tracks: buildTracksCard, text: buildTextCard, photo: buildPhotoCard, video: buildVideoCard, packs: buildPacksBlockCard, collections: buildCollectionsBlockCard, sfx: buildSfxBlockCard, socials: buildSocialsBlockCard, linkpreview: buildLinkPreviewBlockCard, contact: buildContactBlockCard, story: buildStoryBlockCard };

function renderImgPreview(el, pendingFile, remoteFile) {
  if (pendingFile) el.innerHTML = `<img src="${URL.createObjectURL(pendingFile)}">`;
  else if (remoteFile) el.innerHTML = `<span style="color:#6ec98a">✓</span>`;
  else el.textContent = 'aucun';
}

function rebuildAllCards() {
  const container = document.getElementById('blocksEditorContainer');
  container.innerHTML = '';
  blockCards = {};
  blockTracksRefresh = null;
  blocks.forEach(b => {
    const card = buildCardForBlock(b);
    if (card) blockCards[b.id] = card;
  });
  layoutBlocks();
}

// Point de passage unique pour construire une carte de bloc : appelle le builder propre au type, puis
// greffe la section "Apparence de ce bloc" par-dessus — commun à tous les types sans dupliquer le travail
// dans chacun des ~9 builders (décision : les réglages par bloc s'appliquent à tous les blocs sans exception).
function buildCardForBlock(block) {
  const builder = CARD_BUILDERS[block.type];
  if (!builder) return null;
  const card = builder(block);
  const body = card.querySelector('.block-editor-body');
  if (body) {
    // Palier Free (Chantier Apparence Phase 3) : plus de personnalisation par bloc, seulement la galerie
    // de presets au niveau général -- masqué ici plutôt que dans chacun des ~9 builders, même choke
    // point que l'injection elle-même. Les réglages déjà enregistrés par un compositeur passé ensuite en
    // Free restent en base (block.appearance n'est jamais touché ici), juste plus montrés/appliqués.
    // Bloc invisible « Aperçu du lien » : rien à styler, il n'apparaît pas sur la page.
    if (currentEffectivePlan !== 'free' && block.type !== 'linkpreview') {
      appendBlockAppearanceSection(body, block);
      appendElementAppearanceSection(body, block);
    }
    body.insertAdjacentHTML('beforeend', collapseFooterHtml('toggle-collapse', {}));
  }
  return card;
}

// Construit les options d'un sélecteur de police : "Par défaut" + groupe Google Fonts pré-intégrées +
// groupe Polices personnalisées (uniquement celles déjà publiées ou en attente d'upload). Encodage de
// la valeur : 'default' | 'google:NomDeLaPolice' | 'custom:idDeLaPoliceUploadée'.
// Aperçu des polices dans les menus : chaque nom s'affiche dans sa propre police. Une seule feuille Google
// Fonts pour toute la liste pré-intégrée, injectée une fois au premier menu construit (display=swap :
// le menu reste utilisable pendant le chargement). Polices téléversées : pas d'aperçu (fichier privé).
function ensureFontPreviewsLoaded() {
  if (document.getElementById('fontPreviewsLink')) return;
  const link = document.createElement('link');
  link.id = 'fontPreviewsLink';
  link.rel = 'stylesheet';
  link.href = 'vendor/fonts/google/presets.css'; // polices servies par LayerPitch (audit vie privée du 9/12, I5) ; contient les familles de GOOGLE_FONTS_PRESET
  document.head.appendChild(link);
}
// Polices téléversées : enregistrées comme FontFace sous un nom interne (lp-preview-<id>) pour que leurs
// options s'affichent dans leur propre police. Fichier pas encore publié -> lu depuis le fichier local
// choisi ; déjà publié -> depuis media.layerpitch.com (même adresse que la page publique). Chaque police
// n'est enregistrée qu'une fois par source ; un échec de chargement laisse simplement le nom en texte normal.
const customFontPreviewSources = {};
function ensureCustomFontPreviewsLoaded() {
  if (typeof FontFace === 'undefined') return;
  customFonts.forEach(f => {
    const source = f.pendingFile || f.remoteFile;
    if (!source || customFontPreviewSources[f.id] === source) return;
    customFontPreviewSources[f.id] = source;
    const family = 'lp-preview-' + f.id;
    const load = f.pendingFile
      ? f.pendingFile.arrayBuffer().then(buf => new FontFace(family, buf))
      : Promise.resolve(new FontFace(family, 'url(https://media.layerpitch.com/fonts/' + String(f.remoteFile).split('/').map(encodeURIComponent).join('/') + ')'));
    load.then(face => face.load()).then(face => document.fonts.add(face)).catch(() => {});
  });
}
function buildFontSelectOptionsHtml(currentVal) {
  ensureFontPreviewsLoaded();
  ensureCustomFontPreviewsLoaded();
  const val = currentVal || 'default';
  let html = `<option value="default" ${val === 'default' ? 'selected' : ''}>${tr('fontDefaultOption')}</option>`;
  html += `<optgroup label="${tr('fontGoogleGroupLabel')}">`;
  html += GOOGLE_FONTS_PRESET.map(name => {
    const v = 'google:' + name;
    return `<option value="${v}" style="font-family:'${name}'" ${val === v ? 'selected' : ''}>${name}</option>`;
  }).join('');
  html += `</optgroup>`;
  if (customFonts.length) {
    html += `<optgroup label="${tr('fontCustomGroupLabel')}">`;
    html += customFonts.map(f => {
      const v = 'custom:' + f.id;
      return `<option value="${v}" style="font-family:'lp-preview-${escapeAttr(f.id)}'" ${val === v ? 'selected' : ''}>${escapeAttr(f.name)}</option>`;
    }).join('');
    html += `</optgroup>`;
  }
  return html;
}

// Blocs dont le panneau "Apparence de ce bloc" a été déplié explicitement pendant cette session — replié
// par défaut pour tous les autres (la personnalisation par bloc reste l'exception, pas la norme : la
// plupart des blocs héritent simplement du réglage général et n'ont besoin de rien voir ici).
const expandedBlockAppearanceIds = new Set();
function appendBlockAppearanceSection(body, block) {
  const expanded = expandedBlockAppearanceIds.has(block.id);
  const wrap = document.createElement('div');
  wrap.className = 'block-appearance-section';
  wrap.innerHTML = `
    <div class="list-block-head" style="margin-bottom:0;cursor:pointer" data-role="appearanceToggleHead">
      <div class="list-block-head-left">
        <button class="btn btn-icon btn-toggle-collapse" aria-label="${tr('toggleOpenTitle')}" title="${tr('toggleOpenTitle')}" type="button" data-role="appearanceToggleBtn">${expanded ? '<span class="lp-i lp-i-chevron-down" aria-hidden="true"></span>' : '<span class="lp-i lp-i-chevron-right" aria-hidden="true"></span>'}</button>
        <strong data-i18n="blockAppearanceTitle">${tr('blockAppearanceTitle')}</strong>
      </div>
    </div>
    <div class="list-block-body${expanded ? '' : ' collapsed'}" data-role="appearanceBody">
      <div class="hint-inline">${tr('blockAppearanceHint')}</div>
      <div data-role="blockAppearanceFields"></div>
    </div>
  `;
  body.appendChild(wrap);
  const toggleBtn = wrap.querySelector('[data-role="appearanceToggleBtn"]');
  const appearanceBody = wrap.querySelector('[data-role="appearanceBody"]');
  const toggle = () => {
    const collapsed = appearanceBody.classList.toggle('collapsed');
    toggleBtn.innerHTML = lpCaret(collapsed);
    if (collapsed) expandedBlockAppearanceIds.delete(block.id); else expandedBlockAppearanceIds.add(block.id);
  };
  wrap.querySelector('[data-role="appearanceToggleHead"]').addEventListener('click', toggle);
  renderBlockAppearanceFields(wrap.querySelector('[data-role="blockAppearanceFields"]'), block);
}

// Case "Personnaliser" par champ : décochée = le bloc hérite du réglage général (champ absent de
// block.appearance) ; cochée = le bloc fige sa propre valeur, indépendante de toute modification
// ultérieure du réglage général (jusqu'à ce qu'on la décoche, ou qu'on choisisse "Tout aligner" côté
// conflit général).
function renderBlockAppearanceFields(host, block) {
  host.innerHTML = APPEARANCE_FIELDS.map(f => {
    const has = !!(block.appearance && block.appearance[f.key] !== undefined);
    const currentVal = has ? block.appearance[f.key] : effectiveThemeValue(f.key);
    let control;
    if (f.type === 'font') {
      control = `<select data-field="${f.key}" data-role="font" ${has ? '' : 'disabled'}>${buildFontSelectOptionsHtml(currentVal)}</select>`;
    } else if (f.type === 'opacity') {
      control = `<input type="range" data-field="${f.key}" data-role="range" min="0" max="1" step="0.05" value="${currentVal}" ${has ? '' : 'disabled'}><span class="hint-inline" data-role="rangeValue" data-field="${f.key}">${Math.round(currentVal * 100)}%</span>`;
    } else if (f.type === 'image') {
      // Contrôle d'upload affiché seulement une fois la case cochée (sinon un contrôle "désactivé mais
      // cliquable" prête à confusion) — reconstruit à chaque bascule de la case, comme le reste du panneau.
      control = has ? `<div data-role="imageCtrl" data-field="${f.key}"></div>` : `<span class="hint-inline">${tr('inheritsGeneralImage')}</span>`;
    } else {
      control = `<input type="color" data-field="${f.key}" data-role="color" value="${currentVal}" ${has ? '' : 'disabled'}>`;
    }
    return `
      <div class="block-appearance-row">
        <label>
          <input type="checkbox" data-field="${f.key}" data-role="toggle" ${has ? 'checked' : ''}>
          <span>${tr(f.label)}</span>
        </label>
        ${control}
      </div>
    `;
  }).join('');
  host.querySelectorAll('[data-role="toggle"]').forEach(cb => {
    cb.addEventListener('change', () => {
      const field = cb.dataset.field;
      const isImage = APPEARANCE_FIELDS.some(f => f.key === field && f.type === 'image');
      if (cb.checked) {
        block.appearance = block.appearance || {};
        // Image : le bloc part VIDE (7/12). Recopier l'image générale la redessinait dans le rectangle du
        // bloc, avec un autre cadrage : un voile sombre en filigrane, avant même d'avoir choisi un fichier.
        block.appearance[field] = isImage ? null : effectiveThemeValue(field);
      } else {
        // Fichier choisi mais pas encore publié : abandonné aussi, sinon la publication le remettait.
        if (isImage) delete block['_pending_' + field];
        if (block.appearance) {
          delete block.appearance[field];
          if (!Object.keys(block.appearance).length) delete block.appearance;
        }
      }
      hasUnsavedEdits = true;
      renderBlockAppearanceFields(host, block);
    });
  });
  host.querySelectorAll('[data-role="color"]').forEach(inp => {
    inp.addEventListener('input', () => {
      const field = inp.dataset.field;
      block.appearance = block.appearance || {};
      block.appearance[field] = inp.value;
      hasUnsavedEdits = true;
    });
  });
  host.querySelectorAll('[data-role="font"]').forEach(sel => {
    sel.addEventListener('change', () => {
      const field = sel.dataset.field;
      block.appearance = block.appearance || {};
      block.appearance[field] = sel.value;
      hasUnsavedEdits = true;
    });
  });
  host.querySelectorAll('[data-role="range"]').forEach(range => {
    range.addEventListener('input', () => {
      const field = range.dataset.field;
      const v = parseFloat(range.value);
      block.appearance = block.appearance || {};
      block.appearance[field] = v;
      hasUnsavedEdits = true;
      const label = host.querySelector(`[data-role="rangeValue"][data-field="${field}"]`);
      if (label) label.textContent = Math.round(v * 100) + '%';
    });
  });
  // Fichier en attente stocké hors de block.appearance (sur le bloc lui-même, propriété `_pending<Champ>`)
  // pour ne jamais contaminer la sérialisation de appearance avec un objet File non publiable — la
  // sérialisation à la publication ne recopie de toute façon que les champs connus de appearance.
  host.querySelectorAll('[data-role="imageCtrl"]').forEach(div => {
    const field = div.dataset.field;
    const pendingKey = '_pending_' + field;
    div.innerHTML = fileCtrlHtml(tr('chooseBgImageFile'));
    wireFileControl(div, 'image/*',
      () => block[pendingKey], () => (block.appearance ? block.appearance[field] : null),
      f2 => { block[pendingKey] = f2; hasUnsavedEdits = true; });
  });
}

// ---- Réglage par élément (Chantier Apparence, palier Pro, 05/09) ------------------------------------
// Même mécanisme de bascule "Personnaliser" que appendBlockAppearanceSection/renderBlockAppearanceFields
// ci-dessus, un cran plus bas (par élément à l'intérieur d'un bloc plutôt que par bloc) -- réutilisé tel
// quel plutôt que dupliqué : case cochée = fige une valeur de départ dans block.elementAppearance[clé],
// décochée = supprime la clé (hérite du thème du bloc/AdReel, cascade inchangée). Strictement Pro
// (imbriqué DANS une section déjà visible dès Starter côté bloc) -- Starter voit un message verrouillé,
// jamais les contrôles ; Free ne voit rien du tout (toute la zone "Apparence de ce bloc" est masquée pour
// lui, voir buildCardForBlock). Les données déjà enregistrées par un compositeur repassé ensuite
// Starter/Free restent en base (jamais touchées ici), simplement plus montrées/appliquées -- même repli
// non destructif que le reste du système d'apparence.
const expandedElementAppearanceIds = new Set();
// Bornes du curseur « Taille » d'un texte (en %), mêmes valeurs que côté page (src/reel/30-themes-et-apparence.js).
const ELEMENT_FONT_SIZE_MIN = 50, ELEMENT_FONT_SIZE_MAX = 300;
function appendElementAppearanceSection(body, block) {
  const registry = ELEMENT_APPEARANCE_REGISTRY[block.type];
  if (!registry || !registry.length) return; // aucun élément personnalisable listé pour ce type de bloc
  const expanded = expandedElementAppearanceIds.has(block.id);
  const isPro = currentEffectivePlan === 'pro';
  const wrap = document.createElement('div');
  wrap.className = 'block-appearance-section';
  wrap.innerHTML = `
    <div class="list-block-head" style="margin-bottom:0;cursor:pointer" data-role="elAppearanceToggleHead">
      <div class="list-block-head-left">
        <button class="btn btn-icon btn-toggle-collapse" aria-label="${tr('toggleOpenTitle')}" title="${tr('toggleOpenTitle')}" type="button" data-role="elAppearanceToggleBtn">${expanded ? '<span class="lp-i lp-i-chevron-down" aria-hidden="true"></span>' : '<span class="lp-i lp-i-chevron-right" aria-hidden="true"></span>'}</button>
        <strong>${tr('elementAppearanceTitle')}</strong>
      </div>
    </div>
    <div class="list-block-body${expanded ? '' : ' collapsed'}" data-role="elAppearanceBody">
      ${isPro
        ? `<div class="hint-inline">${tr('elementAppearanceHint')}</div><div data-role="elementAppearanceFields"></div>`
        : `<div class="hint-inline">${tr('elementAppearanceLockedMsg')}</div>`}
    </div>
  `;
  body.appendChild(wrap);
  const toggleBtn = wrap.querySelector('[data-role="elAppearanceToggleBtn"]');
  const sectionBody = wrap.querySelector('[data-role="elAppearanceBody"]');
  const toggle = () => {
    const collapsed = sectionBody.classList.toggle('collapsed');
    toggleBtn.innerHTML = lpCaret(collapsed);
    if (collapsed) expandedElementAppearanceIds.delete(block.id); else expandedElementAppearanceIds.add(block.id);
  };
  wrap.querySelector('[data-role="elAppearanceToggleHead"]').addEventListener('click', toggle);
  if (isPro) renderElementAppearanceFields(wrap.querySelector('[data-role="elementAppearanceFields"]'), block, registry);
}
// Avertissement de contraste WCAG AA en direct (pas un blocage) pour un élément de type 'text' -- compare
// la couleur choisie au fond réellement visible derrière le bloc : sa propre couleur/image s'il en a, sinon
// celles de la page, image de fond et opacité comprises (blockBgContext / visibleContrastRatio, 32a, 10/12 :
// avant, seule la couleur de fond du thème comptait et le ratio était faux dès qu'il y avait une image).
function updateElementContrastWarning(host, block, key) {
  const warnEl = host.querySelector(`[data-role="elContrastWarning"][data-el-key="${key}"]`);
  if (!warnEl) return;
  const ov = block.elementAppearance && block.elementAppearance[key];
  if (!ov || !ov.color) { warnEl.textContent = ''; return; }
  const ctx = blockBgContext(block);
  const color = ov.color;
  const seq = warnEl._contrastSeq = (warnEl._contrastSeq || 0) + 1;
  sampleBgImage(ctx.source).then(pixels => {
    if (warnEl._contrastSeq !== seq) return; // couleur changée entre-temps
    const ratio = visibleContrastRatio(color, ctx.bgColor, ctx.source ? ctx.opacity : 0, pixels);
    if (ratio < WCAG_AA_TEXT_RATIO) {
      warnEl.textContent = tr(ctx.source && pixels ? 'elementContrastWarningWithImage' : 'elementContrastWarning', { ratio: ratio.toFixed(2) });
      warnEl.style.color = '#c0392b';
    } else {
      warnEl.textContent = '';
    }
  });
}
function renderElementAppearanceFields(host, block, registry) {
  host.innerHTML = registry.map(entry => {
    const ov = block.elementAppearance && block.elementAppearance[entry.key];
    const has = !!ov;
    let control;
    if (entry.type === 'text') {
      const color = has ? ov.color : effectiveThemeValue('contentColor');
      const font = has ? (ov.font || 'default') : effectiveThemeValue('font');
      // Taille (03/12) : en % de la taille normale de l'élément, pour rester juste sur téléphone (le titre
      // de l'en-tête suit la largeur de l'écran). Absente = 100 %.
      const size = has && ov.size ? ov.size : 100;
      control = `
        <div class="row" style="margin-top:6px">
          <div><label class="hint-inline hint-keep">${tr('elementColorLabel')}</label><input type="color" data-el-field="color" data-el-key="${entry.key}" value="${color}" ${has ? '' : 'disabled'}></div>
          <div><label class="hint-inline hint-keep">${tr('elementFontLabel')}</label><select data-el-field="font" data-el-key="${entry.key}" ${has ? '' : 'disabled'}>${buildFontSelectOptionsHtml(font)}</select></div>
          <div><label class="hint-inline hint-keep">${tr('elementSizeLabel')} <span data-role="elSizeValue" data-el-key="${entry.key}">${size} %</span></label><input type="range" min="${ELEMENT_FONT_SIZE_MIN}" max="${ELEMENT_FONT_SIZE_MAX}" step="5" data-el-field="size" data-el-key="${entry.key}" value="${size}" ${has ? '' : 'disabled'}></div>
        </div>
        <div class="hint-inline" data-role="elContrastWarning" data-el-key="${entry.key}"></div>
      `;
    } else if (entry.type === 'simple') {
      const color = has ? ov.color : effectiveThemeValue('contentColor');
      control = `<input type="color" data-el-field="color" data-el-key="${entry.key}" value="${color}" ${has ? '' : 'disabled'}>`;
    } else { // twostate : forme d'onde / barre de progression -- deux couleurs, jamais une seule
      const titleColor = effectiveThemeValue('titleColor');
      const played = has ? ov.playedColor : titleColor;
      const unplayed = has ? ov.unplayedColor : mutedVariant(titleColor);
      control = `
        <div class="row" style="margin-top:6px">
          <div><label class="hint-inline hint-keep">${tr('elementPlayedColorLabel')}</label><input type="color" data-el-field="playedColor" data-el-key="${entry.key}" value="${played}" ${has ? '' : 'disabled'}></div>
          <div><label class="hint-inline hint-keep">${tr('elementUnplayedColorLabel')}</label><input type="color" data-el-field="unplayedColor" data-el-key="${entry.key}" value="${unplayed}" ${has ? '' : 'disabled'}></div>
        </div>
      `;
    }
    return `
      <div class="block-appearance-row">
        <label>
          <input type="checkbox" data-el-toggle="${entry.key}" ${has ? 'checked' : ''}>
          <span>${tr(entry.labelKey)}</span>
        </label>
        ${control}
      </div>
    `;
  }).join('');
  host.querySelectorAll('[data-el-toggle]').forEach(cb => {
    cb.addEventListener('change', () => {
      const key = cb.dataset.elToggle;
      const entry = registry.find(e => e.key === key);
      if (cb.checked) {
        block.elementAppearance = block.elementAppearance || {};
        if (entry.type === 'twostate') {
          const played = effectiveThemeValue('titleColor');
          block.elementAppearance[key] = { playedColor: played, unplayedColor: mutedVariant(played) };
        } else if (entry.type === 'text') {
          block.elementAppearance[key] = { color: effectiveThemeValue('contentColor'), font: effectiveThemeValue('font') };
        } else {
          block.elementAppearance[key] = { color: effectiveThemeValue('contentColor') };
        }
      } else if (block.elementAppearance) {
        delete block.elementAppearance[key];
        if (!Object.keys(block.elementAppearance).length) delete block.elementAppearance;
      }
      hasUnsavedEdits = true;
      renderElementAppearanceFields(host, block, registry);
    });
  });
  host.querySelectorAll('[data-el-field="color"], [data-el-field="playedColor"], [data-el-field="unplayedColor"]').forEach(inp => {
    inp.addEventListener('input', () => {
      const key = inp.dataset.elKey;
      const field = inp.dataset.elField;
      block.elementAppearance = block.elementAppearance || {};
      block.elementAppearance[key] = block.elementAppearance[key] || {};
      block.elementAppearance[key][field] = inp.value;
      hasUnsavedEdits = true;
      if (field === 'color') updateElementContrastWarning(host, block, key);
    });
  });
  host.querySelectorAll('[data-el-field="font"]').forEach(sel => {
    sel.addEventListener('change', () => {
      const key = sel.dataset.elKey;
      block.elementAppearance = block.elementAppearance || {};
      block.elementAppearance[key] = block.elementAppearance[key] || {};
      block.elementAppearance[key].font = sel.value;
      hasUnsavedEdits = true;
    });
  });
  host.querySelectorAll('[data-el-field="size"]').forEach(inp => {
    inp.addEventListener('input', () => {
      const key = inp.dataset.elKey;
      const pct = parseInt(inp.value, 10);
      block.elementAppearance = block.elementAppearance || {};
      block.elementAppearance[key] = block.elementAppearance[key] || {};
      if (pct === 100) delete block.elementAppearance[key].size; else block.elementAppearance[key].size = pct;
      const out = host.querySelector(`[data-role="elSizeValue"][data-el-key="${key}"]`);
      if (out) out.textContent = pct + ' %';
      hasUnsavedEdits = true;
    });
  });
  registry.forEach(entry => { if (entry.type === 'text' && block.elementAppearance && block.elementAppearance[entry.key]) updateElementContrastWarning(host, block, entry.key); });
}

document.getElementById('btnAddHeaderBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'header' };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'header' });
  layoutBlocks();
});
document.getElementById('btnAddBioBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'bio' };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'bio' });
  layoutBlocks();
});
document.getElementById('btnAddTestimonialsBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'testimonials' };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'testimonials' });
  layoutBlocks();
});
document.getElementById('btnAddTracksBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'tracks' };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'tracks' });
  layoutBlocks();
});
document.getElementById('btnAddText').addEventListener('click', () => {
  const b = { id: genId(), type: 'text', content: '', align: 'left' };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'text' });
  layoutBlocks();
});
document.getElementById('btnAddPhoto').addEventListener('click', () => {
  const b = { id: genId(), type: 'photo', align: 'left', images: [] };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'photo' });
  layoutBlocks();
});
document.getElementById('btnAddVideoBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'video', videos: [] };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'video' });
  layoutBlocks();
});
document.getElementById('btnAddPacksBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'packs', packIds: [] };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'packs' });
  layoutBlocks();
});
document.getElementById('btnAddCollectionsBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'collections', collectionIds: [] };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'collections' });
  layoutBlocks();
});
document.getElementById('btnAddSfxBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'sfx', sfxIds: [] };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'sfx' });
  layoutBlocks();
});
document.getElementById('btnAddMapBlock').addEventListener('click', () => {
  if (!flagOpen('adreel_map')) return;
  const b = { id: genId(), type: 'map', mapId: null, mapTitle: '', versions: 'latest' };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'map' });
  layoutBlocks();
});
document.getElementById('btnAddSocialsBlock').addEventListener('click', () => {
  if (!flagOpen('adreel_socials')) return;
  // Par défaut, tous les réseaux déjà renseignés sont cochés : le compositeur décoche ce qu'il ne veut pas montrer.
  const b = { id: genId(), type: 'socials', socialIds: socials.filter(s => window.LayerPitchSocialIcons && window.LayerPitchSocialIcons.safeUrl(s.url)).map(s => s.id) };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'socials' });
  layoutBlocks();
});
document.getElementById('btnAddLinkPreviewBlock').addEventListener('click', () => {
  if (!flagOpen('adreel_link_preview_block')) return;
  if (blocks.some(b => b.type === 'linkpreview')) return; // un seul par AdReel : un lien n'a qu'un aperçu
  const b = { id: genId(), type: 'linkpreview', title: '', description: '', image: null, imageOriginalName: null, autoFit: true, fitMode: 'fill', fitColor: '#ffffff' };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'linkpreview' });
  layoutBlocks();
});
document.getElementById('btnAddContactBlock').addEventListener('click', () => {
  const b = { id: genId(), type: 'contact' };
  blocks.push(b);
  blockCards[b.id] = buildCardForBlock(b);
  hasUnsavedEdits = true;
  trackBackstageEvent('block_add', { blockType: 'contact' });
  layoutBlocks();
});

