/* ---------------- Page « Albums » encadrée (nouvelle barre, feu vert « new_nav ») ----------------
 * Même cadre que les Packs et les Collections : « Album en édition » (choix, nouvel album), des onglets (un par rubrique de l'éditeur
 * commun layerpitch-album-editor.js, qui sait n'en afficher qu'une à la fois via cfg.view), un seul album à la fois, et « Tous les albums »
 * (liste, « Albums obtenus », lien vers la page fan). L'éditeur reste celui de l'espace studio : rien n'y change sans cfg.view.
 * Pas de bouton « Supprimer » : un album ne se supprime pas aujourd'hui (ni dans l'éditeur, ni en base).
 * « var » partout : renderAlbums() peut être appelé avant que ces lignes soient exécutées. */
var ALBUM_LAST_KEY = 'layerpitch_last_album';
var ALBUM_TABS = [['presentation', 'sectionPresentation'], ['tracks', 'albTabTracks'], ['listen', 'albTabListen'], ['rights', 'albTabRights'], ['sell', 'albTabSell']];
var albumShownId = null;
var albumShownIndex = 0;
var albumViewAll = false;
var albumEntry = new Map();   // album -> rubrique affichée
var albumStatic = null;       // éléments de la page déplacés : { add, addMark, lib, libMark, park, moved }

function albumsFramed() { return typeof newNav !== 'undefined' && !!newNav; }

function albumRestoreStatic() {
  if (!albumStatic || !albumStatic.moved) return;
  albumStatic.moved = false;
  albumStatic.addMark.after(albumStatic.add);
  albumStatic.libMark.after(albumStatic.lib);
  albumStatic.add.dataset.i18n = 'addAlbum';
  albumStatic.add.textContent = tr('addAlbum');
}
function albumMoveStatic(addSlot, libSlot) {
  if (!albumStatic) {
    const add = document.getElementById('btnAddAlbum'), lib = document.getElementById('albumsLibraryBlock');
    const park = document.createElement('div'); // hors de la page : « Albums obtenus » reste trouvable par son id sans s'afficher
    park.hidden = true;
    document.body.appendChild(park);
    albumStatic = { add, lib, park, addMark: document.createComment('al'), libMark: document.createComment('al') };
    add.before(albumStatic.addMark);
    lib.before(albumStatic.libMark);
  }
  albumStatic.moved = true;
  addSlot.appendChild(albumStatic.add);
  albumStatic.add.dataset.i18n = 'addNew';
  albumStatic.add.textContent = tr('addNew');
  (libSlot || albumStatic.park).appendChild(albumStatic.lib); // « Albums obtenus » : seulement dans « Tous les albums »
}

function albumShow(id) {
  albumShownId = id;
  albumViewAll = false;
  try { localStorage.setItem(ALBUM_LAST_KEY, id); } catch (e) { /* stockage indisponible : le temps de la page */ }
}
function albumCurrentIndex() {
  const list = albumsState.albums;
  if (!list.length) return -1;
  if (albumShownId === null) { try { albumShownId = localStorage.getItem(ALBUM_LAST_KEY); } catch (e) { albumShownId = null; } }
  let i = list.findIndex(a => a.id === albumShownId);
  if (i < 0) { i = Math.min(albumShownIndex, list.length - 1); if (albumShownIndex === 0 && list[i].contribution) { const own = list.findIndex(a => !a.contribution); if (own >= 0) i = own; } } // par défaut : un de mes albums plutôt qu'une invitation
  albumShownIndex = i;
  albumShownId = list[i].id;
  return i;
}
// Page publique d'un album en vente (album.html, route /album/<id>) : même hôte que les liens des packs.
function albumPublicUrl(al) { return `https://beta.layerpitch.com/album/${encodeURIComponent(al.id)}`; }
function albumName(al, i) { return (al.title || tr('quickSearchUntitled')) + (al.contribution ? ' · ' + tr('albumFrameGuest') : ''); }
// Rubrique affichée : un album invité n'a qu'une seule vue (ses morceaux) ; un album pas encore enregistré s'ouvre sur la Présentation.
function albumEntryOf(al) {
  if (al.contribution) return 'tracks';
  if (!albumEntry.has(al.id)) albumEntry.set(al.id, al.saved ? 'tracks' : 'presentation');
  return albumEntry.get(al.id);
}

// Dessine le cadre, les onglets et, selon le cas, « Tous les albums » ou l'état vide. Renvoie la place de l'album à dessiner (-1 : aucun).
function albumRenderFrame(container) {
  const list = albumsState.albums, i = albumCurrentIndex(), al = i < 0 ? null : list[i];
  const badges = a => (a.contribution ? `<span class="badge">${tr('albumFrameGuest')}</span>` : !a.saved ? `<span class="badge">${tr('albumFrameUnsaved')}</span>` : a.buyable ? `<span class="badge">${tr('albumFrameOnSale')}</span>` : '');
  const linked = !!(al && !al.contribution && al.saved && al.buyable);
  const head = document.createElement('div');
  head.className = 'nn-pack-head';
  head.innerHTML = `
    <div class="nn-pack-label">${tr('albumFrameLabel')}</div>
    <div class="nn-pack-row">
      ${al ? `<select data-role="albumPick">${list.map((a, n) => `<option value="${escapeAttr(a.id)}"${n === i ? ' selected' : ''}>${escapeHtml(albumName(a, n))}</option>`).join('')}</select>` : ''}
      ${al ? badges(al) : ''}
      ${linked ? `<button class="btn btn-small nn-main" data-action="copy-album-url" type="button">${tr('copyLink')}</button>` : ''}
      <span data-slot="add"></span>
      ${linked ? `<button class="btn btn-small nn-quiet" data-action="preview-album" type="button">${tr('previewBtn')}</button>` : ''}
      ${al && !al.contribution ? nnMoreHtml((linked ? `<button class="btn btn-small" data-action="share-album-url" type="button">${tr('shareBtn')}</button>` : '')
        + `<button class="btn btn-small btn-danger" data-action="remove-album" type="button">${tr('deleteShort')}</button>`) : ''}
    </div>
    ${linked ? `<div class="nn-pack-row"><div class="nn-pack-url"><a href="${escapeAttr(albumPublicUrl(al))}" target="_blank" rel="noopener">${escapeHtml(albumPublicUrl(al))}</a></div></div>`
      : al && !al.contribution && al.saved ? `<div class="sub nn-pack-linklabel">${tr('albumLinkNeedsSale')}</div>` : ''}`;
  container.appendChild(head);
  if (al) {
    const tabs = document.createElement('div');
    tabs.className = 'nn-pack-tabs';
    const current = albumViewAll ? null : albumEntryOf(al);
    tabs.innerHTML = (al.contribution ? [] : ALBUM_TABS).map(([key, label]) => `<button type="button" class="nn-pack-tab${current === key ? ' active' : ''}" data-action="select-album-entry" data-entry="${key}">${tr(label)}</button>`).join('')
      + `<button type="button" class="nn-pack-tab nn-pack-tab-all${albumViewAll ? ' active' : ''}" data-action="album-view-all">${tr('albumAllTab')}</button>`;
    container.appendChild(tabs);
  }
  let libSlot = null;
  if (!al || albumViewAll) {
    const all = document.createElement('div');
    all.className = 'nn-pack-all';
    all.innerHTML = `<div class="sub">${tr('albumsPanelSub')}</div>`
      + (al ? list.map((a, n) => `
        <div class="nn-pack-line">
          <button type="button" class="nn-pack-line-title" data-action="edit-album" data-ai="${n}">${escapeHtml(albumName(a, n))}</button>
          ${badges(a)}
          <span class="nn-pack-line-count">${tr('albumRowCount', { n: a.trackIds.length })}</span>
          <button class="btn btn-small" type="button" data-action="edit-album" data-ai="${n}">${tr('packRowEdit')}</button>
        </div>`).join('') : `<div class="nn-pack-empty">${tr('albumsEmpty')}</div>`)
      + '<div data-slot="library"></div>';
    container.appendChild(all);
    libSlot = all.querySelector('[data-slot="library"]');
  }
  albumMoveStatic(head.querySelector('[data-slot="add"]'), libSlot);
  return al && !albumViewAll ? i : -1;
}

document.getElementById('albumsContainer').addEventListener('change', e => {
  if (!e.target.matches('[data-role="albumPick"]')) return;
  const next = albumsState.albums.find(a => a.id === e.target.value);
  if (!next) return;
  const previous = albumsState.albums.find(a => a.id === albumShownId);
  if (previous && !previous.contribution && albumEntry.has(previous.id) && !next.contribution) albumEntry.set(next.id, albumEntry.get(previous.id)); // on reste sur la même rubrique
  albumShow(next.id);
  renderAlbums();
});
document.getElementById('albumsContainer').addEventListener('click', e => {
  const entry = e.target.closest('[data-action="select-album-entry"]');
  if (entry) { const al = albumsState.albums.find(a => a.id === albumShownId); if (al) { albumEntry.set(al.id, entry.dataset.entry); albumViewAll = false; renderAlbums(); } return; }
  if (e.target.closest('[data-action="album-view-all"]')) { albumViewAll = true; renderAlbums(); return; }
  const linkBtn = e.target.closest('[data-action="preview-album"], [data-action="copy-album-url"], [data-action="share-album-url"]');
  if (linkBtn) {
    const al = albumsState.albums.find(a => a.id === albumShownId);
    if (!al) return;
    const url = albumPublicUrl(al), act = linkBtn.dataset.action;
    if (act === 'preview-album') { window.open(url, '_blank', 'noopener'); return; }
    const flash = () => { const t = linkBtn.textContent; linkBtn.textContent = tr('copiedStatus'); setTimeout(() => { linkBtn.textContent = t; }, 1500); };
    if (act === 'share-album-url') { shareViaSocialsOrFallback(url, al.title || 'LayerPitch').then(r => { if (r === 'copied') flash(); }); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(flash).catch(() => window.LayerPitchNotify.error(tr('copyFailedAlert')));
    else window.LayerPitchNotify.error(tr('copyFailedAlert'));
    return;
  }
  if (e.target.closest('[data-action="remove-album"]')) { removeShownAlbum(); return; }
  const edit = e.target.closest('[data-action="edit-album"]');
  if (edit) { albumShow(albumsState.albums[parseInt(edit.dataset.ai, 10)].id); renderAlbums(); }
});

// « Suppr. » : un album jamais enregistré part tout de suite ; sinon la base décide (supprimé s'il n'a pas d'acheteur, retiré de la vente sinon).
async function removeShownAlbum() {
  const i = albumsState.albums.findIndex(a => a.id === albumShownId);
  if (i < 0) return;
  const al = albumsState.albums[i];
  const ok = await window.LayerPitchNotify.confirm(tr(al.saved ? 'albumDeleteConfirm' : 'albumDeleteConfirmDraft', { title: albumName(al, i) }), { okLabel: tr('deleteBtn'), danger: true });
  if (!ok) return;
  let outcome = 'deleted';
  if (al.saved) {
    const res = await window.LayerPitchAlbums.deleteAlbum(al.id);
    if (!res.ok) { window.LayerPitchNotify.error(res.error); return; }
    outcome = res.result;
  }
  albumsState.albums.splice(i, 1);
  albumShownId = null;
  renderAlbums();
  if (outcome === 'archived') window.LayerPitchNotify.info(tr('albumArchivedNote'));
}
