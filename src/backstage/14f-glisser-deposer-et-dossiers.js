// Glisser-déposer par poignée, généralisé (18/08) à partir du mécanisme déjà en place pour les blocs de
// contenu (16/08) -- réutilisable pour n'importe quelle liste réordonnable pilotée par un vrai tableau de
// données : couches (vertical), sections (vertical-random), boucles nommées (embranchement-vertical).
// containerEl : élément parent qui reçoit les écouteurs délégués. itemClass : classe CSS des lignes
// draggables (chacune doit porter data-drag-id = un id stable de l'objet qu'elle représente).
// getArray() : renvoie le tableau réel à réordonner (jamais une copie). onDrop() : callback après un
// réordonnancement effectif (typiquement renderLibrary()).
// Piège corrigé en relecture (18/08) : cette fonction est appelée à chaque renderLibrary() (donc à
// chaque frappe dans un champ, potentiellement des centaines de fois par session) -- brancher les
// écouteurs pointerup/pointercancel de secours ICI, comme un premier jet l'avait fait, les aurait
// empilés sur `document` sans jamais les retirer (fuite). Ils sont donc posés UNE SEULE FOIS plus bas
// (releaseAllDragHandles), pas à chaque appel -- seuls les écouteurs posés sur containerEl (recréé à
// chaque rendu, donc jamais dupliqués puisque l'ancien conteneur part avec) restent ici.
// ---- Duplication par Alt + glisser (25/09, demande de Jules-Antoine) ----
// Alt (Option sur Mac) enfoncé au moment de lâcher : l'élément est COPIÉ à l'endroit visé au lieu d'être déplacé.
// Certains navigateurs ne renseignent pas altKey sur les événements de glisser : on suit aussi la touche au clavier.
let altKeyHeld = false;
document.addEventListener('keydown', e => { if (e.key === 'Alt') altKeyHeld = true; });
document.addEventListener('keyup', e => { if (e.key === 'Alt') altKeyHeld = false; });
window.addEventListener('blur', () => { altKeyHeld = false; });
// Réservé à l'admin tant que Jules-Antoine n'a pas donné son feu vert (25/09) : ailleurs, Alt + glisser déplace simplement.
function isDuplicateDrag(e) { return flagOpen('alt_drag_delete') && !!(e.altKey || altKeyHeld); }
// Copie profonde : nouveaux id partout (l'élément et tout ce qu'il contient), fichiers (File) et fichiers déjà en
// ligne (remoteFile) partagés tels quels -- rien à re-télécharger ; supprimer une copie ne peut plus effacer les
// fichiers de l'original (voir pendingOrphanR2Keys). Les références vers d'autres éléments (targetId,
// referencesSlotId, sfxIds...) sont conservées.
function deepCloneWithNewIds(v) {
  if (Array.isArray(v)) return v.map(deepCloneWithNewIds);
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const o = {};
    Object.keys(v).forEach(k => { o[k] = k === 'id' ? genId() : deepCloneWithNewIds(v[k]); });
    return o;
  }
  return v;
}
// Copie d'un MORCEAU entier (6/10) : tous les id sont renouvelés ET toute référence interne qui les cite (targetId d'un
// embranchement, referencesSlotId, triggerId des actions / relations / seuils de curseur...) est redirigée vers la copie --
// contrairement à deepCloneWithNewIds, pensé pour UN élément dont les références pointent hors de lui. Les id sont des chaînes
// aléatoires uniques : remplacer toute valeur égale à un ancien id est sans risque. Fichiers (File) partagés tels quels.
function cloneTrackWithRemap(track) {
  const idMap = new Map();
  const isPlain = v => !!v && Object.prototype.toString.call(v) === '[object Object]'; // File, Blob... restent partagés ; indifférent au « monde » de l'objet
  const collect = v => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (isPlain(v)) {
      if (typeof v.id === 'string' && v.id && !idMap.has(v.id)) { let n; do { n = genId(); } while ([...idMap.values()].includes(n)); idMap.set(v.id, n); }
      Object.keys(v).forEach(k => collect(v[k]));
    }
  };
  collect(track);
  const walk = v => {
    if (Array.isArray(v)) return v.map(walk);
    if (isPlain(v)) { const o = {}; Object.keys(v).forEach(k => { o[k] = walk(v[k]); }); return o; }
    return typeof v === 'string' && idMap.has(v) ? idMap.get(v) : v;
  };
  return walk(track);
}
// Duplique un morceau de la bibliothèque : copie indépendante (nouvel id, ses propres fichiers copiés côté serveur par l'Edge
// Function copy-track-files quand le morceau est déjà publié), insérée à `place` ({ folderId, anchorId, before }) ou juste après
// l'original. Un morceau protégé est copiable (12/11) : la copie naît publique, puis la publication la protège si le feu vert est ouvert. Renvoie la copie, ou null.
async function duplicateLibraryTrack(src, place) {
  if (!src) return null;
  if (isExample(src)) { window.LayerPitchNotify.error(tr('exampleNoCopy')); return null; } // copy-track-files copierait audio/<id>/, vide pour un exemple
  const copy = cloneTrackWithRemap(src);
  copy.protected = false;
  copy.title = src.title && String(src.title).trim() ? tr('duplicateLabel', { label: src.title }) : src.title;
  if (trackRemoteFileKeys(src).length) {
    try {
      await loadPostgresReadScripts();
      const r = await window.LayerPitchTracks.copyTrackFiles(src.id, copy.id);
      if (!r.ok) { window.LayerPitchNotify.error(tr('trackCopyError', { error: r.error })); return null; }
    } catch (e) { window.LayerPitchNotify.error(tr('trackCopyError', { error: e.message })); return null; }
  }
  if (library.indexOf(src) < 0) { window.LayerPitchNotify.error(tr('trackCopyError', { error: 'données rechargées' })); return null; }
  copy.folderId = place && place.folderId !== undefined ? (place.folderId || null) : (src.folderId || null);
  let at = library.indexOf(src) + 1;
  if (place && place.anchorId) { const a = library.findIndex(x => x.id === place.anchorId); if (a >= 0) at = place.before ? a : a + 1; }
  else if (place && place.append) at = library.length;
  library.splice(at, 0, copy);
  manageLibrarySelectedId = copy.id;
  hasUnsavedEdits = true;
  window.LayerPitchNotify.info(tr('trackCopyDone', { title: copy.title || '' }));
  renderLibrary();
  return copy;
}
function cloneWithCopyLabel(item, labelKey) {
  const c = deepCloneWithNewIds(item);
  const k = labelKey || 'label';
  if (c[k] && String(c[k]).trim()) c[k] = tr('duplicateLabel', { label: c[k] });
  return c;
}
// Saisie par le corps de l'élément (22/10, demande de Jules-Antoine : comme un fichier sur un bureau, on clique n'importe où sur le bloc
// pour le sélectionner et on le fait glisser en restant appuyé). Le glissement s'arme depuis n'importe quel endroit de l'élément, SAUF sur un
// contrôle (champ, liste, bouton, lien, étiquette, zone de dépôt de fichier) où l'on doit pouvoir cliquer et sélectionner du texte normalement.
const DRAG_BODY_EXCLUDED = 'input, select, textarea, button, a, label, summary, [contenteditable=""], [contenteditable="true"], [data-no-drag], .file-ctrl, .tour-root';
function dragBodyArms(e) { return (e.button === undefined || e.button === 0) && !!e.target.closest && !e.target.closest(DRAG_BODY_EXCLUDED); }
// Renvoie l'élément à armer pour ce pointerdown (poignée OU corps), ou null.
function dragItemToArm(e, itemClass) {
  const handle = e.target.closest('.block-drag-handle');
  if (handle) { const it = handle.closest(itemClass); return it && ownsHandle(it, handle) ? it : null; }
  if (!dragBodyArms(e)) return null;
  return e.target.closest(itemClass) || null;
}
// Une poignée n'arme que l'élément qui la porte directement, jamais un élément qui le contient (27/09 : la
// poignée d'un morceau du bloc Musique armait aussi le bloc entier, resté grisé après le dépôt).
const DRAG_ITEM_SELECTOR = '[data-drag-id], .block-editor-card';
function ownsHandle(item, handle) { return handle.closest(DRAG_ITEM_SELECTOR) === item; }
// cloneItem (optionnel) : active la duplication Alt + glisser pour cette liste. onDrop(item) reçoit l'élément
// déplacé ou la copie créée.
function wireArrayDragReorder(containerEl, itemClass, getArray, onDrop, cloneItem) {
  // idOf (29/08) : accepte aussi bien un tableau d'objets {id, ...} (usage historique, ex. track.loops)
  // qu'un tableau de simples chaînes d'identifiants (ex. selectedTrackIds d'un AdReel) -- sans dupliquer
  // ce mécanisme de glisser-déposer pour ce second cas de figure.
  const idOf = x => (typeof x === 'string' ? x : x.id);
  let draggedId = null;
  containerEl.addEventListener('pointerdown', (e) => {
    const item = dragItemToArm(e, '.' + itemClass);
    if (item && item.dataset.dragId) item.draggable = true;
  });
  containerEl.addEventListener('dragstart', (e) => {
    const item = e.target.closest('.' + itemClass);
    if (!item || e.target !== item || !item.draggable) return; // seul l'élément réellement glissé (27/09)
    draggedId = item.dataset.dragId;
    item.classList.add('dragging');
    containerEl.classList.add('is-reordering');
    e.dataTransfer.effectAllowed = cloneItem ? 'copyMove' : 'move';
    try { e.dataTransfer.setData('text/plain', draggedId); } catch (err) { /* MIME requis par certains navigateurs, jamais bloquant ici */ }
  });
  // Cible de dépôt (6/10) : ce que montre la barre est ce qui se passe au lâcher (calculée au survol, jamais au lâcher), et hors
  // d'une ligne on retient la ligne la plus proche en hauteur au lieu de refuser le dépôt.
  let dropTarget = null;
  const clearIndicators = () => containerEl.querySelectorAll('.' + itemClass).forEach(c => c.classList.remove('drag-over-top', 'drag-over-bottom'));
  function resolveTarget(e, dup) {
    let item = e.target.closest('.' + itemClass);
    if (!item || !item.dataset.dragId || (item.dataset.dragId === draggedId && !dup)) {
      item = null;
      let bestD = Infinity;
      containerEl.querySelectorAll('.' + itemClass).forEach(el => {
        if (!el.dataset.dragId || (el.dataset.dragId === draggedId && !dup)) return;
        const r = el.getBoundingClientRect();
        if (!r.height) return;
        const d = e.clientY < r.top ? r.top - e.clientY : (e.clientY > r.bottom ? e.clientY - r.bottom : 0);
        if (d < bestD) { bestD = d; item = el; }
      });
    }
    if (!item) return null;
    const rect = item.getBoundingClientRect();
    return { el: item, before: (e.clientY - rect.top) < rect.height / 2 };
  }
  containerEl.addEventListener('dragover', (e) => {
    if (!draggedId) return;
    e.preventDefault();
    const dup = !!cloneItem && isDuplicateDrag(e);
    e.dataTransfer.dropEffect = dup ? 'copy' : 'move';
    containerEl.classList.toggle('is-duplicating', dup);
    dropTarget = resolveTarget(e, dup);
    clearIndicators();
    if (dropTarget) {
      dropTarget.el.classList.toggle('drag-over-top', dropTarget.before);
      dropTarget.el.classList.toggle('drag-over-bottom', !dropTarget.before);
    }
  });
  containerEl.addEventListener('dragleave', (e) => {
    if (!containerEl.contains(e.relatedTarget)) { dropTarget = null; clearIndicators(); }
  });
  containerEl.addEventListener('drop', (e) => {
    if (!draggedId) return;
    e.preventDefault();
    const dup = !!cloneItem && isDuplicateDrag(e);
    const target = dropTarget || resolveTarget(e, dup);
    dropTarget = null;
    clearIndicators();
    containerEl.classList.remove('is-reordering', 'is-duplicating');
    const arr = getArray();
    const fromIdx = arr.findIndex(x => idOf(x) === draggedId);
    draggedId = null;
    if (fromIdx === -1 || !target) return;
    const targetId = target.el.dataset.dragId;
    const toIdx = arr.findIndex(x => idOf(x) === targetId);
    if (toIdx === -1) return;
    if (dup) {
      const copy = cloneItem(arr[fromIdx]);
      arr.splice(target.before ? toIdx : toIdx + 1, 0, copy);
      hasUnsavedEdits = true;
      onDrop(copy);
      return;
    }
    if (targetId === idOf(arr[fromIdx])) return;
    const insertAt = target.before ? toIdx : toIdx + 1;
    const [moved] = arr.splice(fromIdx, 1);
    const adjustedInsertAt = insertAt > fromIdx ? insertAt - 1 : insertAt;
    arr.splice(adjustedInsertAt, 0, moved);
    hasUnsavedEdits = true;
    onDrop(moved);
  });
  containerEl.addEventListener('dragend', (e) => {
    const item = e.target.closest('.' + itemClass);
    if (item) { item.classList.remove('dragging'); item.draggable = false; }
    containerEl.querySelectorAll('.' + itemClass).forEach(c => c.classList.remove('drag-over-top', 'drag-over-bottom'));
    containerEl.classList.remove('is-reordering', 'is-duplicating');
    draggedId = null;
    dropTarget = null;
  });
}
// Filet de sécurité global (posé une seule fois, pas à chaque appel de wireArrayDragReorder ci-dessus) :
// relâche n'importe quel élément resté armé en draggable="true" si le pointeur remonte sans qu'un vrai
// drag n'ait eu lieu (simple clic bref sur la poignée, ou relâchement hors de la liste). Balaie tout le
// document plutôt qu'un conteneur précis -- volontairement large, puisqu'un seul écouteur suffit pour
// toutes les listes maître de tous les morceaux, quel que soit leur nombre.
function releaseAllDragHandles() {
  document.querySelectorAll('[data-drag-id][draggable="true"]:not(.block-editor-card), .seq-master-item[draggable="true"], .sel-track-item[draggable="true"]').forEach(c => { c.draggable = false; });
}
document.addEventListener('pointerup', releaseAllDragHandles);
document.addEventListener('pointercancel', releaseAllDragHandles);
// Glisser-déposer à dossiers, généralisé (20/08) -- construit d'abord pour "Gérer les AdReels", factorisé
// le même jour pour être partagé avec la bibliothèque Sfx et la bibliothèque de morceaux : même besoin
// exact dans les trois cas (organiser une liste plate en dossiers, réordonnancement des éléments ET des
// dossiers eux-mêmes par glisser-déposer). Deux systèmes coexistent dans le même conteneur, distingués par
// la classe de poignée pressée (.block-drag-handle nu pour un élément, .folder-drag-handle pour un
// dossier) :
//   - Élément : déposer SUR un autre élément change à la fois son groupe (folderId, lu depuis l'élément
//     cible) et sa position (avant/après selon la moitié survolée) ; déposer sur une zone vide (dossier
//     vide ou padding sous le dernier élément) ne change que le groupe, l'élément est ajouté en dernière
//     position de son nouveau groupe.
//   - Dossier : réordonnancement classique au sein du tableau de dossiers, même logique avant/après que
//     wireArrayDragReorder, mais réécrite ici plutôt que réutilisée -- wireArrayDragReorder cible
//     spécifiquement .block-drag-handle sans distinction, ce qui armerait aussi les éléments nichés à
//     l'intérieur d'un dossier (ils remontent jusqu'à .org-folder-group via closest()).
// getItems()/getFolders() renvoient les tableaux RÉELS actifs pour ce conteneur (jamais une copie) --
// chaque élément a .id et .folderId (null = racine), chaque dossier a .id. onDrop() est appelé après toute
// modification effective (typiquement le renderX() du panneau appelant).
// Une seule paire de variables de suivi (draggedOrgItemId/draggedOrgFolderId), partagée entre tous les
// appelants : un vrai glisser-déposer HTML5 n'est jamais qu'une seule opération active à la fois dans tout
// le navigateur, donc aucun risque de collision entre les panneaux qui appellent cette fonction chacun sur
// leur propre conteneur.
let draggedOrgItemId = null;
let draggedOrgFolderId = null;
let draggedOrgGroupIds = null; // sélection multiple glissée d'un bloc (05/11), null = une seule ligne
function wireOrgDragDrop(containerEl, getItems, getFolders, onDrop, duplicateItem) {
  wireOrgMultiSelect(containerEl, getItems, getFolders, onDrop);
  containerEl.addEventListener('pointerdown', (e) => {
    const folderHandle = e.target.closest('.folder-drag-handle');
    if (folderHandle) {
      const group = folderHandle.closest('.org-folder-group');
      if (group) group.draggable = true;
      return;
    }
    // Retour bêta 11/11 : « la zone pour attraper n'est pas toujours la même (un coin, parfois le bloc) ». Une ligne se saisit par son
    // corps ; un dossier doit aussi se saisir par le corps de son en-tête (hors champ du nom et boutons), pas seulement par sa poignée.
    const folderHeader = e.target.closest('.org-folder-header');
    if (folderHeader && dragBodyArms(e)) {
      const group = folderHeader.closest('.org-folder-group');
      if (group) group.draggable = true;
      return;
    }
    const row = dragItemToArm(e, '.org-row');
    if (row) row.draggable = true;
  });
  containerEl.addEventListener('dragstart', (e) => {
    const group = e.target.closest('.org-folder-group');
    if (group && e.target === group && group.draggable) {
      draggedOrgFolderId = group.dataset.dragId;
      group.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', draggedOrgFolderId); } catch (err) { /* non bloquant */ }
      return;
    }
    const row = e.target.closest('.org-row');
    if (!row || e.target !== row || !row.draggable) return;
    draggedOrgItemId = row.dataset.dragId;
    // Ligne prise dans une sélection multiple (05/11) : toute la sélection part avec elle ; sinon la sélection est oubliée.
    const sel = orgSelState(containerEl);
    if (flagOpen('multi_select_folders') && sel.ids.has(draggedOrgItemId) && sel.ids.size > 1) {
      draggedOrgGroupIds = new Set(sel.ids);
      containerEl.querySelectorAll('.org-row.multi-selected').forEach(r => r.classList.add('dragging'));
    } else {
      draggedOrgGroupIds = null;
      if (sel.ids.size) { sel.ids.clear(); paintOrgSelection(containerEl); }
    }
    row.classList.add('dragging');
    containerEl.classList.add('is-reordering');
    // Option / Alt enfoncé = le navigateur demande une COPIE : si la prise n'autorise que « move », il refuse le dépôt (6/10).
    e.dataTransfer.effectAllowed = duplicateItem ? 'copyMove' : 'move';
    try { e.dataTransfer.setData('text/plain', draggedOrgItemId); } catch (err) { /* non bloquant */ }
  });
  // Cible de dépôt (6/10) : CE QUE MONTRE LA BARRE est ce qui se passe au lâcher. La cible est calculée pendant le survol (jamais
  // recalculée au lâcher, où la souris peut se trouver dans un interstice) et, hors d'une ligne, on retient la ligne la plus
  // proche en hauteur au lieu de refuser le dépôt. dropTarget = { kind: 'row'|'group'|'zone', el, before }.
  let dropTarget = null;
  const clearIndicators = () => containerEl.querySelectorAll('.drag-over-top, .drag-over-bottom, .org-drop-target, .org-drop-folder').forEach(el => el.classList.remove('drag-over-top', 'drag-over-bottom', 'org-drop-target', 'org-drop-folder'));
  function nearestBy(selector, y, exceptId) {
    let best = null, bestD = Infinity;
    containerEl.querySelectorAll(selector).forEach(el => {
      if (exceptId && el.dataset.dragId === exceptId) return;
      const r = el.getBoundingClientRect();
      if (!r.height) return;
      const d = y < r.top ? r.top - y : (y > r.bottom ? y - r.bottom : 0);
      if (d < bestD) { bestD = d; best = el; }
    });
    return best;
  }
  function resolveDropTarget(e) {
    if (draggedOrgFolderId) {
      const group = e.target.closest('.org-folder-group') || nearestBy('.org-folder-group', e.clientY, draggedOrgFolderId);
      if (!group || group.dataset.dragId === draggedOrgFolderId) return null;
      const rect = group.getBoundingClientRect();
      return { kind: 'group', el: group, before: (e.clientY - rect.top) < rect.height / 2 };
    }
    if (!draggedOrgItemId) return null;
    const zone = e.target.closest('.org-folder-dropzone, .org-root-dropzone');
    let row = e.target.closest('.org-row');
    // Retour bêta 11/11 : impossible de ranger un morceau dans un dossier replié, ni de le sortir d'un dossier. Déposer sur l'EN-TÊTE d'un
    // dossier (ouvert ou replié) le range dedans, en dernier ; déposer sur la zone « Hors dossier » le sort de son dossier.
    if (!row) {
      const header = e.target.closest('.org-folder-header');
      const headerGroup = header && header.closest('.org-folder-group');
      if (headerGroup) return { kind: 'folder', el: headerGroup, folderId: headerGroup.dataset.dragId };
      const rootHint = e.target.closest('.org-root-hint');
      if (rootHint) return { kind: 'zone', el: rootHint.closest('.org-root-dropzone') };
      const collapsedGroup = e.target.closest('.org-folder-group');
      if (collapsedGroup && !collapsedGroup.querySelector('.org-folder-dropzone')) return { kind: 'folder', el: collapsedGroup, folderId: collapsedGroup.dataset.dragId };
    }
    // Une zone sans aucune ligne (dossier vide) reçoit le dépôt ; sinon la ligne visée, ou à défaut la plus proche.
    if (!row && zone && !zone.querySelector('.org-row')) return { kind: 'zone', el: zone };
    if (!row || row.dataset.dragId === draggedOrgItemId) row = nearestBy('.org-row', e.clientY, draggedOrgItemId);
    if (!row) return zone ? { kind: 'zone', el: zone } : null;
    const rect = row.getBoundingClientRect();
    return { kind: 'row', el: row, before: (e.clientY - rect.top) < rect.height / 2 };
  }
  containerEl.addEventListener('dragover', (e) => {
    if (!draggedOrgFolderId && !draggedOrgItemId) return;
    const t = resolveDropTarget(e);
    if (!t) { dropTarget = null; return; }
    e.preventDefault();
    if (duplicateItem && draggedOrgItemId) { try { e.dataTransfer.dropEffect = isDuplicateDrag(e) ? 'copy' : 'move'; } catch (err) { /* non bloquant */ } }
    dropTarget = t;
    clearIndicators();
    if (t.kind === 'zone' || t.kind === 'folder') t.el.classList.add('org-drop-target');
    else {
      t.el.classList.toggle('drag-over-top', t.before); t.el.classList.toggle('drag-over-bottom', !t.before);
      // Le dossier d'arrivée est teinté : la barre seule ne disait pas dans QUEL dossier la ligne atterrit.
      if (t.kind === 'row' && draggedOrgItemId) { const z = t.el.closest('.org-folder-dropzone, .org-root-dropzone'); if (z) z.classList.add('org-drop-folder'); }
    }
  });
  containerEl.addEventListener('dragleave', (e) => {
    if (!containerEl.contains(e.relatedTarget)) { dropTarget = null; clearIndicators(); } // sorti de la liste : plus de cible
  });
  containerEl.addEventListener('drop', (e) => {
    containerEl.classList.remove('is-reordering');
    const target = dropTarget || resolveDropTarget(e); // ce que montrait la barre ; à défaut, la position du lâcher
    dropTarget = null;
    clearIndicators();
    const folders = getFolders();
    const items = getItems();
    if (draggedOrgFolderId) {
      e.preventDefault();
      const fromIdx = folders.findIndex(f => f.id === draggedOrgFolderId);
      draggedOrgFolderId = null;
      if (!target || target.kind !== 'group' || fromIdx === -1) return;
      const targetId = target.el.dataset.dragId;
      if (targetId === folders[fromIdx].id) return;
      const toIdx = folders.findIndex(f => f.id === targetId);
      if (toIdx === -1) return;
      const insertAt = target.before ? toIdx : toIdx + 1;
      const [moved] = folders.splice(fromIdx, 1);
      const adjustedInsertAt = insertAt > fromIdx ? insertAt - 1 : insertAt;
      folders.splice(adjustedInsertAt, 0, moved);
      hasUnsavedEdits = true;
      onDrop();
      return;
    }
    if (!draggedOrgItemId) return;
    e.preventDefault();
    const it = items.find(x => x.id === draggedOrgItemId);
    draggedOrgItemId = null;
    if (!it || !target) return;
    const fromIdx = items.indexOf(it);
    const targetRow = target.kind === 'row' ? target.el : null;
    // « zone » = un dossier visé sans ligne précise (zone vide, zone « Hors dossier » ou en-tête d'un dossier) : l'élément y entre en dernier.
    const zone = (target.kind === 'zone' || target.kind === 'folder')
      ? { dataset: { folderId: target.kind === 'folder' ? target.folderId : target.el.dataset.folderId } } : null;
    // Alt + glisser (6/10) : le morceau est COPIÉ à l'endroit visé au lieu d'être déplacé (liste qui le permet : duplicateItem).
    if (duplicateItem && isDuplicateDrag(e)) {
      if (targetRow) duplicateItem(it, { folderId: targetRow.dataset.folderId || null, anchorId: targetRow.dataset.dragId, before: target.before });
      else if (zone) duplicateItem(it, { folderId: zone.dataset.folderId || null, append: true });
      return;
    }
    const groupIds = draggedOrgGroupIds;
    draggedOrgGroupIds = null;
    if (groupIds) {
      // Sélection multiple (05/11) : toutes les lignes choisies, dans leur ordre actuel, vont ensemble à l'endroit visé.
      if (targetRow && groupIds.has(targetRow.dataset.dragId)) return; // lâchée sur elle-même : rien ne bouge
      const moving = items.filter(x => groupIds.has(x.id));
      const targetFolderId = targetRow ? (targetRow.dataset.folderId || null) : (zone ? (zone.dataset.folderId || null) : undefined);
      if (targetFolderId === undefined) return;
      for (let i = items.length - 1; i >= 0; i--) if (groupIds.has(items[i].id)) items.splice(i, 1);
      let insertAt = items.length;
      if (targetRow) {
        const t = items.findIndex(x => x.id === targetRow.dataset.dragId);
        if (t !== -1) insertAt = target.before ? t : t + 1;
      }
      moving.forEach(x => { x.folderId = targetFolderId; });
      items.splice(insertAt, 0, ...moving);
      hasUnsavedEdits = true;
      onDrop();
      return;
    }
    if (targetRow) {
      // Déposé sur un autre élément : change de groupe ET se positionne juste avant/après lui.
      const targetFolderId = targetRow.dataset.folderId || null;
      items.splice(fromIdx, 1);
      const targetIdxNow = items.findIndex(x => x.id === targetRow.dataset.dragId);
      if (targetIdxNow === -1) { items.splice(fromIdx, 0, it); return; }
      const insertAt = target.before ? targetIdxNow : targetIdxNow + 1;
      it.folderId = targetFolderId;
      items.splice(insertAt, 0, it);
      hasUnsavedEdits = true;
      onDrop();
    } else if (zone) {
      // Déposé sur une zone vide (dossier vide) : change de groupe seulement, ajouté en dernière position du tableau.
      const targetFolderId = zone.dataset.folderId || null;
      if (it.folderId === targetFolderId) return;
      items.splice(fromIdx, 1);
      it.folderId = targetFolderId;
      items.push(it);
      hasUnsavedEdits = true;
      onDrop();
    }
  });
  containerEl.addEventListener('dragend', (e) => {
    const group = e.target.closest('.org-folder-group');
    if (group) { group.classList.remove('dragging'); group.draggable = false; }
    const row = e.target.closest('.org-row');
    if (row) { row.classList.remove('dragging'); row.draggable = false; }
    containerEl.querySelectorAll('.org-row.dragging').forEach(r => r.classList.remove('dragging'));
    containerEl.classList.remove('is-reordering');
    containerEl.querySelectorAll('.drag-over-top, .drag-over-bottom, .org-drop-target, .org-drop-folder').forEach(el => {
      el.classList.remove('drag-over-top', 'drag-over-bottom', 'org-drop-target', 'org-drop-folder');
    });
    draggedOrgItemId = null;
    draggedOrgFolderId = null;
    draggedOrgGroupIds = null;
    dropTarget = null;
  });
}
// Pas de filet de sécurité pointerup/pointercancel dédié pour les lignes d'élément : chacune porte à la
// fois .org-row ET .seq-master-item (voir buildOrgRowEl), donc releaseAllDragHandles() ci-dessus
// (sélecteur .seq-master-item[draggable="true"]) les couvre déjà, quel que soit le panneau. Les groupes de
// dossier n'ont pas cette classe -- filet dédié pour eux, générique lui aussi.
function releaseAllOrgFolderDragHandles() {
  document.querySelectorAll('.org-folder-group[draggable="true"]').forEach(c => { c.draggable = false; });
}
document.addEventListener('pointerup', releaseAllOrgFolderDragHandles);
document.addEventListener('pointercancel', releaseAllOrgFolderDragHandles);
// Construit la colonne maître à dossiers (repliables) + zone racine pour une liste organisée en dossiers
// (20/08, généralisé) : réutilisée par "Gérer les AdReels", la bibliothèque Sfx et la bibliothèque de
// morceaux. items/folders doivent être les tableaux RÉELS (jamais une copie). opts :
//   selectedId          id actuellement affiché dans le panneau de détail
//   selectAction        nom de l'action data-action posée sur chaque ligne au clic (propre à chaque appelant)
//   toggleFolderAction  nom de l'action data-action du bouton repli/dépli de dossier
//   deleteFolderAction  nom de l'action data-action du bouton suppression de dossier
//   folderFieldAttr     nom de l'attribut data-*-folder-field posé sur le champ titre du dossier
//   folderFallbackKey   clé i18n du placeholder "dossier sans nom"
//   packFromFolderAction (facultatif) data-action du bouton « Créer un pack » de l'en-tête de dossier
//   buildRowInner(item) renvoie le HTML interne d'une ligne (après la poignée) -- laisse à l'appelant le
//                       soin d'afficher ce qui a du sens pour lui (titre + badge, titre + compteur, etc.)
function renderOrgMasterList(masterHost, items, folders, collapsedFolderIds, opts) {
  function rowEl(item) {
    const row = document.createElement('div');
    row.className = 'seq-master-item org-row' + (item.id === opts.selectedId ? ' active' : '') + (sel.ids.has(item.id) ? ' multi-selected' : '');
    row.dataset.action = opts.selectAction;
    row.dataset.dragId = item.id;
    row.dataset.folderId = item.folderId || '';
    row.innerHTML = `${dragHandleHtml()}${opts.buildRowInner(item)}`;
    return row;
  }
  const sel = orgSelState(masterHost);
  sel.ids.forEach(id => { if (!items.some(it => it.id === id)) sel.ids.delete(id); }); // élément supprimé entre-temps
  masterHost.innerHTML = '';
  folders.forEach(folder => {
    const itemsInFolder = items.filter(it => it.folderId === folder.id);
    const collapsed = collapsedFolderIds.has(folder.id);
    const group = document.createElement('div');
    group.className = 'org-folder-group';
    group.dataset.dragId = folder.id;
    group.innerHTML = `
      <div class="org-folder-header">
        ${dragHandleHtml('folder-drag-handle')}
        <button class="btn btn-icon" data-action="${opts.toggleFolderAction}" aria-label="${tr('toggleOpenTitle')}" title="${tr('toggleOpenTitle')}" data-folder-id="${folder.id}" type="button">${collapsed ? '<span class="lp-i lp-i-chevron-right" aria-hidden="true"></span>' : '<span class="lp-i lp-i-chevron-down" aria-hidden="true"></span>'}</button>
        <input type="text" class="org-folder-title" ${opts.folderFieldAttr}="label" data-folder-id="${folder.id}" value="${escapeAttr(folder.label)}" placeholder="${tr(opts.folderFallbackKey)}">
        ${isExample(folder) ? exampleBadgeHtml() : ''}
        ${opts.packFromFolderAction && !isExample(folder) ? `<button type="button" class="btn btn-small org-folder-pack-btn" data-action="${opts.packFromFolderAction}" data-folder-id="${folder.id}" ${flagOpen('pack_from_folder') ? '' : 'disabled'} title="${escapeAttr(tr(flagOpen('pack_from_folder') ? 'packFromFolderHint' : 'packFromFolderLockedHint'))}">${tr('packFromFolderBtn')}</button>` : ''}
        ${deleteIconBtnHtml(opts.deleteFolderAction, { 'folder-id': folder.id }, tr('deleteBtn'))}
      </div>
    `;
    if (!collapsed) {
      const dropzone = document.createElement('div');
      dropzone.className = 'org-folder-dropzone';
      dropzone.dataset.folderId = folder.id;
      if (itemsInFolder.length) {
        itemsInFolder.forEach(it => dropzone.appendChild(rowEl(it)));
      } else {
        dropzone.innerHTML = `<div class="hint-inline org-folder-empty-hint">${tr('orgFolderEmptyHint')}</div>`;
      }
      group.appendChild(dropzone);
    }
    masterHost.appendChild(group);
  });
  const rootZone = document.createElement('div');
  rootZone.className = 'org-root-dropzone';
  rootZone.dataset.folderId = ''; // racine, hors de tout dossier
  items.filter(it => !it.folderId).forEach(it => rootZone.appendChild(rowEl(it)));
  // Zone « Hors dossier », visible seulement pendant un glisser (10 px de haut avant : on ne pouvait pas sortir un élément d'un dossier).
  if (folders.length) rootZone.insertAdjacentHTML('beforeend', `<div class="org-root-hint">${tr('orgRootDropHint')}</div>`);
  masterHost.appendChild(rootZone);
}
// ---- Sélection multiple + « Créer un dossier avec la sélection » (05/11, demande de Jules-Antoine) ----
// Mêmes gestes que le Finder, dans les trois listes à dossiers (morceaux, Sfx, AdReels) :
//   Cmd (Ctrl sur PC) + clic  ajoute / retire une ligne de la sélection (la ligne affichée en fait partie d'office)
//   Maj + clic                sélectionne toutes les lignes visibles entre la dernière cliquée et celle-ci
//   clic simple / Échap       oublie la sélection
//   clic droit                menu « Créer un dossier avec la sélection » (sur une ligne hors sélection : elle seule)
//   glisser une ligne choisie emporte toute la sélection (voir wireOrgDragDrop)
// La sélection vit ici, par conteneur (id du DOM), pas dans les données : rien n'est enregistré.
// Admin seulement jusqu'au feu vert 'multi_select_folders' : ailleurs, les clics gardent leur effet habituel.
const orgMultiSel = new Map();
function orgSelState(host) {
  const key = host.id || 'org';
  let st = orgMultiSel.get(key);
  if (!st) { st = { ids: new Set(), anchor: null }; orgMultiSel.set(key, st); }
  return st;
}
function paintOrgSelection(host) {
  const st = orgSelState(host);
  host.querySelectorAll('.org-row').forEach(r => r.classList.toggle('multi-selected', st.ids.has(r.dataset.dragId)));
}
function wireOrgMultiSelect(containerEl, getItems, getFolders, rerender) {
  if (containerEl.dataset.multiSelWired) return; // conteneur statique : écouteurs posés une seule fois
  containerEl.dataset.multiSelWired = '1';
  const st = () => orgSelState(containerEl);
  const activeRowId = () => { const a = containerEl.querySelector('.org-row.active'); return a ? a.dataset.dragId : null; };
  // Phase de capture : Cmd/Maj + clic ne doivent PAS atteindre le gestionnaire du panneau (qui afficherait la ligne).
  containerEl.addEventListener('click', e => {
    if (!flagOpen('multi_select_folders')) return;
    const row = e.target.closest('.org-row');
    if (!row) return;
    const s = st();
    const id = row.dataset.dragId;
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault(); e.stopPropagation();
      if (!s.ids.size) { const a = activeRowId(); if (a) s.ids.add(a); }
      if (s.ids.has(id)) s.ids.delete(id); else s.ids.add(id);
      s.anchor = id;
      paintOrgSelection(containerEl);
      return;
    }
    if (e.shiftKey) {
      e.preventDefault(); e.stopPropagation();
      const order = [...containerEl.querySelectorAll('.org-row')].map(r => r.dataset.dragId); // ordre affiché (dossiers repliés exclus)
      let anchor = s.anchor && order.includes(s.anchor) ? s.anchor : activeRowId();
      if (!anchor || !order.includes(anchor)) anchor = id;
      const a = order.indexOf(anchor), b = order.indexOf(id);
      s.ids = new Set(order.slice(Math.min(a, b), Math.max(a, b) + 1));
      s.anchor = anchor; // Maj + clic suivant repart du même point, comme le Finder
      paintOrgSelection(containerEl);
      return;
    }
    s.ids.clear(); // clic simple : affichage normal (le panneau re-rend), sélection oubliée
    s.anchor = id;
  }, true);
  containerEl.addEventListener('contextmenu', e => {
    if (!flagOpen('multi_select_folders')) return;
    const row = e.target.closest('.org-row');
    if (!row) return;
    e.preventDefault();
    const s = st();
    const id = row.dataset.dragId;
    if (!s.ids.has(id)) { s.ids = new Set([id]); s.anchor = id; paintOrgSelection(containerEl); }
    const n = s.ids.size;
    openOrgContextMenu(e.clientX, e.clientY, [
      { label: tr('orgFolderFromSelection', { n }), run: () => createFolderFromOrgSelection(containerEl, getItems, getFolders, rerender) }
    ]);
  });
}
function createFolderFromOrgSelection(containerEl, getItems, getFolders, rerender) {
  const s = orgSelState(containerEl);
  const items = getItems();
  const folders = getFolders();
  const chosen = items.filter(it => s.ids.has(it.id));
  if (!chosen.length) return;
  const folder = { id: genId(), label: tr('defaultOrgFolderLabel', { n: folders.length + 1 }) };
  // Le nouveau dossier se place juste avant le dossier de la première ligne choisie (ou en dernier si elle est à la racine).
  const firstFolderIdx = folders.findIndex(f => f.id === chosen[0].folderId);
  if (firstFolderIdx === -1) folders.push(folder); else folders.splice(firstFolderIdx, 0, folder);
  chosen.forEach(it => { it.folderId = folder.id; });
  s.ids.clear();
  hasUnsavedEdits = true;
  rerender();
  // Nom du dossier prêt à être tapé, comme le Finder.
  const input = containerEl.querySelector(`.org-folder-title[data-folder-id="${folder.id}"]`);
  if (input) { input.scrollIntoView({ block: 'nearest' }); input.focus(); input.select(); }
}
// Petit menu contextuel générique : se ferme au clic ailleurs, à Échap, au défilement ou au redimensionnement.
let orgCtxMenuEl = null;
function closeOrgContextMenu() { if (orgCtxMenuEl) { orgCtxMenuEl.remove(); orgCtxMenuEl = null; } }
function openOrgContextMenu(x, y, entries) {
  closeOrgContextMenu();
  const menu = document.createElement('div');
  menu.className = 'org-ctx-menu';
  menu.setAttribute('role', 'menu');
  entries.forEach(en => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'org-ctx-item';
    b.setAttribute('role', 'menuitem');
    b.textContent = en.label;
    b.addEventListener('click', ev => { ev.stopPropagation(); closeOrgContextMenu(); en.run(); });
    menu.appendChild(b);
  });
  document.body.appendChild(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
  menu.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + 'px';
  orgCtxMenuEl = menu;
  const first = menu.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}
document.addEventListener('pointerdown', e => { if (orgCtxMenuEl && !orgCtxMenuEl.contains(e.target)) closeOrgContextMenu(); }, true);
window.addEventListener('scroll', closeOrgContextMenu, true);
window.addEventListener('resize', closeOrgContextMenu);
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (orgCtxMenuEl) { closeOrgContextMenu(); return; }
  orgMultiSel.forEach((s, key) => {
    if (!s.ids.size) return;
    s.ids.clear();
    const host = document.getElementById(key);
    if (host) paintOrgSelection(host);
  });
});
// Supprime un dossier de façon non destructrice (20/08, généralisé) : demande confirmation seulement s'il
// contient encore des éléments, et les fait remonter à la racine plutôt que de les supprimer -- un
// AdReel/Sfx/morceau contient trop de travail pour risquer une perte accidentelle sur un simple clic de
// dossier. Renvoie (promesse) true si la suppression a eu lieu (pour laisser l'appelant décider de re-rendre ou non).
async function deleteOrgFolder(folders, items, folderId) {
  const hasItems = items.some(it => it.folderId === folderId);
  if (hasItems && !(await window.LayerPitchNotify.confirm(tr('deleteOrgFolderConfirm')))) return false;
  items.forEach(it => { if (it.folderId === folderId) it.folderId = null; });
  const idx = folders.findIndex(f => f.id === folderId);
  if (idx !== -1) folders.splice(idx, 1);
  return true;
}
