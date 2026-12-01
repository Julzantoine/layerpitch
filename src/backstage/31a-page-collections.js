/* ---------------- Page « Collections » encadrée (nouvelle barre, feu vert « new_nav ») ----------------
 * Même principe que la page Packs (30a-page-packs.js) : un cadre « Collection en édition » (choix, nouvelle, suppression, lien public,
 * Aperçu / Copier / Partager / Code d'intégration) et des onglets, une seule collection à la fois, « Toutes les collections » pour la vue
 * d'ensemble. Tout reste dessiné DANS #collectionsContainer par renderCollections() : mêmes data-action, mêmes écouteurs. Les styles du cadre
 * (nn-pack-*) sont ceux des Packs. Sans la nouvelle barre, rien ne change.
 * « var » partout : renderCollections() peut être appelé avant que ces lignes soient exécutées. */
var COLL_LAST_KEY = 'layerpitch_last_collection';
var collShownId = null;    // collection affichée
var collShownIndex = 0;    // sa place, pour retomber sur la voisine quand on la supprime
var collViewAll = false;   // onglet « Toutes les collections »
var collStatic = null;     // « + Collection » déplacé dans le cadre : { add, addMark, moved }

function collectionsFramed() { return typeof newNav !== 'undefined' && !!newNav; }

// Remet « + Collection » à sa place d'origine : à faire AVANT de vider #collectionsContainer.
function collRestoreStatic() {
  if (!collStatic || !collStatic.moved) return;
  collStatic.moved = false;
  collStatic.addMark.after(collStatic.add);
  collStatic.add.dataset.i18n = 'addCollection';
  collStatic.add.textContent = tr('addCollection');
}
function collMoveStatic(addSlot) {
  if (!collStatic) {
    const add = document.getElementById('btnAddCollection');
    collStatic = { add, addMark: document.createComment('cl') };
    add.before(collStatic.addMark);
  }
  collStatic.moved = true;
  addSlot.appendChild(collStatic.add);
  collStatic.add.dataset.i18n = 'addNew';
  collStatic.add.textContent = tr('addNew');
}

// Affiche une collection donnée (recherche rapide, nouvelle collection) : l'onglet du moment est conservé par l'appelant.
function collShow(id) {
  collShownId = id;
  collViewAll = false;
  try { localStorage.setItem(COLL_LAST_KEY, id); } catch (e) { /* stockage indisponible : le temps de la page */ }
}
// Quelle collection montrer : celle choisie, sinon la dernière éditée dans ce navigateur, sinon la voisine de celle qui a disparu.
function collCurrentIndex() {
  if (!collections.length) return -1;
  if (collShownId === null) { try { collShownId = localStorage.getItem(COLL_LAST_KEY); } catch (e) { collShownId = null; } }
  let i = collections.findIndex(c => c.id === collShownId);
  if (i < 0) i = Math.min(collShownIndex, collections.length - 1);
  collShownIndex = i;
  collShownId = collections[i].id;
  return i;
}
function collName(coll, i) { return coll.title || tr('collectionFallback', { n: i + 1 }); }

// Dessine le cadre, les onglets et, selon le cas, la liste « Toutes les collections » ou l'état vide.
// Renvoie la place de la collection dont renderCollections() doit dessiner l'onglet (-1 : aucune).
function collRenderFrame(container, entryOf) {
  const i = collCurrentIndex();
  const coll = i < 0 ? null : collections[i];
  const head = document.createElement('div');
  head.className = 'nn-pack-head';
  head.innerHTML = `
    <div class="nn-pack-label">${tr('collFrameLabel')}</div>
    <div class="nn-pack-row">
      ${coll ? `<select data-role="collPick">${collections.map((c, n) => `<option value="${escapeAttr(c.id)}"${n === i ? ' selected' : ''}>${escapeHtml(collName(c, n))}</option>`).join('')}</select>` : ''}
      <span data-slot="add"></span>
      ${coll ? `<button class="btn btn-small btn-danger" data-action="remove-collection" data-ci="${i}" type="button">${tr('deleteShort')}</button>` : ''}
    </div>
    ${coll ? `
      <div class="nn-pack-linklabel">${tr('packDirectLinkLabel')}</div>
      <div class="nn-pack-row">
        <div id="collectionUrlBox_${coll.id}" class="nn-pack-url"></div>
        <button class="btn btn-small" data-action="preview-collection" data-ci="${i}" type="button" title="${escapeAttr(tr('previewHint'))}">${tr('previewBtn')}</button>
        <button class="btn btn-small" data-action="copy-collection-url" data-ci="${i}" type="button">${tr('copyLink')}</button>
        <button class="btn btn-small" data-action="share-collection-url" data-ci="${i}" type="button">${tr('shareBtn')}</button>
        <button class="btn btn-small" data-action="embed-collection" data-ci="${i}" type="button">${tr('embedBtn')}</button>
      </div>` : ''}`;
  container.appendChild(head);
  if (coll) {
    const tabs = document.createElement('div');
    tabs.className = 'nn-pack-tabs';
    tabs.setAttribute('data-adv-zone', '');
    const current = collViewAll ? null : entryOf(coll);
    tabs.innerHTML = [['presentation', 'sectionPresentation'], ['content', 'collTabPacks'], ['appearance', 'sectionAppearance'], ['distribution', 'sectionDistribution']]
      .map(([key, label]) => `<button type="button" class="nn-pack-tab${current === key ? ' active' : ''}" data-action="select-collection-entry" data-entry="${key}" data-ci="${i}"${key === 'appearance' ? ' data-adv' : ''}>${tr(label)}</button>`).join('')
      + `<button type="button" class="nn-pack-tab nn-pack-tab-all${collViewAll ? ' active' : ''}" data-action="coll-view-all">${tr('collAllTab')}</button>`;
    container.appendChild(tabs);
  }
  if (!coll || collViewAll) {
    const all = document.createElement('div');
    all.className = 'nn-pack-all';
    all.innerHTML = `<div class="sub">${tr('collectionsPanelSub')}</div>`
      + (coll ? collections.map((c, n) => `
        <div class="nn-pack-line">
          <button type="button" class="nn-pack-line-title" data-action="edit-collection" data-ci="${n}">${escapeHtml(collName(c, n))}</button>
          <span class="nn-pack-line-count">${tr('collRowCount', { n: (c.packIds || []).length })}</span>
          <button class="btn btn-small" type="button" data-action="edit-collection" data-ci="${n}">${tr('packRowEdit')}</button>
          <button class="btn btn-small btn-danger" type="button" data-action="remove-collection" data-ci="${n}">${tr('deleteBtn')}</button>
        </div>`).join('') : `<div class="nn-pack-empty">${tr('collEmpty')}</div>`);
    container.appendChild(all);
  }
  collMoveStatic(head.querySelector('[data-slot="add"]'));
  if (coll) {
    const url = computeCollectionUrl(coll.id);
    head.querySelector('.nn-pack-url').innerHTML = url ? `<a href="${escapeAttr(url)}" target="_blank" rel="noopener">${escapeHtml(url)}</a>` : escapeHtml(adReelUrlMissingText());
  }
  return coll && !collViewAll ? i : -1;
}

document.getElementById('collectionsContainer').addEventListener('change', e => {
  if (!e.target.matches('[data-role="collPick"]')) return;
  const next = collections.find(c => c.id === e.target.value);
  if (!next) return;
  const previous = collections.find(c => c.id === collShownId);
  if (previous && collectionSelectedEntry.has(previous.id)) collectionSelectedEntry.set(next.id, collectionSelectedEntry.get(previous.id)); // on reste sur le même onglet
  collShow(next.id);
  renderCollections();
});
document.getElementById('collectionsContainer').addEventListener('click', e => {
  if (e.target.closest('[data-action="coll-view-all"]')) { collViewAll = true; renderCollections(); return; }
  const edit = e.target.closest('[data-action="edit-collection"]');
  if (edit) { collShow(collections[parseInt(edit.dataset.ci, 10)].id); renderCollections(); }
});
