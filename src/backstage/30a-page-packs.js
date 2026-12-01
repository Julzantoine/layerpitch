/* ---------------- Page « Packs » encadrée (02/12, nouvelle barre, feu vert « new_nav ») ----------------
 * Comme la page AdReels : un cadre « Pack en édition » (choix, nouveau, suppression, lien public) et des onglets, un seul pack à la fois,
 * « Tous les packs » pour la vue d'ensemble (avec le réglage global « Aide à l'implémentation »). Tout reste dessiné DANS
 * #packsContainer par renderPacks() : mêmes data-action, mêmes écouteurs. Sans la nouvelle barre, rien ne change.
 * « var » partout : renderPacks() peut être appelé avant que ces lignes soient exécutées. */
var PACK_LAST_KEY = 'layerpitch_last_pack';
var packShownId = null;   // pack affiché
var packShownIndex = 0;   // sa place, pour retomber sur le voisin quand on le supprime
var packViewAll = false;  // onglet « Tous les packs »
var packStatic = null;    // éléments de la page déplacés dans le cadre : { add, skills, marks, park }

function packsFramed() { return typeof newNav !== 'undefined' && !!newNav; }

// Remet « + Pack » et « Aide à l'implémentation » à leur place d'origine : à faire AVANT de vider #packsContainer.
function packRestoreStatic() {
  if (!packStatic || !packStatic.moved) return;
  packStatic.moved = false;
  packStatic.addMark.after(packStatic.add);
  packStatic.skillsMark.after(packStatic.skills);
  packStatic.add.dataset.i18n = 'addPack';
  packStatic.add.textContent = tr('addPack');
}
function packMoveStatic(addSlot, skillsSlot) {
  if (!packStatic) {
    const add = document.getElementById('btnAddPack');
    const skills = document.querySelector('.backstage-panel[data-panel="packs"] [data-help="implementationSkills"]');
    const park = document.createElement('div'); // hors de la page : ses cases restent trouvables par leur id, sans s'afficher
    park.hidden = true;
    document.body.appendChild(park);
    packStatic = { add, skills, park, addMark: document.createComment('pk'), skillsMark: document.createComment('pk') };
    add.before(packStatic.addMark);
    skills.before(packStatic.skillsMark);
  }
  packStatic.moved = true;
  addSlot.appendChild(packStatic.add);
  packStatic.add.dataset.i18n = 'addNew';
  packStatic.add.textContent = tr('addNew');
  (skillsSlot || packStatic.park).appendChild(packStatic.skills); // « Aide à l'implémentation » : seulement dans « Tous les packs »
}

// Affiche un pack donné (recherche rapide, exemple, nouveau pack) : l'onglet du moment est conservé par l'appelant.
function packShow(id) {
  packShownId = id;
  packViewAll = false;
  try { localStorage.setItem(PACK_LAST_KEY, id); } catch (e) { /* stockage indisponible : le temps de la page */ }
}
// Quel pack montrer : celui choisi, sinon le dernier édité dans ce navigateur, sinon le voisin du pack disparu.
function packCurrentIndex() {
  if (!packs.length) return -1;
  if (packShownId === null) { try { packShownId = localStorage.getItem(PACK_LAST_KEY); } catch (e) { packShownId = null; } }
  let i = packs.findIndex(p => p.id === packShownId);
  if (i < 0) i = Math.min(packShownIndex, packs.length - 1);
  packShownIndex = i;
  packShownId = packs[i].id;
  return i;
}
function packKindLabel(pack) {
  const music = (pack.trackIds || []).length > 0, sfx = (pack.sfxIds || []).length > 0;
  return music && sfx ? tr('packKindHybrid') : sfx ? tr('packKindSfx') : music ? tr('packKindMusic') : '';
}
function packBadgesHtml(pack) {
  const kind = packKindLabel(pack);
  return (kind ? `<span class="badge">${kind}</span>` : '') + (isExample(pack) ? exampleBadgeHtml() : '');
}
function packName(pack, i) { return pack.title || tr('packFallback', { n: i + 1 }); }

// Dessine le cadre, les onglets et, selon le cas, la liste « Tous les packs » ou l'état vide.
// Renvoie la place du pack dont renderPacks() doit dessiner l'onglet (-1 : aucun).
function packRenderFrame(container, entrySelected) {
  const i = packCurrentIndex();
  const pack = i < 0 ? null : packs[i];
  const head = document.createElement('div');
  head.className = 'nn-pack-head';
  head.innerHTML = `
    <div class="nn-pack-label">${tr('packFrameLabel')}</div>
    <div class="nn-pack-row">
      ${pack ? `<select data-role="packPick">${packs.map((p, n) => `<option value="${escapeAttr(p.id)}"${n === i ? ' selected' : ''}>${escapeHtml(packName(p, n))}</option>`).join('')}</select>` : ''}
      <span data-slot="add"></span>
      ${pack ? `<button class="btn btn-small btn-danger" data-action="remove-pack" data-pi="${i}" type="button">${tr('deleteShort')}</button>${packBadgesHtml(pack)}` : ''}
    </div>
    ${pack ? `
      <div class="nn-pack-linklabel">${tr('packDirectLinkLabel')}</div>
      <div class="nn-pack-row">
        <div id="packUrlBox_${pack.id}" class="nn-pack-url"></div>
        <button class="btn btn-small" data-action="preview-pack" data-pi="${i}" type="button" title="${escapeAttr(tr('previewHint'))}">${tr('previewBtn')}</button>
        <button class="btn btn-small" data-action="copy-pack-url" data-pi="${i}" type="button">${tr('copyLink')}</button>
        <button class="btn btn-small" data-action="share-pack-url" data-pi="${i}" type="button">${tr('shareBtn')}</button>
        <button class="btn btn-small" data-action="embed-pack" data-pi="${i}" type="button">${tr('embedBtn')}</button>
      </div>` : ''}`;
  container.appendChild(head);
  let skillsSlot = null;
  if (pack) {
    const tabs = document.createElement('div');
    tabs.className = 'nn-pack-tabs';
    tabs.setAttribute('data-adv-zone', '');
    const current = packViewAll ? null : entrySelected(pack);
    tabs.innerHTML = [['presentation', 'sectionPresentation'], ['content', 'packTabTracks'], ['appearance', 'sectionAppearance'], ['distribution', 'sectionDistribution']]
      .map(([key, label]) => `<button type="button" class="nn-pack-tab${current === key ? ' active' : ''}" data-action="select-pack-entry" data-entry="${key}" data-pi="${i}"${key === 'appearance' ? ' data-adv' : ''}>${tr(label)}</button>`).join('')
      + `<button type="button" class="nn-pack-tab nn-pack-tab-all${packViewAll ? ' active' : ''}" data-action="pack-view-all">${tr('packAllTab')}</button>`;
    container.appendChild(tabs);
  }
  if (!pack || packViewAll) {
    const all = document.createElement('div');
    all.className = 'nn-pack-all';
    all.innerHTML = `<div class="sub">${tr('packsPanelSub')}</div>`
      + (pack ? packs.map((p, n) => `
        <div class="nn-pack-line">
          <button type="button" class="nn-pack-line-title" data-action="edit-pack" data-pi="${n}">${escapeHtml(packName(p, n))}</button>
          ${packBadgesHtml(p)}
          <span class="nn-pack-line-count">${tr('packRowCount', { tracks: (p.trackIds || []).length, sfx: (p.sfxIds || []).length })}</span>
          <button class="btn btn-small" type="button" data-action="edit-pack" data-pi="${n}">${tr('packRowEdit')}</button>
          <button class="btn btn-small btn-danger" type="button" data-action="remove-pack" data-pi="${n}">${tr('deleteBtn')}</button>
        </div>`).join('') : `<div class="nn-pack-empty">${tr('packEmpty')}</div>`)
      + '<div data-slot="skills"></div>';
    container.appendChild(all);
    skillsSlot = all.querySelector('[data-slot="skills"]');
  }
  packMoveStatic(head.querySelector('[data-slot="add"]'), skillsSlot);
  if (pack) {
    if (isExample(pack)) head.querySelectorAll('[data-action="copy-pack-url"], [data-action="share-pack-url"], [data-action="embed-pack"]').forEach(c => { c.disabled = true; c.title = tr('examplePackNoPage'); });
    const url = computePackUrl(pack.id);
    head.querySelector('.nn-pack-url').innerHTML = url ? `<a href="${escapeAttr(url)}" target="_blank" rel="noopener">${escapeHtml(url)}</a>` : escapeHtml(adReelUrlMissingText(pack));
  }
  return pack && !packViewAll ? i : -1;
}

document.getElementById('packsContainer').addEventListener('change', e => {
  if (!e.target.matches('[data-role="packPick"]')) return;
  const next = packs.find(p => p.id === e.target.value);
  if (!next) return;
  const previous = packs.find(p => p.id === packShownId);
  if (previous && packSelectedEntry.has(previous.id)) packSelectedEntry.set(next.id, packSelectedEntry.get(previous.id)); // on reste sur le même onglet
  packShow(next.id);
  renderPacks();
});
document.getElementById('packsContainer').addEventListener('click', e => {
  if (e.target.closest('[data-action="pack-view-all"]')) { packViewAll = true; renderPacks(); return; }
  const edit = e.target.closest('[data-action="edit-pack"]');
  if (edit) { packShow(packs[parseInt(edit.dataset.pi, 10)].id); renderPacks(); }
});
