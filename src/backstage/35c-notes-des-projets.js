// ---- Notes des Projets sur mes morceaux (11/12, migration 20261211070000, feu vert project_track_notes) ----
// Sur la fiche d'un morceau : « Notes des Projets » apparaît quand des membres d'un Projet (dont je suis encore membre) ont
// annoté ce morceau. Le panneau les range par Projet : instant + état du lecteur, « Écouter dans cet état » (même remise en
// place que la relecture client : trackReviewListen), « Réglée / À régler », lien vers le Projet. Les notes privées des autres
// n'y sont jamais. La fonction suit le feu vert dans le Projet (ouvert pour moi OU pour le créateur du Projet), vérifié en base :
// le bouton n'apparaît que si la base renvoie des notes.
const projectNotesOpen = new Set();    // morceaux dont le panneau est ouvert
const projectNotesData = {};           // id du morceau -> { notes, error }
let projectNotesSummary = null;        // { idDuMorceau: { total, open } }, null tant que pas chargé
function projectNotesAdminOnly() { return typeof myFlagsReleased !== 'undefined' && myFlagsReleased.project_track_notes === false; }
async function projectNotesLoadSummary() {
  try { projectNotesSummary = (await trackReviewRpc('list_my_track_project_notes', { p_track_id: null })) || {}; }
  catch (e) { projectNotesSummary = {}; } // base sans la migration : pas de bouton
}
function projectNotesButtonHtml(track, ti) {
  const s = projectNotesSummary && projectNotesSummary[track.id];
  if (!s || !s.total || isExample(track)) return '';
  return `<button class="btn btn-small${projectNotesAdminOnly() ? ' lp-admin-only' : ''}" data-action="project-notes" data-ti="${ti}" type="button" title="${escapeAttr(tr('pnBtnTitle'))}"${projectNotesAdminOnly() ? ' data-admin-only-flag="project_track_notes"' : ''}>${tr('pnBtn')}${s.open ? ` <span class="badge">${s.open}</span>` : ''}</button>`;
}
async function projectNotesLoad(trackId) {
  try { projectNotesData[trackId] = { notes: (await trackReviewRpc('list_my_track_project_notes', { p_track_id: trackId })) || [], error: null }; }
  catch (e) { projectNotesData[trackId] = { notes: (projectNotesData[trackId] || {}).notes || [], error: e.message }; }
  const notes = projectNotesData[trackId].notes;
  if (projectNotesSummary) projectNotesSummary[trackId] = { total: notes.length, open: notes.filter(n => !n.resolved).length };
}
function projectNotesToggle(ti, cardEl) {
  const track = library[ti];
  if (!track) return;
  if (projectNotesOpen.has(track.id)) projectNotesOpen.delete(track.id); else projectNotesOpen.add(track.id);
  projectNotesRender(track, ti, cardEl);
  if (projectNotesOpen.has(track.id)) projectNotesLoad(track.id).then(() => projectNotesRender(track, ti, cardEl));
}
function projectNotesRender(track, ti, cardEl) {
  const host = cardEl && cardEl.querySelector('[data-role="projectNotesHost"]');
  if (!host) return;
  if (!projectNotesOpen.has(track.id)) { host.innerHTML = ''; return; }
  const d = projectNotesData[track.id];
  if (!d) { host.innerHTML = `<div class="tr-panel"><div class="hint-inline">…</div></div>`; return; }
  const lang = currentLang();
  const groups = [];
  d.notes.forEach(n => { let g = groups.find(x => x.id === n.projectId); if (!g) groups.push(g = { id: n.projectId, title: n.projectTitle, notes: [] }); g.notes.push(n); });
  const noteHtml = n => {
    const desc = n.state ? window.LayerPitchReviewState.describe(n.state, lang) : { at: n.atSeconds != null ? window.LayerPitchReviewState.clock(n.atSeconds) : '', where: n.atPart || '', chips: [] };
    const at = [desc.at, desc.where].filter(Boolean).join(' · ');
    return `<div class="tr-comment${n.resolved ? ' tr-resolved' : ''}">
      <div class="tr-comment-meta">${at ? `<strong>${escapeHtml(at)}</strong> · ` : ''}${escapeHtml(n.authorName || (window.LayerPitchPeople ? window.LayerPitchPeople.label('') : ''))}${n.addresseeName ? ' → ' + escapeHtml(n.addresseeName) : ''}${n.private ? ' · 🔒' : ''}${n.resolved ? ' · ✓ ' + escapeHtml(tr('trResolved')) : ''}</div>
      ${desc.chips.length ? `<div class="tr-chips">${desc.chips.map(x => `<span class="tr-chip">${escapeHtml(x)}</span>`).join('')}</div>` : ''}
      <div class="tr-body">${escapeHtml(n.body)}</div>
      <div class="tr-actions">
        ${n.state ? `<button class="btn btn-small" type="button" data-pn-listen="${escapeAttr(n.id)}">▶ ${escapeHtml(tr('trListen'))}</button>` : ''}
        <button class="btn btn-small" type="button" data-pn-resolve="${escapeAttr(n.id)}">${escapeHtml(tr(n.resolved ? 'trUnresolve' : 'trResolve'))}</button>
      </div>
    </div>`;
  };
  host.innerHTML = `<div class="tr-panel">
    <div class="tr-title">${escapeHtml(tr('pnTitle'))}</div>
    <div class="hint-inline">${escapeHtml(tr('pnIntro'))}</div>
    ${d.error ? `<div class="hint-inline" style="color:#b45309">${escapeHtml(d.error)}</div>` : ''}
    ${groups.map(g => `<div class="tr-group"><div class="tr-group-title">${escapeHtml(g.title || '')}
        <a class="btn btn-small" href="projet.html?id=${encodeURIComponent(g.id)}" target="_blank" rel="noopener">${escapeHtml(tr('pnOpenProject'))}</a></div>
      ${g.notes.map(noteHtml).join('')}</div>`).join('') || `<div class="hint-inline">${escapeHtml(tr('pnNone'))}</div>`}
  </div>`;
  const fail = e => window.LayerPitchNotify.error(tr('trError', { error: e.message || e }));
  const reload = async () => { await projectNotesLoad(track.id); renderLibrary(); };
  host.querySelectorAll('[data-pn-listen]').forEach(b => b.addEventListener('click', () => trackReviewListen(ti, cardEl, d.notes.find(x => x.id === b.dataset.pnListen))));
  host.querySelectorAll('[data-pn-resolve]').forEach(b => b.addEventListener('click', async () => {
    const n = d.notes.find(x => x.id === b.dataset.pnResolve); if (!n) return;
    try { await trackReviewRpc('resolve_project_annotation', { p_annotation_id: n.id, p_resolved: !n.resolved }); await reload(); } catch (e) { fail(e); }
  }));
}
// Résumé chargé une fois les données du Backstage prêtes ; s'il y a des notes, la bibliothèque est redessinée avec les boutons.
(function loadProjectNotesSummaryWhenReady() {
  let waited = 0;
  const timer = setInterval(async () => {
    waited += 300;
    if (waited > 60000) { clearInterval(timer); return; }
    if (!dataLoadOk || !Array.isArray(library)) return;
    clearInterval(timer);
    await projectNotesLoadSummary();
    if (Object.keys(projectNotesSummary).length && typeof renderLibrary === 'function') renderLibrary();
  }, 300);
})();
