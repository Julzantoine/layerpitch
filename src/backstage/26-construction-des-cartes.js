/* ---------------- Construction des cartes ---------------- */
function makeCardShell(block) {
  const card = document.createElement('div');
  card.className = 'block-editor-card';
  card.dataset.id = block.id;
  card.dataset.type = block.type; // repère stable pour les leçons guidées (sélecteur du bloc par son type)
  const canDelete = true; // tous les blocs sont supprimables (20/08, retour visuel) -- y compris les 4
  // "singletons" (Header, Bio, Témoignages, Musique) qui ne l'étaient pas jusque-là. Voir migrateBlocks()
  // : la réinjection forcée au chargement a été retirée en même temps, sinon un bloc supprimé
  // réapparaîtrait vide au rechargement suivant.
  const blockCollapsed = collapsedBlockIds.has(block.id);
  const head = document.createElement('div');
  head.className = 'block-editor-head';
  head.innerHTML = `
    <div class="block-editor-head-left">
      <span class="block-drag-handle" aria-hidden="true" title="${tr('dragHandleTitle')}">
        <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>
      </span>
      <button class="btn btn-icon btn-toggle-collapse" aria-label="${tr('toggleOpenTitle')}" title="${tr('toggleOpenTitle')}" data-action="toggle-collapse" type="button">${blockCollapsed ? '<span class="lp-i lp-i-chevron-right" aria-hidden="true"></span>' : '<span class="lp-i lp-i-chevron-down" aria-hidden="true"></span>'}</button>
      <span class="pos"></span>
      <strong>${BLOCK_LABELS[block.type] || block.type}</strong>
      <span class="block-summary"></span>
    </div>
    <div class="block-order-btns">
      ${canDelete ? `<button class="btn btn-icon btn-danger" data-action="remove-block" type="button" aria-label="${tr('removeBlockTitle')}" title="${tr('removeBlockTitle')}"><span class="lp-i lp-i-x" aria-hidden="true"></span></button>` : ''}
    </div>
  `;
  const body = document.createElement('div');
  body.className = 'block-editor-body' + (blockCollapsed ? ' collapsed' : '');
  card.appendChild(head);
  card.appendChild(body);
  return { card, body };
}

// Image du Header (logo) ou de la Bio (photo) avec bouton « Retirer » (03/12, demande de Jules-Antoine : une fois posé, le
// logo ne s'enlevait plus). Même principe que « Retirer l'image de fond » (32-apparence.js) : bouton visible seulement s'il
// y a une image (publiée ou choisie) ; le fichier publié n'est effacé du stockage qu'à la prochaine publication, et seulement
// si plus aucun AdReel ne s'en sert (un AdReel créé en reprenant le Header/la Bio d'un autre partage le même fichier).
function wireRemovableImageControl(ctrl, getPending, setPending, field, originalNameField) {
  const removeBtn = ctrl.querySelector('[data-role="removeImage"]');
  const refresh = () => { removeBtn.hidden = !(getPending() || profile[field]); };
  wireFileControl(ctrl, 'image/*', getPending, () => profile[field],
    f => { setPending(f); hasUnsavedEdits = true; refresh(); }, () => profile[originalNameField]);
  refresh();
  removeBtn.addEventListener('click', () => {
    if (profile[field]) queueR2Delete('images/' + profile[field]);
    profile[field] = null; profile[originalNameField] = null;
    setPending(null);
    const input = ctrl.querySelector('[data-role="fileInput"]');
    if (input) input.value = '';
    hasUnsavedEdits = true;
    updateFileStatus(ctrl.querySelector('[data-role="fileStatus"]'), null, null, null);
    refresh();
    refreshAllBlockSummaries();
  });
}

function buildHeaderCard(block) {
  const { card, body } = makeCardShell(block);
  body.innerHTML = `
    ${sectionEyebrow(tr('trackSectionIdentity'))}
    <label data-help="headerTitle">${tr('headerTitleLabel')}</label>
    <input type="text" data-role="title" placeholder="${tr('headerTitlePlaceholder')}">
    <label data-help="headerSubtitle">${tr('headerSubtitleLabel')}</label>
    <input type="text" data-role="subtitle" placeholder="${tr('headerSubtitlePlaceholder')}">
    <label data-help="headerLogo">${tr('logoLabel')}</label>
    <div data-role="logoCtrl">${fileCtrlHtml(tr('chooseLogo'), `<button type="button" class="btn btn-small btn-danger" data-role="removeImage">${tr('removeLogoBtn')}</button>`)}</div>
    <div class="hint-inline">${tr('headerLogoHint')}</div>
    ${sectionEyebrow(tr('sectionContact'))}
    <label data-help="headerContactEmail">${tr('contactEmailLabel')}</label>
    <input type="text" data-role="email" placeholder="${tr('contactEmailPlaceholder')}">
    <div class="hint-inline">${tr('formspreeHint')}</div>
    <label data-help="headerWebsite">${tr('websiteLabel')}</label>
    <input type="text" data-role="url" placeholder="${tr('headerUrlPlaceholder')}">
  `;
  const titleEl = body.querySelector('[data-role="title"]');
  const subtitleEl = body.querySelector('[data-role="subtitle"]');
  const emailEl = body.querySelector('[data-role="email"]');
  const urlEl = body.querySelector('[data-role="url"]');
  // Rétrocompatibilité : un AdReel publié avant ce changement n'a qu'un profile.tagline (jamais de
  // subtitle) — repris ici comme valeur de départ du sous-titre, une seule fois, à l'ouverture. Une fois
  // subtitle édité ou republié, c'est lui qui fait foi ; tagline n'est plus jamais réécrit.
  titleEl.value = profile.title || '';
  subtitleEl.value = (profile.subtitle != null) ? profile.subtitle : (profile.tagline || '');
  emailEl.value = profile.contactEmail || '';
  urlEl.value = profile.contactUrl || '';
  titleEl.addEventListener('input', e => { profile.title = e.target.value; hasUnsavedEdits = true; refreshAllBlockSummaries(); });
  subtitleEl.addEventListener('input', e => { profile.subtitle = e.target.value; hasUnsavedEdits = true; refreshAllBlockSummaries(); });
  emailEl.addEventListener('input', e => { profile.contactEmail = e.target.value; hasUnsavedEdits = true; refreshAllBlockSummaries(); });
  urlEl.addEventListener('input', e => { profile.contactUrl = e.target.value; hasUnsavedEdits = true; });
  wireRemovableImageControl(body.querySelector('[data-role="logoCtrl"]'),
    () => logoPendingFile, f => { logoPendingFile = f; }, 'logo', 'logoOriginalName');
  return card;
}

function buildBioCard(block) {
  const { card, body } = makeCardShell(block);
  body.innerHTML = `
    <label data-help="bioPhoto">${tr('bioPhotoLabel')}</label>
    <div data-role="photoCtrl">${fileCtrlHtml(tr('choosePhoto'), `<button type="button" class="btn btn-small btn-danger" data-role="removeImage">${tr('removeBioPhotoBtn')}</button>`)}</div>
    <label data-help="bioText">${tr('bioTextLabel')}</label>
    <textarea class="linkable" data-role="bioText" rows="6"></textarea>
    <div class="hint-inline">${tr('linkHintBoth')}</div>
  `;
  const bioTextEl = body.querySelector('[data-role="bioText"]');
  bioTextEl.value = profile.bio || '';
  bioTextEl.addEventListener('input', e => { profile.bio = e.target.value; hasUnsavedEdits = true; refreshAllBlockSummaries(); });
  wireRemovableImageControl(body.querySelector('[data-role="photoCtrl"]'),
    () => photoPendingFile, f => { photoPendingFile = f; }, 'photo', 'photoOriginalName');
  return card;
}

function buildTestimonialsCard(block) {
  const { card, body } = makeCardShell(block);
  body.innerHTML = `<div data-role="list"></div><div class="actions"><button class="btn btn-small" data-role="addBtn">${tr('addTestimonialBtn')}</button></div>`;
  const listEl = body.querySelector('[data-role="list"]');
  function renderList() {
    listEl.innerHTML = '';
    testimonials.forEach((tm, i) => {
      const el = document.createElement('div');
      el.className = 'list-block';
      el.innerHTML = `
        <div class="list-block-head"><strong>${tr('testimonialFallback', { n: i + 1 })}</strong><button class="btn btn-small btn-danger" data-action="remove" data-i="${i}">${tr('deleteBtn')}</button></div>
        <label>${tr('textFieldLabel')}</label><textarea class="linkable" data-field="text" data-i="${i}">${escapeHtml(tm.text)}</textarea>
        <div class="hint-inline">${tr('linkHint')}</div>
        <label>${tr('authorLabel')}</label><input type="text" data-field="author" data-i="${i}" value="${escapeAttr(tm.author)}">
        <label>${tr('testimonialRoleLabel')}</label><input type="text" data-field="role" data-i="${i}" value="${escapeAttr(tm.role || '')}">
        <label>${tr('testimonialAvatarLabel')}</label>
        <div data-role="avatarCtrl" data-i="${i}"></div>
      `;
      const avatarHost = el.querySelector('[data-role="avatarCtrl"]');
      avatarHost.innerHTML = fileCtrlHtml(tr('chooseImage'));
      wireFileControl(avatarHost, 'image/*',
        () => tm.avatarPendingFile, () => tm.avatar,
        f => { tm.avatarPendingFile = f; hasUnsavedEdits = true; }, () => tm.avatarOriginalName);
      listEl.appendChild(el);
    });
  }
  body.querySelector('[data-role="addBtn"]').addEventListener('click', () => { testimonials.push({ text: '', author: '', role: '', avatar: null, avatarPendingFile: null }); hasUnsavedEdits = true; renderList(); refreshAllBlockSummaries(); });
  listEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-action="remove"]');
    if (!btn) return;
    testimonials.splice(parseInt(btn.dataset.i, 10), 1);
    hasUnsavedEdits = true;
    renderList();
    refreshAllBlockSummaries();
  });
  listEl.addEventListener('input', e => {
    const field = e.target.dataset.field;
    if (!field) return;
    hasUnsavedEdits = true;
    testimonials[parseInt(e.target.dataset.i, 10)][field] = e.target.value;
  });
  renderList();
  return card;
}

function buildTracksCard(block) {
  const { card, body } = makeCardShell(block);
  body.innerHTML = `<div class="hint" data-help="tracksBlockSelector" style="margin-bottom:10px">${tr('tracksBlockHint')}</div><div data-role="selector"></div>`;
  const host = body.querySelector('[data-role="selector"]');
  const refresh = buildTrackSelectorWidget(host, trackIds, () => { hasUnsavedEdits = true; refreshAllBlockSummaries(); }, trackOverrides, isExample(currentAdReelObj()));
  blockTracksRefresh = refresh;
  return card;
}

function buildTextCard(block) {
  const { card, body } = makeCardShell(block);
  body.innerHTML = `
    <label>${tr('textBlockTitleLabel')}</label>
    <input type="text" data-role="title" value="${escapeAttr(block.title || '')}">
    <label>${tr('bioTextLabel')}</label>
    <textarea class="linkable" data-role="content" rows="4">${escapeHtml(block.content || '')}</textarea>
    <div class="hint-inline">${tr('linkHint')}</div>
    <label data-help="blockAlign">${tr('alignLabel')}</label>
    <select data-role="align">
      <option value="left">${tr('alignLeft')}</option>
      <option value="center">${tr('alignCenter')}</option>
      <option value="right">${tr('alignRight')}</option>
    </select>
  `;
  body.querySelector('[data-role="align"]').value = block.align || 'left';
  body.querySelector('[data-role="title"]').addEventListener('input', e => { block.title = e.target.value; hasUnsavedEdits = true; refreshAllBlockSummaries(); });
  body.querySelector('[data-role="content"]').addEventListener('input', e => { block.content = e.target.value; hasUnsavedEdits = true; refreshAllBlockSummaries(); });
  body.querySelector('[data-role="align"]').addEventListener('change', e => { block.align = e.target.value; hasUnsavedEdits = true; });
  return card;
}

function buildPhotoCard(block) {
  const { card, body } = makeCardShell(block);
  body.innerHTML = `
    <label data-help="blockAlign">${tr('alignLabel')}</label>
    <select data-role="align">
      <option value="left">${tr('alignLeft')}</option>
      <option value="center">${tr('alignCenter')}</option>
      <option value="right">${tr('alignRight')}</option>
    </select>
    <div class="hint-inline">${tr('photoAlignHint')}</div>
    <label>${tr('photoSizeLabel')} <span data-role="sizeValue">${block.size || 100} %</span></label>
    <input type="range" data-role="size" data-photo-size min="20" max="100" step="5" value="${block.size || 100}">
    <label>${tr('photoBlockCaptionLabel')}</label>
    <input type="text" data-role="caption" value="${escapeAttr(block.caption || '')}">
    <div data-role="list" style="margin-top:10px"></div>
    <div class="actions"><button class="btn btn-small" data-role="addBtn">${tr('addImageBtn')}</button></div>
  `;
  body.querySelector('[data-role="align"]').value = block.align || 'left';
  body.querySelector('[data-role="align"]').addEventListener('change', e => { block.align = e.target.value; hasUnsavedEdits = true; });
  // Taille (7/12) : ouverte à tous le 12/12.
  body.querySelector('[data-role="size"]').addEventListener('input', e => {
    const size = Number(e.target.value);
    if (size < 100) block.size = size; else delete block.size;
    body.querySelector('[data-role="sizeValue"]').textContent = size + ' %';
    hasUnsavedEdits = true;
  });
  body.querySelector('[data-role="caption"]').addEventListener('input', e => { block.caption = e.target.value; hasUnsavedEdits = true; });
  const listEl = body.querySelector('[data-role="list"]');
  function renderList() {
    listEl.innerHTML = '';
    block.images.forEach((img, i) => {
      const el = document.createElement('div');
      el.className = 'list-block';
      el.innerHTML = `<div data-role="ctrl"></div><div class="actions"><button class="btn btn-small btn-danger" data-action="remove" data-i="${i}">${tr('removeImageBtn')}</button></div>`;
      const ctrlHost = el.querySelector('[data-role="ctrl"]');
      ctrlHost.innerHTML = fileCtrlHtml(tr('chooseImage'));
      wireFileControl(ctrlHost, 'image/*',
        () => img.pendingFile, () => img.file,
        f => { img.pendingFile = f; hasUnsavedEdits = true; }, () => img.originalFileName);
      listEl.appendChild(el);
    });
  }
  body.querySelector('[data-role="addBtn"]').addEventListener('click', () => {
    block.images.push({ file: null, pendingFile: null });
    hasUnsavedEdits = true;
    renderList();
    refreshAllBlockSummaries();
  });
  listEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-action="remove"]');
    if (!btn) return;
    block.images.splice(parseInt(btn.dataset.i, 10), 1);
    hasUnsavedEdits = true;
    renderList();
    refreshAllBlockSummaries();
  });
  renderList();
  return card;
}

