/* ---------------- Menu « Ajouter… » avec recherche et dossiers (06/11) ----------------
 * Remplace l'ancienne liste déroulante, devenue ingérable avec beaucoup de morceaux : un champ de recherche qui
 * ouvre une liste rangée par dossier (dans l'ordre des dossiers de la bibliothèque, puis « Sans dossier »).
 * On tape quelques lettres (accents et majuscules ignorés) : seuls les éléments dont le titre OU le nom du dossier
 * correspond restent. Flèches pour choisir, Entrée pour ajouter, Échap pour fermer. Servi aux morceaux (AdReel, Pack)
 * et aux Sfx. items : [{ id, title, folderId }] ; folders : [{ id, label }] ; onPick(id). */
function buildAddPicker(hostEl, items, folders, placeholder, onPick) {
  const kind = folders === sfxFolders ? 'sfx' : 'track';
  hostEl.classList.add('add-picker');
  hostEl.innerHTML = `
    <input type="search" class="add-picker-input" data-sel-action="add" placeholder="${escapeAttr(placeholder)}" autocomplete="off" spellcheck="false">
    <div class="add-picker-panel" hidden></div>
  `;
  window.LayerPitchPicker.attach(hostEl.querySelector('.add-picker-panel'), hostEl.querySelector('.add-picker-input'), {
    kind,
    items: () => items.map(it => ({ id: it.id, title: it.title, folderId: it.folderId, modified: contentDates[kind + ':' + it.id] || null })),
    folders: () => folders,
    onPick
  });
}

/* ---------------- Sélecteur de morceaux (bibliothèque -> AdReel ou Pack) ---------------- */
// overridesObj : objet live { [trackId]: { title?, description?, layers?: {li: label}, stingers?: {si: label} } }.
// Fourni uniquement pour l'usage AdReel (jamais pour les Packs) — active l'éditeur "Personnaliser pour cet AdReel".
// allowExamples (4/11) : les morceaux d'exemple ne sont proposés que dans le pack et l'AdReel d'exemple (exampleChoices).
function buildTrackSelectorWidget(hostEl, selectedIds, onChange, overridesObj, allowExamples) {
  const expandedOverrides = new Set(); // état d'affichage de l'éditeur de surcharge, local à ce widget (pas persistant entre rendus de page)

  function layersOf(track) {
    if (track.mode === 'vertical') return track.layers || [];
    return [];
  }

  function overrideEditorHtml(track, ov) {
    const layerArr = layersOf(track);
    const stingerArr = (track.sfxIds || []).map(id => sfxLibrary.find(s => s.id === id)).filter(Boolean);
    const field = (name, labelText, inputTag, helpKey) => `
      <label${helpKey ? ` data-help="${helpKey}"` : ''} style="display:flex;align-items:center;gap:8px;margin-top:8px;">
        <input type="checkbox" data-ov-field="${name}" data-track-id="${track.id}" ${ov[name] !== undefined ? 'checked' : ''} style="width:auto;margin:0;">
        <span style="font-size:11px;color:var(--text-dimmer);">${labelText}</span>
      </label>
      ${ov[name] !== undefined ? inputTag : ''}
    `;
    return `
      ${field('title', tr('titleOverrideLabel'), `<input type="text" data-ov-value="title" data-track-id="${track.id}" value="${escapeAttr(ov.title)}" style="margin-bottom:4px;">`, 'trackOverride')}
      ${field('description', tr('descOverrideLabel'), `<textarea data-ov-value="description" data-track-id="${track.id}" style="margin-bottom:4px;">${escapeHtml(ov.description)}</textarea>`)}
      ${layerArr.length ? `
        <div style="font-size:11px;color:var(--text-dimmer);margin-top:12px;margin-bottom:2px;">${tr('layersHeading')}</div>
        ${layerArr.map((lyr, li) => `
          <label style="display:flex;align-items:center;gap:8px;margin-top:4px;">
            <input type="checkbox" data-ov-layer-toggle="${li}" data-track-id="${track.id}" ${ov.layers && ov.layers[li] !== undefined ? 'checked' : ''} style="width:auto;margin:0;">
            <span style="font-size:11px;color:var(--text-dimmer);min-width:100px;flex-shrink:0;">${escapeAttr(lyr.label) || tr('layerFallback', { n: li + 1 })} :</span>
            ${ov.layers && ov.layers[li] !== undefined ? `<input type="text" data-ov-layer-value="${li}" data-track-id="${track.id}" value="${escapeAttr(ov.layers[li])}" style="flex:1">` : ''}
          </label>
        `).join('')}
      ` : ''}
      ${stingerArr.length ? `
        <div style="font-size:11px;color:var(--text-dimmer);margin-top:12px;margin-bottom:2px;">${tr('stingersHeading')}</div>
        ${stingerArr.map((sfx, si) => `
          <label style="display:flex;align-items:center;gap:8px;margin-top:4px;">
            <input type="checkbox" data-ov-stinger-toggle="${sfx.id}" data-track-id="${track.id}" ${ov.sfx && ov.sfx[sfx.id] !== undefined ? 'checked' : ''} style="width:auto;margin:0;">
            <span style="font-size:11px;color:var(--text-dimmer);min-width:100px;flex-shrink:0;">${escapeAttr(sfx.title) || tr('sfxFallback', { n: si + 1 })} :</span>
            ${ov.sfx && ov.sfx[sfx.id] !== undefined ? `<input type="text" data-ov-stinger-value="${sfx.id}" data-track-id="${track.id}" value="${escapeAttr(ov.sfx[sfx.id])}" style="flex:1">` : ''}
          </label>
        `).join('')}
      ` : ''}
    `;
  }

  function render() {
    hostEl.innerHTML = '';
    if (library.length === 0) {
      hostEl.innerHTML = `<div class="hint">${tr('noTracksInLibrary')}</div>`;
      return;
    }
    selectedIds.slice().forEach((id, idx) => {
      const track = library.find(t => t.id === id);
      if (!track) return;
      const row = document.createElement('div');
      row.dataset.dragId = id;
      const headButtons = `
        <button type="button" class="btn btn-icon" aria-label="${tr('moveUp')}" title="${tr('moveUp')}" data-sel-action="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}><span class="lp-i lp-i-arrow-up" aria-hidden="true"></span></button>
        <button type="button" class="btn btn-icon" aria-label="${tr('moveDown')}" title="${tr('moveDown')}" data-sel-action="down" data-idx="${idx}" ${idx === selectedIds.length - 1 ? 'disabled' : ''}><span class="lp-i lp-i-arrow-down" aria-hidden="true"></span></button>
        <button type="button" class="btn btn-icon btn-danger" data-sel-action="remove" data-idx="${idx}">${tr('removeBtn')}</button>
      `;
      if (!overridesObj) {
        row.className = 'layer-row sel-track-item';
        row.innerHTML = `${dragHandleHtml()}<span style="flex:1">${escapeAttr(track.title) || tr('untitledFallback')}</span>${headButtons}`;
        hostEl.appendChild(row);
        return;
      }
      const ov = overridesObj[track.id] || {};
      const hasOverride = !!(ov.title !== undefined || ov.description !== undefined || (ov.layers && Object.keys(ov.layers).length) || (ov.sfx && Object.keys(ov.sfx).length));
      const expanded = expandedOverrides.has(track.id);
      row.className = 'list-block sel-track-item';
      row.style.marginBottom = '6px';
      row.innerHTML = `
        <div style="display:flex; align-items:center; gap:10px;">
          ${dragHandleHtml()}
          <button type="button" class="btn btn-icon" aria-label="${tr('toggleOpenTitle')}" title="${tr('toggleOpenTitle')}" data-sel-action="toggle-override" data-track-id="${track.id}">${expanded ? '<span class="lp-i lp-i-chevron-down" aria-hidden="true"></span>' : '<span class="lp-i lp-i-chevron-right" aria-hidden="true"></span>'}</button>
          <span style="flex:1">${hasOverride ? '✎ ' : ''}${escapeAttr(track.title) || tr('untitledFallback')}</span>
          ${headButtons}
        </div>
        <div class="list-block-body${expanded ? '' : ' collapsed'}" style="margin-top:8px">
          ${overrideEditorHtml(track, ov)}
        </div>
      `;
      hostEl.appendChild(row);
    });
    const unselected = exampleChoices(library.filter(t => !selectedIds.includes(t.id)), allowExamples);
    const addRow = document.createElement('div');
    addRow.style.marginTop = '8px';
    hostEl.appendChild(addRow);
    if (unselected.length) {
      buildAddPicker(addRow, unselected, libraryFolders, tr('addTrackOption'), id => { selectedIds.push(id); onChange(); render(); });
    } else {
      addRow.innerHTML = `<div class="hint-inline">${tr('allTracksIncluded')}</div>`;
    }
    hostEl.querySelectorAll('button[data-sel-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.selAction;
        if (action === 'toggle-override') {
          const trackId = btn.dataset.trackId;
          if (expandedOverrides.has(trackId)) expandedOverrides.delete(trackId); else expandedOverrides.add(trackId);
          render();
          return;
        }
        const idx = parseInt(btn.dataset.idx, 10);
        if (action === 'up' && idx > 0) { const tmp = selectedIds[idx - 1]; selectedIds[idx - 1] = selectedIds[idx]; selectedIds[idx] = tmp; }
        else if (action === 'down' && idx < selectedIds.length - 1) { const tmp = selectedIds[idx + 1]; selectedIds[idx + 1] = selectedIds[idx]; selectedIds[idx] = tmp; }
        else if (action === 'remove') { selectedIds.splice(idx, 1); }
        onChange();
        render();
      });
    });

    if (!overridesObj) return;

    function getOrCreateOverride(trackId) {
      if (!overridesObj[trackId]) overridesObj[trackId] = {};
      return overridesObj[trackId];
    }
    function pruneIfEmpty(trackId) {
      const ov = overridesObj[trackId];
      if (!ov) return;
      const empty = ov.title === undefined && ov.description === undefined
        && (!ov.layers || Object.keys(ov.layers).length === 0)
        && (!ov.sfx || Object.keys(ov.sfx).length === 0);
      if (empty) delete overridesObj[trackId];
    }

    hostEl.querySelectorAll('[data-ov-field]').forEach(cb => {
      cb.addEventListener('change', () => {
        const trackId = cb.dataset.trackId;
        const field = cb.dataset.ovField;
        const track = library.find(t => t.id === trackId);
        const ov = getOrCreateOverride(trackId);
        if (cb.checked) { ov[field] = track ? (track[field] || '') : ''; }
        else { delete ov[field]; pruneIfEmpty(trackId); }
        onChange();
        render();
      });
    });
    hostEl.querySelectorAll('[data-ov-value]').forEach(input => {
      input.addEventListener('input', () => {
        const trackId = input.dataset.trackId;
        const field = input.dataset.ovValue;
        const ov = getOrCreateOverride(trackId);
        ov[field] = input.value;
        onChange();
      });
    });
    hostEl.querySelectorAll('[data-ov-layer-toggle]').forEach(cb => {
      cb.addEventListener('change', () => {
        const trackId = cb.dataset.trackId;
        const li = parseInt(cb.dataset.ovLayerToggle, 10);
        const track = library.find(t => t.id === trackId);
        const ov = getOrCreateOverride(trackId);
        if (!ov.layers) ov.layers = {};
        if (cb.checked) { const arr = track ? layersOf(track) : []; ov.layers[li] = (arr[li] && arr[li].label) || ''; }
        else { delete ov.layers[li]; if (Object.keys(ov.layers).length === 0) delete ov.layers; pruneIfEmpty(trackId); }
        onChange();
        render();
      });
    });
    hostEl.querySelectorAll('[data-ov-layer-value]').forEach(input => {
      input.addEventListener('input', () => {
        const trackId = input.dataset.trackId;
        const li = parseInt(input.dataset.ovLayerValue, 10);
        const ov = getOrCreateOverride(trackId);
        if (!ov.layers) ov.layers = {};
        ov.layers[li] = input.value;
        onChange();
      });
    });
    hostEl.querySelectorAll('[data-ov-stinger-toggle]').forEach(cb => {
      cb.addEventListener('change', () => {
        const trackId = cb.dataset.trackId;
        const sfxId = cb.dataset.ovStingerToggle;
        const ov = getOrCreateOverride(trackId);
        if (!ov.sfx) ov.sfx = {};
        if (cb.checked) { const sfx = sfxLibrary.find(s => s.id === sfxId); ov.sfx[sfxId] = (sfx && sfx.title) || ''; }
        else { delete ov.sfx[sfxId]; if (Object.keys(ov.sfx).length === 0) delete ov.sfx; pruneIfEmpty(trackId); }
        onChange();
        render();
      });
    });
    hostEl.querySelectorAll('[data-ov-stinger-value]').forEach(input => {
      input.addEventListener('input', () => {
        const trackId = input.dataset.trackId;
        const sfxId = input.dataset.ovStingerValue;
        const ov = getOrCreateOverride(trackId);
        if (!ov.sfx) ov.sfx = {};
        ov.sfx[sfxId] = input.value;
        onChange();
      });
    });
  }
  render();
  // Glisser-déposer (29/08, retour de Jules-Antoine : les flèches ↑/↓ ne sont plus l'interaction
  // principale attendue, gardées uniquement comme repli accessible/clavier) -- réutilise le même mécanisme
  // que les listes maître de couches/boucles/sections, généralisé pour accepter ici un tableau de simples
  // identifiants plutôt que d'objets {id, ...}. Câblé UNE SEULE FOIS ici (hors de render()) : hostEl est un
  // conteneur persistant reçu de l'appelant, réutilisé tel quel à travers tous les rendus successifs de ce
  // widget (seul son contenu est vidé/reconstruit à chaque render()) -- l'appeler depuis l'intérieur de
  // render() aurait empilé un nouveau jeu d'écouteurs à chaque rendu.
  wireArrayDragReorder(hostEl, 'sel-track-item', () => selectedIds, () => { onChange(); render(); });
  return render;
}

// Note : pas de buildPackSelectorWidget ici — une fonction du même nom existe déjà plus bas dans ce
// fichier (créée à l'origine pour le sélecteur de packs du bloc "Packs" d'un AdReel) et fait exactement
// le même travail (liste ordonnée + réordonnancement + ajout via menu déroulant) ; les Collections la
// réutilisent telle quelle plutôt que d'en dupliquer une seconde.
function saveWorkingPendingIntoCurrent() {
  const ar = adReels.find(a => a.id === currentAdReelId);
  if (ar) { ar.logoPendingFile = logoPendingFile; ar.photoPendingFile = photoPendingFile; ar.themeBgImagePendingFile = themeBgImagePendingFile; }
}
function switchAdReel(newId) {
  undoClear(); // l'annulation d'un bloc vise l'AdReel affiché : on la coupe en le changeant
  saveWorkingPendingIntoCurrent();
  const ar = adReels.find(a => a.id === newId);
  if (!ar) return;
  currentAdReelId = newId;
  blocks = ar.blocks;
  profile = ar.profile;
  testimonials = ar.testimonials;
  trackIds = ar.trackIds;
  trackOverrides = ar.trackOverrides || (ar.trackOverrides = {});
  logoPendingFile = ar.logoPendingFile || null;
  photoPendingFile = ar.photoPendingFile || null;
  themeBgImagePendingFile = ar.themeBgImagePendingFile || null;
  fillAppearanceFields();
  rebuildAllCards();
  renderAdReelSelect();
  renderManageAdreels();
}
// AdReel à lien privé (6/10) : l'adresse seule ne suffit pas. Lien magique : le jeton n'est montré qu'une fois, à sa création, donc ni « Copier »
// ni « Partager » ne peuvent le reconstituer -- on explique quoi faire plutôt que d'envoyer une adresse qui affiche « page privée ».
// Mot de passe : l'adresse se partage normalement ; on rappelle d'envoyer le mot de passe à part. Renvoie true si l'action doit s'arrêter.
function privateLinkNotice(adReelId) {
  const ar = adReels.find(a => a.id === adReelId);
  if (!ar) return false;
  if (ar.accessMode === 'magic') { window.LayerPitchNotify.info(tr('shareMagicBlocked')); return true; }
  if (ar.accessMode === 'password') window.LayerPitchNotify.info(tr('sharePasswordReminder'));
  return false;
}
// Texte quand il n'y a pas (encore) de lien public : en mode tutoriel, le compte est fictif, il n'aura jamais de vrai lien.
// item (optionnel, 4/11) : l'AdReel ou le pack concerné -- un exemple n'a jamais de page publique, on le dit plutôt que « lien en attente ».
function adReelUrlMissingText(item) {
  if (isExample(item)) return tr(packs.includes(item) ? 'examplePackNoPage' : 'exampleAdreelNoPage');
  return tr(isTutoMode() ? 'tutoNoPublicLink' : 'adreelUrlPending');
}
function computeAdReelUrl(adReelId) {
  if (isTutoMode()) return null; // compte fictif : aucun lien public réel (ni copie, ni partage, ni « Visualiser »)
  if (isExample(adReels.find(a => a.id === adReelId))) return null; // AdReel Démo d'exemple (4/11) : aucune page publique
  // Lien public = chemin joli du handle sur beta.layerpitch.com (voir 404.html). Jamais de lien de substitution :
  // tant que le handle n'est pas chargé (asynchrone, voir refreshMyComposerHandle), il n'y a simplement pas encore
  // de lien à afficher -- null est un état transitoire normal. (Le lien github.io des dépôts personnels a disparu
  // avec la publication via GitHub, le 24/09.)
  if (myComposerHandle) {
    const base = `https://beta.layerpitch.com/${encodeURIComponent(myComposerHandle)}/`;
    if (adReelId === 'main') return base;
    // Nom choisi pour l'AdReel (27/09) : /<nom>/<adreel> ; sinon son code, comme avant.
    const ar = adReels.find(a => a.id === adReelId);
    return ar && ar.slug ? base + encodeURIComponent(ar.slug) : `${base}?adreel=${encodeURIComponent(adReelId)}`;
  }
  return null;
}
// Pack et collection : même adresse publique que l'AdReel (handle du compositeur). Avant le 24/09, toujours
// construite sur github.io -- faux pour tout compositeur sans dépôt GitHub (« ton-compte.github.io/… »). null tant
// que le handle n'est pas chargé, comme computeAdReelUrl.
function computePackUrl(packId) {
  if (!myComposerHandle) return null;
  if (isExample(packs.find(p => p.id === packId))) return null; // pack d'exemple (4/11) : aucune page publique
  return `https://beta.layerpitch.com/${encodeURIComponent(myComposerHandle)}/pack.html?id=${encodeURIComponent(packId)}`;
}
function computeCollectionUrl(collectionId) {
  if (!myComposerHandle) return null;
  return `https://beta.layerpitch.com/${encodeURIComponent(myComposerHandle)}/collection.html?id=${encodeURIComponent(collectionId)}`;
}
// Code d'intégration (iframe) : même URL publique que "Copier le lien", avec &embed=1 en plus --
// pack.html/collection.html s'en servent pour remplacer le discret "← Retour" par un vrai bouton
// visible ramenant l'auditeur vers l'AdReel principal (voir embedMode, pack.html/collection.html).
function buildEmbedSnippet(url, title) {
  return `<iframe src="${url}" width="100%" height="700" style="border:0;border-radius:8px;max-width:640px;" allow="autoplay" loading="lazy" title="${escapeAttr(title)}"></iframe>`;
}
function openEmbedModal(url, itemTitle, hintKey) {
  document.getElementById('embedModalSub').textContent = tr(hintKey);
  document.getElementById('embedCodeArea').value = buildEmbedSnippet(url, itemTitle || 'LayerPitch');
  document.getElementById('embedModalOverlay').style.display = 'flex';
}
document.getElementById('embedCloseBtn').addEventListener('click', () => {
  document.getElementById('embedModalOverlay').style.display = 'none';
});
document.getElementById('embedCopyBtn').addEventListener('click', async () => {
  const area = document.getElementById('embedCodeArea');
  try {
    await navigator.clipboard.writeText(area.value);
  } catch (e) {
    area.select();
    document.execCommand('copy');
  }
  const statusEl = document.getElementById('embedCopyStatus');
  statusEl.classList.add('visible');
  setTimeout(() => statusEl.classList.remove('visible'), 1500);
});
function renderAdReelSelect() {
  const sel = document.getElementById('adReelSelect');
  sel.innerHTML = adReels.map(a => `<option value="${a.id}"${a.id === currentAdReelId ? ' selected' : ''}>${escapeAttr(a.label || a.id)}${flagOpen('universal_menus') ? '' : ' (' + escapeAttr(a.id) + ')'}</option>`).join('');
  const url = computeAdReelUrl(currentAdReelId);
  const box = document.getElementById('adReelUrlBox');
  box.innerHTML = url
    ? `<a href="${url}" target="_blank" rel="noopener">${escapeAttr(url)}</a>`
    : escapeAttr(adReelUrlMissingText(currentAdReelObj()));
  const linkButtons = document.getElementById('adReelLinkButtons');
  if (linkButtons) linkButtons.hidden = isTutoMode(); // copier / partager / intégrer un lien qui n'existe pas : masqués
  // AdReel Démo d'exemple (4/11) : copier / partager / intégrer grisés (pas de page publique) ; « Prévisualiser » marche.
  const curIsExample = isExample(currentAdReelObj());
  ['btnCopyAdReelUrl', 'btnShareAdReelUrl'].forEach(id => { const b = document.getElementById(id); b.disabled = curIsExample; b.title = curIsExample ? tr('exampleAdreelNoPage') : ''; });
  document.getElementById('btnDeleteAdReel').disabled = (currentAdReelId === 'main' || adReels.length <= 1);
  // Code d'intégration (liste de morceaux uniquement, voir embedMode côté index.html) : désactivé si
  // cet AdReel n'a aucun bloc "Morceaux" -- rien à intégrer, plutôt qu'un lecteur vide et déroutant.
  const ar = adReels.find(a => a.id === currentAdReelId);
  const hasTracksBlock = !!(ar && (ar.blocks || []).some(b => b.type === 'tracks'));
  const embedBtn = document.getElementById('btnEmbedAdReelTracks');
  embedBtn.disabled = !hasTracksBlock || curIsExample;
  embedBtn.title = curIsExample ? tr('exampleAdreelNoPage') : (hasTracksBlock ? '' : tr('embedAdreelTracksDisabledHint'));
}
function renderManageAdreels() {
  const masterHost = document.getElementById('manageAdreelsMaster');
  const detailHost = document.getElementById('manageAdreelsDetail');
  if (!masterHost || !detailHost) return; // panneau pas encore dans le DOM au tout premier rendu
  if (!manageAdreelsSelectedId || !adReels.some(a => a.id === manageAdreelsSelectedId)) {
    manageAdreelsSelectedId = currentAdReelId;
  }

  renderOrgMasterList(masterHost, adReels, adReelFolders, collapsedAdReelFolderIds, {
    selectedId: manageAdreelsSelectedId,
    selectAction: 'select-manage-adreel',
    toggleFolderAction: 'toggle-adreel-folder',
    deleteFolderAction: 'delete-adreel-folder',
    folderFieldAttr: 'data-adreel-folder-field',
    folderFallbackKey: 'orgFolderFallback',
    buildRowInner: a => `
      <span class="seq-master-item-label">${escapeAttr(a.label || a.id)}</span>
      ${isExample(a) ? exampleBadgeHtml() : ''}
      ${a.id === currentAdReelId ? `<span class="badge">${tr('currentAdreelBadge')}</span>` : ''}
    `
  });
  wireOrgDragDrop(masterHost, () => adReels, () => adReelFolders, renderManageAdreels); // conteneur statique du HTML -- voir commentaire de wireOrgDragDrop

  const selected = adReels.find(a => a.id === manageAdreelsSelectedId);
  detailHost.innerHTML = '';
  if (!selected) return;
  const url = computeAdReelUrl(selected.id);
  const canDelete = !(selected.id === 'main' || adReels.length <= 1);
  detailHost.innerHTML = `
    <div class="list-block-head">
      <div class="list-block-head-left" style="flex:1;gap:8px;">
        <input type="text" data-manage-adreel-field="label" data-id="${selected.id}" value="${escapeAttr(selected.label || selected.id)}"${currentUserIsAdmin ? ` class="manage-adreel-name-input" title="${escapeAttr(tr('renameAdreelHint'))}"` : ''} style="font-weight:600;border:1px solid transparent;background:transparent;padding:2px 4px;flex:1;min-width:120px;">
        ${currentUserIsAdmin ? `<button type="button" class="manage-adreel-rename-btn" data-action="focus-adreel-name" title="${escapeAttr(tr('renameAdreelHint'))}" aria-label="${escapeAttr(tr('renameAdreelHint'))}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg></button>` : ''}
        ${selected.id === currentAdReelId ? `<span class="badge">${tr('currentAdreelBadge')}</span>` : ''}
      </div>
      <span class="hint-inline" style="font-family:monospace;white-space:nowrap;">${escapeAttr(selected.id)}</span>
    </div>
    <div class="hint-inline" style="margin-top:6px;word-break:break-all;">${url ? `<a href="${url}" target="_blank" rel="noopener">${escapeAttr(url)}</a>` : escapeAttr(adReelUrlMissingText(selected))}</div>
    <div class="actions" style="margin-top:10px;flex-wrap:wrap;">
      <button class="btn btn-small" data-action="edit-adreel" data-id="${selected.id}" type="button">${tr('editAdreelBtn')}</button>
      <button class="btn btn-small" data-action="duplicate-adreel" data-id="${selected.id}" type="button" ${isExample(selected) ? `disabled title="${escapeAttr(tr('exampleNoCopy'))}"` : ''}>${tr('duplicateAdreelBtn')}</button>
      <button class="btn btn-small" data-action="copy-adreel-url-manage" data-id="${selected.id}" type="button" ${isExample(selected) ? `disabled title="${escapeAttr(tr('exampleAdreelNoPage'))}"` : ''}>${tr('copyLink')}</button>
      <button class="btn btn-small" data-action="share-adreel-url-manage" data-id="${selected.id}" type="button" ${isExample(selected) ? `disabled title="${escapeAttr(tr('exampleAdreelNoPage'))}"` : ''}>${tr('shareBtn')}</button>
      <button class="btn btn-small btn-danger" data-action="delete-adreel-manage" data-id="${selected.id}" type="button" ${canDelete ? '' : 'disabled'} title="${canDelete ? '' : escapeAttr(tr('cantDeleteLastAdreel'))}">${tr('deleteBtn')}</button>
    </div>
  `;
}
document.getElementById('btnAddAdReelFolder').addEventListener('click', () => {
  adReelFolders.unshift({ id: genId(), label: tr('defaultOrgFolderLabel', { n: adReelFolders.length + 1 }) });
  hasUnsavedEdits = true;
  renderManageAdreels();
});
document.getElementById('manageAdreelsContainer').addEventListener('input', e => {
  const folderField = e.target.dataset.adreelFolderField;
  if (folderField === 'label') {
    const folder = adReelFolders.find(f => f.id === e.target.dataset.folderId);
    if (folder) { folder.label = e.target.value; hasUnsavedEdits = true; }
    return;
  }
  const field = e.target.dataset.manageAdreelField;
  if (field !== 'label') return;
  const id = e.target.dataset.id;
  const ar = adReels.find(a => a.id === id);
  if (!ar) return;
  ar.label = e.target.value;
  hasUnsavedEdits = true;
  renderAdReelSelect(); // le libellé renommé doit se refléter immédiatement dans le sélecteur de la barre latérale
});
document.getElementById('manageAdreelsContainer').addEventListener('click', async e => {
  const selectBtn = e.target.closest('[data-action="select-manage-adreel"]');
  if (selectBtn) { manageAdreelsSelectedId = selectBtn.dataset.dragId; renderManageAdreels(); return; }
  const folderToggleBtn = e.target.closest('[data-action="toggle-adreel-folder"]');
  if (folderToggleBtn) {
    const fid = folderToggleBtn.dataset.folderId;
    if (collapsedAdReelFolderIds.has(fid)) collapsedAdReelFolderIds.delete(fid); else collapsedAdReelFolderIds.add(fid);
    renderManageAdreels();
    return;
  }
  const folderDeleteBtn = e.target.closest('[data-action="delete-adreel-folder"]');
  if (folderDeleteBtn) {
    const fid = folderDeleteBtn.dataset.folderId;
    if (await deleteOrgFolder(adReelFolders, adReels, fid)) {
      collapsedAdReelFolderIds.delete(fid);
      hasUnsavedEdits = true;
      renderManageAdreels();
    }
    return;
  }
  // Crayon à côté du nom (admin, 09/12) : place le curseur dans le champ du nom, texte sélectionné, prêt à retaper.
  if (e.target.closest('[data-action="focus-adreel-name"]')) {
    const input = document.querySelector('#manageAdreelsDetail [data-manage-adreel-field="label"]');
    if (input) { input.focus(); input.select(); }
    return;
  }
  const editBtn = e.target.closest('[data-action="edit-adreel"]');
  if (editBtn) { switchAdReel(editBtn.dataset.id); switchTab('content'); return; }
  const dupBtn = e.target.closest('[data-action="duplicate-adreel"]');
  if (dupBtn) { openNewAdReelModal(dupBtn.dataset.id); return; }
  const delBtn = e.target.closest('[data-action="delete-adreel-manage"]');
  if (delBtn) { if (!delBtn.disabled) deleteAdReel(delBtn.dataset.id); return; }
  const copyBtn = e.target.closest('[data-action="copy-adreel-url-manage"]');
  if (copyBtn) {
    const url = computeAdReelUrl(copyBtn.dataset.id);
    if (!url) { window.LayerPitchNotify.info(adReelUrlMissingText(adReels.find(a => a.id === copyBtn.dataset.id))); return; }
    if (privateLinkNotice(copyBtn.dataset.id)) return;
    const done = () => { const original = copyBtn.textContent; copyBtn.textContent = tr('copiedStatus'); setTimeout(() => { copyBtn.textContent = original; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(() => { window.LayerPitchNotify.error(tr('copyFailedAlert')); });
    } else { window.LayerPitchNotify.error(tr('copyFailedAlert')); }
    return;
  }
  const shareBtn = e.target.closest('[data-action="share-adreel-url-manage"]');
  if (shareBtn) {
    const shareUrl = computeAdReelUrl(shareBtn.dataset.id);
    if (!shareUrl) { window.LayerPitchNotify.info(adReelUrlMissingText(adReels.find(a => a.id === shareBtn.dataset.id))); return; }
    if (privateLinkNotice(shareBtn.dataset.id)) return;
    const ar = adReels.find(a => a.id === shareBtn.dataset.id);
    const result = await shareViaSocialsOrFallback(shareUrl, (ar && ar.label) || 'LayerPitch');
    if (result === 'copied') {
      const original = shareBtn.textContent;
      shareBtn.textContent = tr('copiedStatus');
      setTimeout(() => { shareBtn.textContent = original; }, 1500);
    } else if (result === 'unavailable') { window.LayerPitchNotify.error(tr('copyFailedAlert')); }
    return;
  }
});
// Choisir un AdReel dans la liste, c'est presque toujours pour l'éditer (06/11) : on bascule sur l'onglet Contenu,
// comme le font déjà la liste « Gérer les AdReels » et la recherche rapide.
document.getElementById('adReelSelect').addEventListener('change', e => { switchAdReel(e.target.value); openTab('content'); });
document.getElementById('btnCopyAdReelUrl').addEventListener('click', () => {
  const url = computeAdReelUrl(currentAdReelId);
  if (!url) { window.LayerPitchNotify.info(adReelUrlMissingText(currentAdReelObj())); return; }
  if (privateLinkNotice(currentAdReelId)) return;
  const btn = document.getElementById('btnCopyAdReelUrl');
  const done = () => { const original = btn.textContent; btn.textContent = tr('copiedStatus'); setTimeout(() => { btn.textContent = original; }, 1500); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(() => { window.LayerPitchNotify.error(tr('copyFailedAlert')); });
  } else {
    window.LayerPitchNotify.error(tr('copyFailedAlert'));
  }
});
document.getElementById('btnEmbedAdReelTracks').addEventListener('click', () => {
  const baseUrl = computeAdReelUrl(currentAdReelId);
  if (!baseUrl) { window.LayerPitchNotify.info(adReelUrlMissingText(currentAdReelObj())); return; }
  const ar = adReels.find(a => a.id === currentAdReelId);
  // computeAdReelUrl('main') ne contient pas encore de "?" (juste la racine) -- &embed=1 supposerait à
  // tort un "?" déjà présent, contrairement à computePackUrl/computeCollectionUrl (toujours "?id=...").
  const url = baseUrl + (baseUrl.includes('?') ? '&' : '?') + 'embed=1';
  openEmbedModal(url, (ar && ar.label) || 'LayerPitch', 'embedModalHintAdreelTracks');
});
document.getElementById('btnShareAdReelUrl').addEventListener('click', async () => {
  const shareUrl = computeAdReelUrl(currentAdReelId);
  if (!shareUrl) { window.LayerPitchNotify.info(adReelUrlMissingText(currentAdReelObj())); return; }
  if (privateLinkNotice(currentAdReelId)) return;
  const btn = document.getElementById('btnShareAdReelUrl');
  const ar = adReels.find(a => a.id === currentAdReelId);
  const result = await shareViaSocialsOrFallback(shareUrl, (ar && ar.label) || 'LayerPitch');
  if (result === 'copied') {
    const original = btn.textContent;
    btn.textContent = tr('copiedStatus');
    setTimeout(() => { btn.textContent = original; }, 1500);
  } else if (result === 'unavailable') {
    window.LayerPitchNotify.error(tr('copyFailedAlert'));
  }
});

// Apparence du Backstage (thème jour/nuit, couleur de fond, image de fond en filigrane) : réglages locaux à cet
// ordinateur, sans rapport avec l'apparence publique. Depuis le 29/09 le code est dans layerpitch-appearance.js, commun
// à toutes les pages d'espace (mêmes clés de stockage qu'avant : le réglage existant est conservé).
window.LayerPitchAppearance.mountPanel(document.getElementById('backstageAppearanceHost'));
// Bloc repliable (clic ou Entrée/Espace sur le titre) ; l'état est mémorisé sur cet ordinateur, ouvert par défaut.
(function () {
  const legend = document.getElementById('backstageAppearanceLegend');
  const host = document.getElementById('backstageAppearanceHost');
  if (!legend || !host) return;
  const KEY = 'layerpitch_backstage_appearance_collapsed';
  const set = (collapsed, save) => {
    host.hidden = collapsed;
    legend.setAttribute('aria-expanded', String(!collapsed));
    if (save) { try { localStorage.setItem(KEY, collapsed ? '1' : '0'); } catch (e) { /* stockage bloqué */ } }
  };
  let initial = false;
  try { initial = localStorage.getItem(KEY) === '1'; } catch (e) { /* stockage bloqué */ }
  set(initial, false);
  const toggle = () => set(!host.hidden, true);
  legend.addEventListener('click', toggle);
  legend.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
})();

// Purge ponctuelle (11 septembre, audit sécurité) : le panneau "Stockage média (Cloudflare R2)" qui
// stockait les clés secrètes R2 maîtresses en clair dans localStorage a été retiré — create-media-signed-url
// couvre déjà tous les cas d'usage avec des URLs signées à courte durée de vie, sans jamais exposer
// ces clés au navigateur. Si une session précédente les avait mémorisées ici, on les efface au
// prochain chargement plutôt que de les laisser traîner indéfiniment sur le disque.
try {
  ['layerpitch_backstage_r2_account_id', 'layerpitch_backstage_r2_bucket',
   'layerpitch_backstage_r2_access_key_id', 'layerpitch_backstage_r2_secret_access_key']
    .forEach((k) => localStorage.removeItem(k));
} catch (e) { /* stockage bloqué : rien à purger de toute façon */ }

function buildBlocksForNewAdReel(source, importExtraBlocks) {
  // Bug corrigé (16 juillet) : l'ancienne version partait toujours de freshBlocks() (ordre figé
  // header/bio/testimonials/tracks), puis collait les blocs "extra" à la fin — la position réelle des
  // blocs dans l'AdReel source (ex. une Bio déplacée tout en bas) était donc toujours perdue à l'import.
  // Ici, on reconstruit dans l'ordre exact de source.blocks ; les cases à cocher (importHeader, importBio,
  // etc.) ne contrôlent QUE le contenu copié (profil, témoignages, morceaux), jamais la position des blocs.
  if (!source) return freshBlocks();
  const blocks = source.blocks.map(b => {
    if (SINGLETON_TYPES.includes(b.type)) {
      const fresh = { id: genId(), type: b.type };
      if (b.appearance) fresh.appearance = Object.assign({}, b.appearance);
      // Réglages par élément (police perso du titre, couleurs du sous-titre…) : oubliés à la duplication jusqu'au 08/12.
      if (b.elementAppearance) fresh.elementAppearance = JSON.parse(JSON.stringify(b.elementAppearance));
      return fresh;
    }
    if (!importExtraBlocks) return null;
    const clone = { ...b, id: genId() };
    if (b.appearance) clone.appearance = Object.assign({}, b.appearance); // copie indépendante, pas la même référence que le bloc source
    if (b.elementAppearance) clone.elementAppearance = JSON.parse(JSON.stringify(b.elementAppearance)); // objets imbriqués : copie profonde
    if (b.type === 'photo') clone.images = (b.images || []).map(img => ({ file: img.file || null, originalFileName: img.originalFileName || null, pendingFile: null }));
    if (b.type === 'video') clone.videos = (b.videos || []).map(v => ({ title: v.title || '', url: v.url || '', comment: v.comment || '', thumbnail: v.thumbnail || null, thumbnailOriginalName: v.thumbnailOriginalName || null, pendingThumbnail: null, source: v.source === 'library' ? 'library' : 'url', libraryVideoId: v.libraryVideoId || null, ...videoMontageFields(v) }));
    if (b.type === 'packs') clone.packIds = (b.packIds || []).slice();
    if (b.type === 'collections') clone.collectionIds = (b.collectionIds || []).slice();
    if (b.type === 'sfx') clone.sfxIds = (b.sfxIds || []).slice();
    if (b.type === 'socials') clone.socialIds = (b.socialIds || []).slice();
    if (b.type === 'story') clone.steps = (b.steps || []).map(s => Object.assign({}, s, { actions: (s.actions || []).map(a => Object.assign({}, a)) })); // l'image en attente (File) suit
    // Aperçu du lien : l'image suit aussi depuis le 08/12. Les deux AdReels citent le même fichier, sans risque depuis le
    // 23/11 (une image n'est effacée que si plus rien ne la cite, voir allReferencedR2Keys) ; une image pas encore
    // publiée est envoyée une fois par AdReel, sous l'id de chaque bloc.
    if (b.type === 'linkpreview') { clone.image = b.image || null; clone.imageOriginalName = b.imageOriginalName || null; clone.pendingFile = b.pendingFile || null; }
    return clone;
  }).filter(Boolean);
  // Aucun bloc n'est obligatoire (24/11) : plus de réinjection des blocs absents de la source.
  return blocks;
}
function openNewAdReelModal(duplicateFromId) {
  const sourceSel = document.getElementById('newAdReelSource');
  sourceSel.innerHTML = `<option value="">${tr('noneEmptyAdreel')}</option>` +
    adReels.map(a => `<option value="${a.id}">${escapeAttr(a.label || a.id)} (${escapeAttr(a.id)})</option>`).join('');
  const dupSource = duplicateFromId ? adReels.find(a => a.id === duplicateFromId) : null;
  document.getElementById('newAdReelLabel').value = dupSource ? tr('duplicateLabelSuffix', { label: dupSource.label || dupSource.id }) : '';
  // Langue de publication par défaut d'un AdReel vide (15/09, retour direct de Jules-Antoine) :
  // suit la langue d'AFFICHAGE du Backstage (currentLang()) plutôt qu'un 'fr' figé -- un
  // compositeur qui utilise le Backstage en anglais s'attend à ce qu'un AdReel neuf parte lui aussi
  // en anglais, pas à devoir changer ce champ à chaque création. Un AdReel dupliqué garde, lui,
  // toujours la langue réelle de sa source (comportement inchangé).
  document.getElementById('newAdReelLang').value = dupSource ? (dupSource.lang || 'fr') : currentLang();
  sourceSel.value = duplicateFromId || '';
  ['importHeader', 'importBio', 'importTestimonials', 'importAppearance', 'importTracks', 'importExtraBlocks'].forEach(id => {
    document.getElementById(id).checked = !!dupSource;
  });
  updateNewAdReelImportState();
  document.getElementById('newAdReelModalOverlay').style.display = 'flex';
  document.getElementById('newAdReelLabel').focus();
  document.getElementById('newAdReelLabel').select();
}
function updateNewAdReelImportState() {
  const hasSource = !!document.getElementById('newAdReelSource').value;
  document.getElementById('newAdReelImportOptions').classList.toggle('disabled', !hasSource);
}
document.getElementById('newAdReelSource').addEventListener('change', updateNewAdReelImportState);
document.getElementById('btnAddAdReel').addEventListener('click', () => openNewAdReelModal());
document.getElementById('newAdReelCancel').addEventListener('click', () => {
  document.getElementById('newAdReelModalOverlay').style.display = 'none';
});
document.getElementById('newAdReelOk').addEventListener('click', async () => {
  const label = document.getElementById('newAdReelLabel').value.trim();
  if (!label) { window.LayerPitchNotify.info(tr('giveNameAlert')); return; }
  // Nom déjà pris (06/11, AdReel « Joris » créé deux fois à un jour d'écart sans le savoir) : on prévient
  // avant de créer un second AdReel du même nom, au lieu de le créer en silence.
  const sameName = adReels.find(a => (a.label || a.id).trim().toLowerCase() === label.toLowerCase());
  if (sameName && !(await window.LayerPitchNotify.confirm(tr('adreelNameTakenConfirm', { label: sameName.label || sameName.id }), { okLabel: tr('adreelNameTakenCreateAnyway') }))) return;
  const sourceId = document.getElementById('newAdReelSource').value;
  const source = sourceId ? adReels.find(a => a.id === sourceId) : null;
  const imp = {
    header: source && document.getElementById('importHeader').checked,
    bio: source && document.getElementById('importBio').checked,
    testimonials: source && document.getElementById('importTestimonials').checked,
    appearance: source && document.getElementById('importAppearance').checked,
    tracks: source && document.getElementById('importTracks').checked,
    extraBlocks: source && document.getElementById('importExtraBlocks').checked
  };

  // Identifiant lisible : « joris », puis « joris-2 », « joris-3 »… si déjà pris (avant : une suite de
  // lettres au hasard comme « bmw410foj4ace8 », affichée telle quelle dans la liste des AdReels).
  const baseId = slug(label);
  let id = baseId;
  for (let n = 2; adReels.some(a => a.id === id); n++) id = baseId + '-' + n;

  const profile = { title: '', subtitle: '', bio: '', contactEmail: '', contactUrl: '', logo: null, photo: null, theme: Object.assign({}, DEFAULT_THEME) };
  if (imp.header && source) {
    profile.title = source.profile.title || '';
    profile.subtitle = (source.profile.subtitle != null) ? source.profile.subtitle : (source.profile.tagline || '');
    profile.logo = source.profile.logo || null;
    profile.logoOriginalName = source.profile.logoOriginalName || null;
    profile.contactEmail = source.profile.contactEmail || '';
    profile.contactUrl = source.profile.contactUrl || '';
  }
  if (imp.bio && source) {
    profile.bio = source.profile.bio || '';
    profile.photo = source.profile.photo || null;
    profile.photoOriginalName = source.profile.photoOriginalName || null;
  }
  if (imp.appearance && source) {
    profile.theme = migrateProfileTheme(source.profile);
  }

  const blocks = buildBlocksForNewAdReel(imp.header || imp.bio || imp.testimonials || imp.tracks || imp.extraBlocks ? source : null, imp.extraBlocks && source);

  const newAdReel = {
    id, label,
    blocks,
    profile,
    lang: document.getElementById('newAdReelLang').value || 'fr',
    testimonials: (imp.testimonials && source) ? source.testimonials.map(t => ({ ...t })) : [],
    trackIds: (imp.tracks && source) ? source.trackIds.slice() : [],
    trackOverrides: (imp.tracks && source) ? JSON.parse(JSON.stringify(source.trackOverrides || {})) : {},
    // Jamais indexé à la création, même en dupliquant un AdReel indexé -- décision de Jules-Antoine
    // (27/10, chantier SEO) : seul l'AdReel principal est visible sur Google par défaut ; les autres
    // AdReels sont souvent des démos pour un prospect, au compositeur de les cocher s'il le veut.
    allowIndexing: false,
    logoPendingFile: null, photoPendingFile: null, themeBgImagePendingFile: null,
    folderId: null
  };
  adReels.push(newAdReel);
  // Repliés par défaut (15/09, retour direct de Jules-Antoine) -- même convention que le chargement
  // initial de la page (voir plus bas, tous les blocs de tous les AdReels rejoignent
  // collapsedBlockIds à chaque chargement) : sans cet ajout explicite, un AdReel créé ou dupliqué
  // SANS recharger la page restait déplié, ses ids n'ayant jamais rejoint l'ensemble.
  newAdReel.blocks.forEach(b => collapsedBlockIds.add(b.id));
  hasUnsavedEdits = true;
  trackBackstageEvent('adreel_add', { imported: !!source });
  document.getElementById('newAdReelModalOverlay').style.display = 'none';
  switchAdReel(id);
  openTab('content'); // un AdReel tout neuf, on va le remplir (06/11)
});
async function deleteAdReel(id) {
  if (id === 'main' || adReels.length <= 1) return;
  if (!(await window.LayerPitchNotify.confirm(tr('deleteAdreelConfirm', { id }), { danger: true }))) return;
  if (!adReels.some(a => a.id === id)) return; // données rechargées pendant la question
  const undoAdReel = adReels.find(a => a.id === id), undoAdReelIndex = adReels.indexOf(undoAdReel);
  const undoLinked = packs.filter(p => p.linkedAdReelId === id);
  undoRegister({ label: undoAdReel.label || id, kind: 'delete', undo() {
    if (adReels.includes(undoAdReel)) return false;
    adReels.splice(Math.min(undoAdReelIndex, adReels.length), 0, undoAdReel);
    undoLinked.forEach(p => { if (packs.includes(p) && !p.linkedAdReelId) p.linkedAdReelId = id; });
    renderAdReelSelect(); renderManageAdreels(); renderPacks();
  } });
  adReels = adReels.filter(a => a.id !== id);
  // Un pack qui renvoyait vers cet AdReel retombe sur "Aucun" plutôt que de garder une référence
  // orpheline silencieusement ignorée à la publication.
  packs.forEach(p => { if (p.linkedAdReelId === id) p.linkedAdReelId = ''; });
  hasUnsavedEdits = true;
  trackBackstageEvent('adreel_delete', {});
  if (currentAdReelId === id) switchAdReel('main');
  else renderAdReelSelect();
  renderPacks();
  renderManageAdreels();
}
document.getElementById('btnDeleteAdReel').addEventListener('click', () => deleteAdReel(currentAdReelId));

