/* ---------------- Page « Montage et versioning » encadrée (nouvelle barre, feu vert « new_nav ») ----------------
 * Même cadre que les Packs : « Projet vidéo en cours » (choix, + Nouveau, Suppr., accès à la relecture), onglets Atelier / Versioning /
 * Relecture client / Réglages, « Tous les projets » à droite ; l'atelier prend la place des deux colonnes de gauche.
 * Disposition SEULEMENT : le cadre ne fait que piloter les commandes existantes de 41-envoi-r2-et-bibliotheque-video.js (sélecteur caché,
 * + Nouveau, Suppr., setVideoView). Rien n'est déplacé, l'atelier (le cadre) n'est jamais rechargé par ce fichier.
 * « Vidéos » (Ressources) garde la colonne de la bibliothèque. Sans la nouvelle barre, ou sans projets enregistrés (palier, tutoriel) : rien ne change.
 * « var » partout : syncVideoCols() peut appeler syncMontageFrame() avant que ces lignes soient exécutées. */
var montageViewAll = false; // onglet « Tous les projets »
var montageHead = null;     // { head, tabs, all }

function montageBuild(panel) {
  if (montageHead) return montageHead;
  const el = cls => { const d = document.createElement('div'); d.className = cls; d.hidden = true; return d; };
  const head = el('nn-pack-head nn-montage-head'), tabs = el('nn-pack-tabs nn-montage-tabs'), all = el('nn-pack-all nn-montage-all');
  tabs.setAttribute('data-adv-zone', '');
  const cols = document.getElementById('videoCols');
  cols.before(head, tabs, all);
  head.addEventListener('change', e => {
    if (!e.target.matches('[data-role="montagePick"]')) return;
    montageOpen(e.target.value, false);
  });
  const onClick = e => {
    const b = e.target.closest('[data-mt]');
    if (!b) return;
    const act = b.dataset.mt;
    if (act === 'new') document.getElementById('videoProjectNewBtn').click();
    else if (act === 'delete') document.getElementById('videoProjectDeleteBtn').click();
    else if (act === 'all') { montageViewAll = true; syncVideoCols(); }
    else if (act === 'open') montageOpen(b.dataset.id, true);
    else { montageViewAll = false; setVideoView(act === 'reviewLink' ? 'review' : act); }
  };
  [head, tabs, all].forEach(d => d.addEventListener('click', onClick));
  montageHead = { head, tabs, all };
  return montageHead;
}
// Choisit un projet par le sélecteur d'origine (qui recharge l'atelier seulement si le projet change).
function montageOpen(id, leaveList) {
  if (leaveList) montageViewAll = false;
  const sel = document.getElementById('videoProjectSelect');
  if (id !== videoProjectSelectedId) { sel.value = id; sel.dispatchEvent(new Event('change')); }
  else syncVideoCols();
}

// L'atelier demande un onglet (« Publier → », « Aller à l'atelier », retour en plein écran).
window.addEventListener('message', e => {
  const frame = document.getElementById('videoAtelierFrame');
  if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow || !e.data || e.data.source !== 'lp-atelier' || e.data.type !== 'gotoView') return;
  if (!['atelier', 'publish'].includes(e.data.view)) return;
  montageViewAll = false;
  setVideoView(e.data.view);
});

function syncMontageFrame() {
  const panel = document.getElementById('panelVideoLibrary');
  if (!panel) return;
  let framed = false;
  try { framed = !!newNav; } catch (e) { framed = false; } // avant la mise en place de la barre
  const active = name => !!panel.querySelector(`.video-subpanel.active[data-video-subpanel="${name}"]`);
  const montage = framed && active('capture') && videoProjectsMode();
  const was = panel.classList.contains('nn-montage');
  panel.classList.toggle('nn-montage', montage);
  // Cadre posé ou retiré (aller-retour avec l'ancienne barre) : l'atelier est prévenu ; « Publier » n'existe que sous le cadre.
  if (was !== montage) { if (!montage && videoView === 'publish') videoView = 'atelier'; pushVideoView(); }
  panel.classList.toggle('nn-videos', framed && active('library'));
  panel.classList.toggle('nn-framed', montage);
  const cur = videoProjects.find(p => p.id === videoProjectSelectedId);
  if (!montage || !cur) montageViewAll = false;
  panel.classList.toggle('nn-montage-list', montage && montageViewAll);
  if (!montage) { if (montageHead) Object.values(montageHead).forEach(d => { d.hidden = true; }); return; }
  const ui = montageBuild(panel);
  ui.head.hidden = !videoProjectsListLoaded;
  ui.head.innerHTML = `
    <div class="nn-pack-label">${tr('montageFrameLabel')}</div>
    <div class="nn-pack-row">
      ${cur ? `<select data-role="montagePick">${videoProjects.map(p => `<option value="${escapeAttr(p.id)}"${p.id === cur.id ? ' selected' : ''}>${escapeHtml(videoProjectTitle(p))}</option>`).join('')}</select>` : ''}
      ${cur ? `<button class="btn btn-small nn-main" type="button" data-mt="reviewLink" data-adv>${tr('montageReviewLink')}</button>` : ''}
      <button class="btn btn-small nn-quiet" type="button" data-mt="new">${tr('addNew')}</button>
      ${cur ? nnMoreHtml(`<button class="btn btn-small btn-danger" type="button" data-mt="delete">${tr('deleteShort')}</button>`) : ''}
    </div>`;
  ui.tabs.hidden = !cur;
  const tabs = [['atelier', 'videoViewAtelier'], ['versioning', 'videoViewVersioning'], ['publish', 'videoViewPublish'], ['review', 'videoViewReview'], ['settings', 'videoViewSettings']];
  ui.tabs.innerHTML = tabs.map(([key, label]) => `<button type="button" class="nn-pack-tab${!montageViewAll && videoView === key ? ' active' : ''}" data-mt="${key}"${key === 'review' || key === 'settings' ? ' data-adv' : ''}>${tr(label)}</button>`).join('')
    + `<button type="button" class="nn-pack-tab nn-pack-tab-all${montageViewAll ? ' active' : ''}" data-mt="all">${tr('montageAllTab')}</button>`;
  ui.all.hidden = !montageViewAll;
  ui.all.innerHTML = !montageViewAll ? '' : videoProjects.map(p => {
    const pk = packs.find(x => x.id === p.packId);
    return `<div class="nn-pack-line">
      <button type="button" class="nn-pack-line-title" data-mt="open" data-id="${escapeAttr(p.id)}">${escapeHtml(videoProjectTitle(p))}</button>
      <span class="nn-pack-line-count">${escapeHtml(pk ? (pk.title || tr('defaultPackTitle')) : tr('videoVersioningPackMissing'))}</span>
      <button class="btn btn-small" type="button" data-mt="open" data-id="${escapeAttr(p.id)}">${tr('packRowEdit')}</button>
    </div>`;
  }).join('');
}
