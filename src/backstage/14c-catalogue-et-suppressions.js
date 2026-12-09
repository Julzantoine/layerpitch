function queueR2Delete(key) { pendingOrphanR2Keys.add(key); }
function queueTrackFileDelete(track, obj) { if (obj && obj.remoteFile) queueR2Delete(`audio/${track.id}/${obj.remoteFile}`); }
// Images et polices aussi (audit robustesse I1, 23/11) : une image remplacée part dans la file des orphelins, mais une copie
// d'AdReel ou de bloc (Alt + glisser, « Dupliquer ») garde le même nom de fichier que l'original -- elle n'est effacée
// que si plus rien ne la cite. Parcours générique (tout texte de la forme « <id du compositeur>/<fichier> ») plutôt
// qu'une liste de champs : un nouveau champ d'image est couvert sans y penser.
const MEDIA_NAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/]+$/i;
function collectMediaNames(v, keys, seen) {
  if (typeof v === 'string') { if (MEDIA_NAME_RE.test(v)) { keys.add('images/' + v); keys.add('fonts/' + v); } return; }
  if (!v || typeof v !== 'object' || seen.has(v)) return;
  if (typeof Blob !== 'undefined' && v instanceof Blob) return;
  if (typeof Node !== 'undefined' && v instanceof Node) return;
  seen.add(v);
  if (Array.isArray(v)) { v.forEach(x => collectMediaNames(x, keys, seen)); return; }
  if (Object.getPrototypeOf(v) !== Object.prototype) return;
  Object.keys(v).forEach(k => collectMediaNames(v[k], keys, seen));
}
function allReferencedR2Keys() {
  const keys = new Set();
  library.forEach(t => trackRemoteFileKeys(t).forEach(k => keys.add(k)));
  sfxLibrary.forEach(sfx => sfxRemoteFileKeys(sfx).forEach(k => keys.add(k)));
  const seen = new Set();
  [adReels, packs, collections, customFonts, sharePreview].forEach(v => collectMediaNames(v, keys, seen));
  // Images des AdReels (03/12) : un AdReel créé en reprenant le Header/la Bio/le thème d'un autre partage le même fichier ;
  // retirer l'image d'un seul ne doit jamais effacer celle encore utilisée par l'autre.
  adReels.forEach(ar => {
    const p = ar.profile || {};
    [p.logo, p.photo, p.theme && p.theme.bgImage].forEach(f => { if (f) keys.add('images/' + f); });
  });
  return keys;
}
function currentCatalog() {
  const byId = (items, labelOf) => new Map(items.map(x => [x.id, labelOf(x) || x.id]));
  return {
    collections: byId(collections, c => c.title),
    packs: byId(packs, p => p.title),
    adReels: byId(adReels, a => a.label),
    tracks: byId(library, t => t.title),
    sfx: byId(sfxLibrary, s => s.title),
    // Dossiers (audit robustesse I2, 23/11) : jamais supprimés par CATALOG_DELETE_KINDS (sync_my_folders s'en charge), mais
    // retenus pour qu'un brouillon repris sache si un dossier absent a été retiré ici ou créé ailleurs.
    libraryFolders: byId(libraryFolders, f => f.label),
    sfxFolders: byId(sfxFolders, f => f.label),
    adReelFolders: byId(adReelFolders, f => f.label),
  };
}
function rememberPublishedCatalog() { publishedCatalog = currentCatalog(); }
// Ordre : d'abord ce qui référence (collections -> packs -> AdReels), puis ce qui est référencé (morceaux, Sfx).
const CATALOG_DELETE_KINDS = [
  { kind: 'collections', api: () => window.LayerPitchCollections.deleteCollection },
  { kind: 'packs', api: () => window.LayerPitchPacks.deletePack, blockedKey: 'deleteBlockedPack', blockedKeys: { montages: 'deleteBlockedPackMontages' } },
  { kind: 'adReels', api: () => window.LayerPitchAdReels.deleteAdReel },
  { kind: 'tracks', api: () => window.LayerPitchTracks.deleteTrack, blockedKey: 'deleteBlockedTrack', retiredKey: 'deleteRetiredTrack' },
  { kind: 'sfx', api: () => window.LayerPitchSfx.deleteSfx, retiredKey: 'deleteRetiredSfx' },
];
function removedCatalogItems() {
  if (!publishedCatalog) return [];
  const current = currentCatalog();
  const removed = [];
  CATALOG_DELETE_KINDS.forEach(k => {
    publishedCatalog[k.kind].forEach((title, id) => { if (!current[k.kind].has(id)) removed.push({ ...k, id, title }); });
  });
  return removed;
}
// Remet un pack dont la base a refusé la suppression à sa place exacte (liste des packs, collections, blocs « packs »). Faux
// si sa place n'est pas connue (ancien brouillon) : le rechargement le fait alors revenir, comme avant.
function restoreRemovedPack(id) {
  const ctx = removedPackContexts.get(id);
  removedPackContexts.delete(id);
  if (!ctx || !ctx.pack || packs.some(p => p.id === id)) return false;
  const putBack = (list, index) => { if (!list.includes(id)) list.splice(Math.min(index, list.length), 0, id); };
  // Retraits faits pendant que le pack était de côté (morceau, Sfx, AdReel lié) : les gestes de suppression ne le voyaient pas,
  // ses liens sont nettoyés ici -- sinon la base refuserait sa réécriture (morceau ou AdReel disparu).
  const tracksHere = new Set(library.map(t => t.id)), sfxHere = new Set(sfxLibrary.map(x => x.id));
  if (Array.isArray(ctx.pack.trackIds)) removeInPlace(ctx.pack.trackIds, t => !tracksHere.has(t));
  if (Array.isArray(ctx.pack.sfxIds)) removeInPlace(ctx.pack.sfxIds, x => !sfxHere.has(x));
  if (ctx.pack.linkedAdReelId && !adReels.some(a => a.id === ctx.pack.linkedAdReelId)) ctx.pack.linkedAdReelId = '';
  packs.splice(Math.min(ctx.at, packs.length), 0, ctx.pack);
  (ctx.collections || []).forEach(r => { const c = collections.find(x => x.id === r.id); if (c) putBack(c.packIds || (c.packIds = []), r.index); });
  (ctx.blocks || []).forEach(r => {
    const ar = adReels.find(a => a.id === r.adReelId);
    const b = ar && (ar.blocks || []).find(x => x.id === r.blockId);
    if (b && b.type === 'packs') putBack(b.packIds || (b.packIds = []), r.index);
  });
  return true;
}
// Supprime en base tout ce qui a été retiré depuis le dernier chargement/publication. Une panne (réseau, droits)
// lève une erreur qui arrête la publication, comme les écritures upsert -- rien n'est oublié, la prochaine
// publication réessaie. Un refus volontaire (élément déjà acheté) n'arrête rien : il est renvoyé dans `blocked`.
// Un morceau ou Sfx obtenu par des fans est RETIRÉ (27/09) : hors du catalogue, gardé pour eux avec ses fichiers --
// renvoyé dans `retired`.
// opts.only (relecture du lot 1, 9/12) : seulement ces types, sans toucher aux fichiers en attente. publishAll() supprime ainsi
// les PACKS juste après leur écriture, avant les AdReels et les collections : un pack refusé est remis à sa place (`kept`) et
// ces derniers sont enregistrés avec lui. Chaque élément traité sort du catalogue retenu (pas de 2e tentative plus loin).
async function deleteRemovedCatalogItems(opts) {
  const only = opts && opts.only;
  const removed = removedCatalogItems().filter(it => !only || only.includes(it.kind));
  const blocked = [], retired = [], errors = [], kept = [], keptIds = [];
  const handled = item => { if (only && publishedCatalog && publishedCatalog[item.kind]) publishedCatalog[item.kind].delete(item.id); };
  for (const item of removed) {
    // Anciennes versions audio : lues AVANT la suppression (leurs lignes partent avec le morceau), effacées avec ses fichiers.
    const kindOfAudio = item.kind === 'tracks' ? 'track' : item.kind === 'sfx' ? 'sfx' : null;
    const oldVersions = kindOfAudio ? await audioHistoryKeys(kindOfAudio, item.id) : [];
    const { ok, blocked: isBlocked, blockedReason, detail, retired: isRetired, error } = await item.api()(item.id);
    if (ok || isBlocked) handled(item);
    if (ok && item.kind === 'packs') removedPackContexts.delete(item.id);
    if (ok && isRetired) {
      retired.push(tr(item.retiredKey, { title: item.title }));
      pendingR2Deletes.delete(item.kind + ':' + item.id); // les fans en ont besoin : ses fichiers restent
    } else if (ok) {
      [...new Set([...(pendingR2Deletes.get(item.kind + ':' + item.id) || []), ...oldVersions])].forEach(r2DeleteFileLogged);
      pendingR2Deletes.delete(item.kind + ':' + item.id);
    } else if (isBlocked) {
      // Raison précise quand la base la donne (B2, 23/11 : pack utilisé par un projet vidéo -> on cite le projet).
      const key = (blockedReason && item.blockedKeys && item.blockedKeys[blockedReason]) || item.blockedKey;
      const msg = tr(key, { title: item.title, detail: detail || '' });
      if (item.kind === 'packs' && restoreRemovedPack(item.id)) { kept.push(msg); keptIds.push(item.id); } else blocked.push(msg);
      pendingR2Deletes.delete(item.kind + ':' + item.id); // l'élément reste en ligne : ses fichiers aussi
    } else {
      errors.push(`${item.title} : ${error}`);
    }
  }
  if (errors.length) {
    throw new Error('Suppression en base échouée pour ' + errors.length + ' élément(s) — publication arrêtée :\n' + errors.join('\n'));
  }
  if (only) return { deleted: removed.length - blocked.length - retired.length - kept.length, blocked, retired, kept, keptIds };
  // Fichiers d'éléments jamais arrivés en base (ajoutés puis retirés, publication précédente interrompue après
  // l'envoi R2) : rien à supprimer en base, leurs fichiers peuvent partir tout de suite.
  pendingR2Deletes.forEach(keys => keys.forEach(r2DeleteFileLogged));
  pendingR2Deletes.clear();
  // Fichiers d'éléments retirés à l'intérieur d'un morceau/Sfx : les morceaux viennent d'être publiés sans eux.
  const referenced = allReferencedR2Keys();
  pendingOrphanR2Keys.forEach(k => { if (!referenced.has(k)) r2DeleteFileLogged(k); });
  pendingOrphanR2Keys.clear();
  return { deleted: removed.length - blocked.length - retired.length - kept.length, blocked, retired, kept, keptIds };
}

