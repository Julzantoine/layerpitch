/* ---------------- Historique des versions audio (04/12, premier lot : le compositeur seul) ----------------
 * Cadrage : layerpitch-docs/2026-12-01-historique-versions-audio-cadrage.md. Base : migration 20261205010000.
 * À la publication, chaque fichier remplacé est noté (record_audio_version) AVANT l'écriture du morceau ; sous chaque fichier publié,
 * un bouton « Versions » liste les anciennes (écoute, note, rétablir). Rétablir change l'emplacement dans la page : il faut enregistrer.
 * Admin seulement jusqu'au feu vert 'audio_history'. Une panne de l'historique ne bloque jamais une publication.
 */
const AUDIO_HISTORY_SETTINGS = ['duration', 'bars', 'bpm', 'beatsPerBar', 'gain', 'durationUnit', 'durationSeconds', 'durationBeats', 'fadeOutBeat', 'nextInBeat'];
function audioHistoryRpc(name, args) { return window.LayerPitchSupabaseClient.getClient().rpc(name, args); }
// Un morceau ou Sfx jamais enregistré en base, ou un exemple préchargé, n'a pas d'historique.
function audioHistoryApplies(kind, item) {
  if (!flagOpen('audio_history') || !item || !item.id || isExample(item) || !publishedCatalog) return false;
  return publishedCatalog[kind === 'sfx' ? 'sfx' : 'tracks'].has(item.id);
}
const audioFolder = (kind, id) => `audio/${kind === 'sfx' ? 'sfx-' : ''}${id}/`;
// Le fichier que la base porte encore pour cet emplacement : avant un retour en arrière ou un retrait non enregistrés (_restoredFrom,
// _replaced), sinon le fichier en place.
const publishedAudioFile = obj => obj._restoredFrom || obj.remoteFile || obj._replaced || null;
async function noteAudioVersion(kind, item, obj, newFile, newName, newSize) {
  const oldFile = publishedAudioFile(obj);
  if (!oldFile || oldFile === newFile || !audioHistoryApplies(kind, item)) { delete obj._restoredFrom; delete obj._replaced; return; }
  try {
    let oldSize = null;
    if (!item.protected) {
      try {
        const head = await fetch(MEDIA_BASE + audioFolder(kind, item.id) + encodeURIComponent(oldFile), { method: 'HEAD' });
        if (head.ok) oldSize = Number(head.headers.get('content-length')) || null;
      } catch (e) { /* taille inconnue : la version est notée quand même */ }
    }
    const { data, error } = await audioHistoryRpc('record_audio_version', { p_kind: kind, p_item_id: item.id, p_old_file: oldFile, p_new_file: newFile, p_new_name: newName || null, p_new_size: newSize || null, p_old_size: oldSize });
    if (error) throw new Error(error.message || String(error));
    // Versions sorties de l'historique (plus de 10) : effacées en fin de publication ; le serveur garde celles d'un fan.
    ((data && data.removed) || []).forEach(f => queueR2Delete(audioFolder(kind, item.id) + f));
    delete obj._restoredFrom; delete obj._replaced;
  } catch (e) {
    log(tr('audioHistoryRecordFailed', { title: item.title || item.id, error: e.message }), 'warn');
  }
}
// Retours en arrière en attente (aucun fichier à envoyer) : notés juste avant l'écriture en base.
async function noteRestoredAudioVersions() {
  for (const [kind, items, objectsOf] of [['track', library, trackAudioItems], ['sfx', sfxLibrary, s => s.alternatives || []]]) {
    for (const item of items) {
      for (const obj of objectsOf(item)) {
        if (obj._restoredFrom && obj.remoteFile && !obj.pendingFile) await noteAudioVersion(kind, item, obj, obj.remoteFile, obj.originalFileName, null);
      }
    }
  }
}
// Fichiers des anciennes versions d'un morceau ou Sfx qu'on va supprimer (ses lignes d'historique partent avec lui).
async function audioHistoryKeys(kind, id) {
  if (!flagOpen('audio_history')) return [];
  try {
    const { data } = await audioHistoryRpc('list_audio_versions', { p_kind: kind, p_item_id: id });
    return (data || []).map(v => audioFolder(kind, id) + v.file);
  } catch (e) { return []; }
}

/* ---- Fenêtre des versions d'un emplacement ---- */
// Le morceau ou Sfx affiché autour du bouton, et l'emplacement qui porte ce fichier.
function audioHistoryContext(el, file) {
  const isSfx = !!el.closest('#sfxLibraryDetail');
  const item = isSfx ? sfxLibrary.find(s => s.id === manageSfxSelectedId) : library.find(t => t.id === manageLibrarySelectedId);
  if (!item) return null;
  const obj = (isSfx ? item.alternatives || [] : trackAudioItems(item)).find(o => o.remoteFile === file);
  return obj ? { kind: isSfx ? 'sfx' : 'track', item, obj } : null;
}
// Bouton sous un sélecteur de fichier audio publié (appelé par wireFileControl).
function addAudioHistoryButton(root, getRemote) {
  const file = getRemote();
  if (!flagOpen('audio_history') || !file || !/\.ogg$/i.test(file)) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-small lp-audio-history-btn';
  btn.textContent = tr('audioHistoryBtn');
  btn.addEventListener('click', () => {
    const ctx = audioHistoryContext(btn, getRemote());
    if (ctx) openAudioHistory(ctx).catch(e => window.LayerPitchNotify.error(tr('audioHistoryError', { error: e.message })));
  });
  (root.querySelector('.file-ctrl') || root).appendChild(btn);
}
async function audioHistoryCall(name, args) {
  const { data, error } = await audioHistoryRpc(name, args);
  if (error) throw new Error(error.message || String(error));
  return data;
}
// Liens d'écoute : adresse publique, ou liens signés pour un morceau protégé.
async function audioHistoryUrls(ctx) {
  if (!ctx.item.protected) return file => MEDIA_BASE + audioFolder(ctx.kind, ctx.item.id) + encodeURIComponent(file);
  const { data, error } = await window.LayerPitchSupabaseClient.getClient()
    .functions.invoke('track-audio-url', { body: ctx.kind === 'sfx' ? { sfxId: ctx.item.id } : { trackId: ctx.item.id } });
  if (error) throw new Error(await window.LayerPitchAuth.describeFunctionError(error));
  return file => (data && data.files && data.files[file]) || '';
}
const audioHistorySize = bytes => bytes ? `${(bytes / 1048576).toFixed(1)} Mo` : '';
const audioHistoryDate = iso => iso ? new Date(iso).toLocaleString(currentLang(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
function restoreAudioVersion(ctx, version) {
  const { obj, item } = ctx;
  if (!obj._restoredFrom && !obj.pendingFile) obj._restoredFrom = obj.remoteFile;
  obj.remoteFile = version.file;
  obj.pendingFile = null;
  obj.originalFileName = version.originalName || null;
  AUDIO_HISTORY_SETTINGS.forEach(k => { if (version.settings && version.settings[k] != null) obj[k] = version.settings[k]; });
  if (obj._restoredFrom === obj.remoteFile) delete obj._restoredFrom; // revenu au fichier en ligne : rien à noter
  delete obj._measure;
  if (ctx.kind === 'track') {
    item._normDirty = true; // niveau commun du morceau : à recalculer avec ce fichier
    if (item.mode === 'static' || item.mode === 'vertical') recomputeTrackDuration(item);
  }
  hasUnsavedEdits = true;
  if (ctx.kind === 'sfx') renderSfxLibrary(); else renderLibrary();
}
async function openAudioHistory(ctx) {
  const all = await audioHistoryCall('list_audio_versions', { p_kind: ctx.kind, p_item_id: ctx.item.id });
  const usage = await audioHistoryCall('my_audio_history_usage', {});
  const current = publishedAudioFile(ctx.obj);
  const lineage = (all.find(v => v.file === current) || {}).lineage;
  // La version affichée dans l'emplacement n'est pas proposée au retour ; les autres de la même lignée, si.
  const versions = lineage ? all.filter(v => v.lineage === lineage && v.file !== ctx.obj.remoteFile) : [];
  const urlOf = versions.length ? await audioHistoryUrls(ctx) : null;

  const overlay = document.createElement('div');
  overlay.className = 'lp-audio-history';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px';
  overlay.innerHTML = `
    <div role="dialog" aria-modal="true" style="background:var(--surface,#fff);color:inherit;border-radius:8px;max-width:560px;width:100%;max-height:85vh;overflow:auto;padding:18px">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center">
        <strong>${escapeHtml(tr('audioHistoryTitle'))}</strong>
        <button type="button" class="btn btn-small" data-ah="close">${escapeHtml(tr('audioHistoryClose'))}</button>
      </div>
      <div class="hint-inline">${escapeHtml(ctx.obj.originalFileName || ctx.obj.label || '')}</div>
      <div data-ah="list">${versions.length ? '' : `<p class="hint-inline">${escapeHtml(tr('audioHistoryEmpty'))}</p>`}</div>
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-top:14px">
        <span class="hint-inline">${escapeHtml(tr('audioHistoryUsage', { n: usage.count, size: audioHistorySize(Number(usage.bytes)) || '0 Mo' }))}</span>
        <button type="button" class="btn btn-small btn-danger" data-ah="clear" ${usage.count ? '' : 'disabled'}>${escapeHtml(tr('audioHistoryClear'))}</button>
      </div>
    </div>`;
  const stopAll = () => overlay.querySelectorAll('audio').forEach(a => a.pause());
  const close = () => { stopAll(); overlay.remove(); };
  const list = overlay.querySelector('[data-ah="list"]');
  versions.forEach(v => {
    const row = document.createElement('div');
    row.className = 'list-block';
    row.style.marginTop = '10px';
    const when = v.replacedAt ? tr('audioHistoryReplacedOn', { date: audioHistoryDate(v.replacedAt) }) : tr('audioHistoryOnlineNow');
    row.innerHTML = `
      <div><strong>${escapeHtml(v.originalName || v.file.replace(/_[0-9a-z]{8,}\.ogg$/, '.ogg'))}</strong></div>
      <div class="hint-inline">${escapeHtml([when, audioHistorySize(Number(v.sizeBytes))].filter(Boolean).join(' · '))}</div>
      <audio controls preload="none" src="${escapeAttr(urlOf(v.file))}" style="width:100%;margin:6px 0"></audio>
      <input type="text" maxlength="200" data-ah="note" value="${escapeAttr(v.note || '')}" placeholder="${escapeAttr(tr('audioHistoryNotePlaceholder'))}">
      <button type="button" class="btn btn-small" data-ah="restore" style="margin-top:6px">${escapeHtml(tr('audioHistoryRestore'))}</button>`;
    row.querySelector('audio').addEventListener('play', e => overlay.querySelectorAll('audio').forEach(a => { if (a !== e.target) a.pause(); }));
    row.querySelector('[data-ah="note"]').addEventListener('change', e => {
      audioHistoryCall('set_audio_version_note', { p_id: v.id, p_note: e.target.value })
        .catch(err => window.LayerPitchNotify.error(tr('audioHistoryError', { error: err.message })));
    });
    row.querySelector('[data-ah="restore"]').addEventListener('click', () => {
      restoreAudioVersion(ctx, v);
      close();
      window.LayerPitchNotify.info(tr('audioHistoryRestored'));
    });
    list.appendChild(row);
  });
  overlay.querySelector('[data-ah="close"]').addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  overlay.querySelector('[data-ah="clear"]').addEventListener('click', async () => {
    stopAll();
    close();
    if (!(await window.LayerPitchNotify.confirm(tr('audioHistoryClearConfirm'), { danger: true }))) return;
    try {
      const res = await audioHistoryCall('clear_audio_history', {});
      const used = allReferencedR2Keys();
      ((res && res.removed) || []).forEach(r => { if (!used.has(r.path)) r2DeleteFileLogged(r.path); });
    } catch (e) { window.LayerPitchNotify.error(tr('audioHistoryError', { error: e.message })); }
  });
  document.body.appendChild(overlay);
}
