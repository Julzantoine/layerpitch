// api/projects.js — LayerPitch, Projets (chantier profils et permissions, étape 5, 28/09). Couche mince au-dessus des
// RPC de 20260928070000 / 20260928080000 (droits vérifiés en base à chaque appel) et des Edge Functions project-file-url
// (fichiers privés, URL signées) et project-notify (e-mails). Chaque fonction renvoie { data, error } ou { ok, error }.
(function () {
  function getClient() { return window.LayerPitchSupabaseClient.getClient(); }
  async function rpc(name, args) {
    const { data, error } = await getClient().rpc(name, args);
    return error ? { data: null, error: error.message || String(error) } : { data, error: null };
  }
  async function invoke(name, body) {
    const { data, error } = await getClient().functions.invoke(name, { body });
    if (error) {
      let parsed = null;
      try { parsed = error.context && typeof error.context.json === 'function' ? await error.context.json() : null; } catch (e) {}
      const A = window.LayerPitchAuth;
      return { data: parsed, error: (parsed && parsed.error && (A && A.storageError ? A.storageError(parsed.error) : parsed.error)) || (A && await A.describeFunctionError(error)) || 'Erreur' };
    }
    return { data, error: data && data.error ? data.error : null };
  }

  const P = {
    // Projet de démonstration public (sans compte, lecture seule) : voir la migration 20260929010000.
    publicDemo: () => rpc('get_public_demo'),
    publicDemoMaps: () => rpc('get_public_demo_maps'), // cartes de niveau de la démo (migration 20261117010000)
    // Interrupteur « Démo publique » (administrateurs et compte de démo) : { eligible, projectId } et pose / retrait de la marque.
    demoStatus: () => rpc('get_public_demo_status'),
    setDemo: (id, on) => rpc('set_public_demo', { p_project_id: id, p_on: !!on }),
    listMine: () => rpc('list_my_projects'),
    // Projet de démonstration copié dans le compte (18/11, migration 20261118020000) : ajout automatique une seule fois (le serveur décide :
    // feu vert, accueil terminé, déjà fait), suppression en un clic de toutes les copies. { seeded, projectId } / { removed }.
    seedDemoCopy: asStudio => rpc('seed_my_demo_project', { p_as_studio: !!asStudio }),
    // Les fichiers déposés dans les copies supprimées sont effacés du stockage, comme pour delete_project (12/12).
    async removeDemoCopy() {
      const r = await rpc('remove_my_demo_project');
      if (r.error) return r;
      for (const path of (r.data && r.data.filePaths) || []) await P.eraseStoredFile(path);
      return r;
    },
    // Publier une version de la démo aux copies des testeurs (admin, 19/11, migration 20261119010000) : { projectId, version }.
    publishDemoUpdate: () => rpc('publish_demo_update'),
    // Carte de niveau (6/10, migration 20261006020000) : plusieurs cartes par Projet, une carte = un document JSON.
    listMaps: id => rpc('list_project_maps', { p_project_id: id }),
    saveMap: (id, p) => rpc('save_project_map', { p_project_id: id, p }),
    deleteMap: mapId => rpc('delete_project_map', { p_map_id: mapId }),
    // Cartes dans les AdReels (5/12, migration 20261205010000) : copies datées d'une carte.
    mapPublications: mapId => rpc('list_map_publications', { p_map_id: mapId }),
    publishMap: (mapId, label) => rpc('publish_project_map', { p_map_id: mapId, p_label: label || '' }),
    setMapPublication: (id, label, hidden) => rpc('set_map_publication', { p_publication_id: id, p_label: label, p_hidden: !!hidden }),
    publishedMaps: () => rpc('list_my_published_maps'),
    // Sections (7/10, migration 20261007030000) : arbre libre ; un objet peut être dans plusieurs sections ; sans section = « Sans section ».
    // list rend { sections: [{ id, parentId, title, position }], links: [{ sectionId, assetId }] }.
    sections: id => rpc('list_project_sections', { p_project_id: id }),
    createSection: (id, title, parentId) => rpc('create_project_section', { p_project_id: id, p_title: title, p_parent_id: parentId || null }),
    renameSection: (sectionId, title) => rpc('rename_project_section', { p_section_id: sectionId, p_title: title }),
    moveSection: (sectionId, parentId, position) => rpc('move_project_section', { p_section_id: sectionId, p_parent_id: parentId || null, p_position: position == null ? null : position }),
    deleteSection: sectionId => rpc('delete_project_section', { p_section_id: sectionId }),
    setAssetSections: (assetId, sectionIds) => rpc('set_asset_sections', { p_asset_id: assetId, p_section_ids: sectionIds || [] }),
    addAssetsToSection: (sectionId, assetIds) => rpc('add_assets_to_section', { p_section_id: sectionId, p_asset_ids: assetIds }),
    // Moodboard par section (migration 20261007040000) : épingles propres à chaque section, sur les mêmes objets.
    sectionPins: id => rpc('list_section_pins', { p_project_id: id }),
    pinInSection: (sectionId, assetId, pinned) => rpc('pin_asset_in_section', { p_section_id: sectionId, p_asset_id: assetId, p_pinned: !!pinned }),
    starSectionPin: (sectionId, assetId, starred) => rpc('star_section_pin', { p_section_id: sectionId, p_asset_id: assetId, p_starred: !!starred }),
    reorderSectionPins: (sectionId, assetIds) => rpc('reorder_section_pins', { p_section_id: sectionId, p_asset_ids: assetIds }),
    // Tchat par section (migration 20261007050000) : un canal par section, texte seulement ; on suit un canal pour compter ses non lus.
    sectionMessages: (sectionId, before) => rpc('list_section_messages', { p_section_id: sectionId, p_before: before || null }),
    // attachments : [{ fileId, title }] — fichiers déjà envoyés ; ils deviennent des objets du Projet rangés dans la section (migration 20261007070000).
    postSectionMessage: (sectionId, body, attachments) => rpc('post_section_message', { p_section_id: sectionId, p_body: body || '', p_attachments: attachments || [] }),
    deleteSectionMessage: messageId => rpc('delete_section_message', { p_message_id: messageId }),
    setSectionFollow: (sectionId, follow) => rpc('set_section_follow', { p_section_id: sectionId, p_follow: !!follow }),
    markSectionRead: sectionId => rpc('mark_section_read', { p_section_id: sectionId }),
    sectionChatState: id => rpc('section_chat_state', { p_project_id: id }),
    setSectionMap: (sectionId, mapId) => rpc('set_section_map', { p_section_id: sectionId, p_map_id: mapId || null }),
    removeAssetsFromSection: (sectionId, assetIds) => rpc('remove_assets_from_section', { p_section_id: sectionId, p_asset_ids: assetIds }),
    // Tâches (4/11, migration 20261104020000) : liste partagée. p = { title, notes, sectionId, assigneeId, dueDate 'AAAA-MM-JJ',
    // link: { type: 'asset'|'section'|'map', id, sub } } ; en modification, seuls les champs présents changent (vide = effacé).
    tasks: id => rpc('list_project_tasks', { p_project_id: id }),
    createTask: (id, p) => rpc('create_project_task', { p_project_id: id, p: p || {} }),
    updateTask: (taskId, p) => rpc('update_project_task', { p_task_id: taskId, p: p || {} }),
    setTaskDone: (taskId, done) => rpc('set_project_task_done', { p_task_id: taskId, p_done: !!done }),
    reorderTasks: (id, taskIds) => rpc('reorder_project_tasks', { p_project_id: id, p_task_ids: taskIds || [] }),
    deleteTask: taskId => rpc('delete_project_task', { p_task_id: taskId }),
    // Apparence d'équipe d'un Projet (migration 20261008010000) : { bg, image, opacity, fixed } ; {} = rien de réglé. Réglage : administrateur du Projet.
    create: (title, description, asStudio) => rpc('create_project', { p_title: title, p_description: description || '', p_as_studio: !!asStudio }),
    get: id => rpc('get_project', { p_project_id: id }),
    content: id => rpc('get_project_content', { p_project_id: id }),
    update: (id, title, description) => rpc('update_project', { p_project_id: id, p_title: title, p_description: description }),
    archive: (id, archived) => rpc('archive_project', { p_project_id: id, p_archived: !!archived }),
    // Suppression : la base rend les chemins des fichiers, effacés ensuite du stockage privé.
    async remove(id) {
      const r = await rpc('delete_project', { p_project_id: id });
      if (r.error) return r;
      for (const path of (r.data && r.data.filePaths) || []) await P.eraseStoredFile(path);
      return r;
    },
    // Membres et invitations
    async invite(id, email, redirectTo) {
      const r = await rpc('invite_project_member', { p_project_id: id, p_email: email });
      if (r.error) {
        const A = window.LayerPitchAuth;
        const limit = /\[invite_limit\]/.test(r.error);
        return { ...r, error: A && A.storageError ? A.storageError(r.error) : r.error, limit };
      }
      const mail = await invoke('project-notify', { action: 'invite', memberId: r.data, redirectTo });
      return { data: r.data, error: null, emailError: mail.error };
    },
    resendInvite: (memberId, redirectTo) => invoke('project-notify', { action: 'invite', memberId, redirectTo }),
    removeMember: memberId => rpc('remove_project_member', { p_member_id: memberId }),
    // Ancien propriétaire d'un Projet transféré à un studio (12/12, migration 20261212010000).
    removeFormerOwner: id => rpc('remove_project_former_owner', { p_project_id: id }),
    myInvitations: () => rpc('my_project_invitations'),
    respondInvitation: (memberId, accept) => rpc('respond_project_invitation', { p_member_id: memberId, p_accept: !!accept }),
    // Transfert d'un Projet de compositeur à un studio (11/12) : proposé par le compositeur propriétaire, accepté par la personne.
    transferState: id => rpc('project_transfer_state', { p_project_id: id }),
    offerTransfer: (id, profileId) => rpc('offer_project_transfer', { p_project_id: id, p_to: profileId }),
    cancelTransfer: id => rpc('cancel_project_transfer', { p_project_id: id }),
    respondTransfer: (id, accept) => rpc('respond_project_transfer', { p_project_id: id, p_accept: !!accept }),
    // Discussion, activité, notifications
    messages: (id, before, query) => rpc('list_project_messages', { p_project_id: id, p_before: before || null, p_limit: 50, p_query: query || null }),
    // attachments : [{ fileId, title }] — fichiers déjà envoyés (upload), qui deviennent des objets du Projet (étape 3).
    post: (id, body, attachments) => rpc('post_project_message', { p_project_id: id, p_body: body || '', p_attachments: attachments || [] }),
    editMessage: (messageId, body) => rpc('edit_project_message', { p_message_id: messageId, p_body: body }),
    deleteMessage: messageId => rpc('delete_project_message', { p_message_id: messageId }),
    activity: id => rpc('list_project_activity', { p_project_id: id, p_limit: 150 }),
    notifications: unreadOnly => rpc('my_project_notifications', { p_unread_only: !!unreadOnly }),
    markRead: id => rpc('mark_project_notifications_read', { p_project_id: id || null }),
    // Dernière visite de ce Projet (cloche commune : « nouveau depuis ta dernière visite », suit d'un appareil à l'autre).
    markSeen: id => rpc('mark_project_seen', { p_project_id: id }),
    // Date de ta dernière visite (serveur, par compte) : repère de la pastille du tchat replié, valable sur tout appareil (19/12).
    lastSeen: id => rpc('project_last_seen', { p_project_id: id }),
    // Réserve de contenus (un objet par chose réelle du Projet) et Moodboard (épingles), étape 1 du 28/09.
    // addAsset renvoie { data: { id, existed } } : existed = la même chose était déjà dans le Projet.
    addAsset: (id, asset, pin) => rpc('add_project_asset', { p_project_id: id, p: asset, p_pin: !!pin }),
    updateAsset: (assetId, patch) => rpc('update_project_asset', { p_asset_id: assetId, p: patch }),
    // Objets que j'ai ajoutés (seul l'auteur modifie la description d'un objet).
    myAssetIds: id => rpc('my_project_asset_ids', { p_project_id: id }),
    // Lot 7 bis : usage d'un fichier audio déposé (sfx / music / reference), noté à chaque dépôt.
    assetsUsage: id => rpc('project_assets_usage', { p_project_id: id }),
    // { identifiant de fichier : { hash, size } } des fichiers du Projet qui ont une empreinte (lot R4 : doublons reconnus sur le contenu).
    fileHashes: id => rpc('project_file_hashes', { p_project_id: id }),
    setAssetsUsage: (id, assetIds, usage) => rpc('set_assets_usage', { p_project_id: id, p_asset_ids: assetIds, p_usage: usage || null }),
    // Supprimer du Projet : la base rend le chemin du fichier envoyé (s'il y en a un), effacé ensuite du stockage.
    async deleteAsset(assetId) {
      const r = await rpc('delete_project_asset', { p_asset_id: assetId });
      if (!r.error && r.data) await P.eraseStoredFile(r.data);
      return r;
    },
    // Aperçu d'un lien (titre, vignette, lecteur intégrable) récupéré côté serveur auprès du service d'origine (étape 2).
    preview: assetId => invoke('link-preview', { assetId }),
    pin: (assetId, pinned) => rpc('pin_project_asset', { p_asset_id: assetId, p_pinned: !!pinned }),
    star: (assetId, starred) => rpc('star_project_asset', { p_asset_id: assetId, p_starred: !!starred }),
    // « Fixer en haut » (19/12) : cartes restant en tête d'un Moodboard (sectionId null = général), six au plus ; ouvert à tout membre.
    boardFixed: id => rpc('list_board_fixed', { p_project_id: id }),
    setBoardFixed: (id, sectionId, assetId, fixed) => rpc('set_board_fixed', { p_project_id: id, p_section_id: sectionId || null, p_asset_id: assetId, p_fixed: !!fixed }),
    reorderMoodboard: (id, assetIds) => rpc('reorder_moodboard', { p_project_id: id, p_asset_ids: assetIds }),
    // Sauvegarde auto du Moodboard (étape 4) : 'off' | 'daily' | 'weekly' (administrateur du Projet).
    setAutoSnapshot: (id, mode) => rpc('set_project_auto_snapshot', { p_project_id: id, p_mode: mode }),
    snapshot: (id, label) => rpc('create_project_snapshot', { p_project_id: id, p_label: label }),
    snapshots: id => rpc('list_project_snapshots', { p_project_id: id }),
    restore: snapshotId => rpc('restore_project_snapshot', { p_snapshot_id: snapshotId }),
    // Notes : targetType 'asset' (un objet de la réserve, où qu'il soit affiché), 'message' ou 'project' ; atPart = partie
    // d'un morceau adaptatif (« Segment 2 »), à côté de l'instant.
    annotations: (id, targetType, targetId) => rpc('list_project_annotations', { p_project_id: id, p_target_type: targetType || null, p_target_id: targetId || null }),
    // addresseeId = un membre, null = pour tout le monde, P.PRIVATE = « juste pour moi » (visible par son seul auteur).
    PRIVATE: '__me',
    // opts (notes de morceau, 11/12, feu vert project_track_notes) : { state } = état du lecteur (wrapper.lpReview.state()),
    // gardé avec la note ; { recap: true } = pas d'e-mail tout de suite : le serveur envoie le récapitulatif groupé (tâche
    // project-notes-digest, envois à 8 h et 13 h heure de Paris, migration 20261212090000).
    async annotate(id, targetType, targetId, atSeconds, body, addresseeId, projectUrl, atPart, opts) {
      opts = opts || {};
      const priv = addresseeId === P.PRIVATE;
      const to = priv ? null : (addresseeId || null);
      const args = { p_project_id: id, p_target_type: targetType, p_target_id: targetId, p_at_seconds: atSeconds == null ? null : atSeconds, p_body: body, p_addressee: to, p_at_part: atPart || null, p_private: priv };
      if (opts.state) args.p_state = opts.state; // envoyé seulement quand il existe (ancienne base : signature sans p_state)
      const r = await rpc('add_project_annotation', args);
      if (!r.error && to && !opts.recap) invoke('project-notify', { action: 'annotation', annotationId: r.data, projectUrl }); // e-mail en arrière-plan
      return r;
    },
    // Notes de morceau (11/12) : la fonction est-elle ouverte dans ce Projet (pour moi OU pour son créateur) ? Base sans la
    // migration 20261211070000 : non.
    // Lot 8 (17/12, feu vert project_note_threads, ouvert pour moi OU pour le créateur du Projet) : réponses aux notes, pastilles,
    // fil d'un fichier dans la colonne du tchat. Base sans la migration 20261218040000 : non.
    noteThreadsOpen: async id => { const r = await rpc('project_note_threads_open', { p_project_id: id }); return r.data === true; },
    reply: (parentId, body) => rpc('add_project_reply', { p_parent_id: parentId, p_body: body }),
    trackNotesOpen: async id => { const r = await rpc('project_track_notes_open', { p_project_id: id }); return r.data === true; },
    // Onglet Musique (12/12, feu vert project_music_import) : ajout groupé, import d'un AdReel ou d'un pack.
    musicImportOpen: async id => { const r = await rpc('project_music_import_open', { p_project_id: id }); return r.data === true; },
    // Télécharger un morceau du Projet (19/12, feu vert project_track_download) : le compositeur autorise l'équipe, morceau par morceau.
    trackDownloadOpen: async id => { const r = await rpc('project_track_download_open', { p_project_id: id }); return r.data === true; },
    setTeamDownload: (assetId, on) => rpc('set_track_team_download', { p_asset_id: assetId, p_on: !!on }),
    importablePacks: id => rpc('project_importable_packs', { p_project_id: id }),
    resolve: (annotationId, resolved) => rpc('resolve_project_annotation', { p_annotation_id: annotationId, p_resolved: !!resolved }),
    deleteAnnotation: annotationId => rpc('delete_project_annotation', { p_annotation_id: annotationId }),
    // Musique
    sharePack: (id, packId, mode) => rpc('share_pack_in_project', { p_project_id: id, p_pack_id: packId, p_mode: mode }),
    unsharePack: (id, packId) => rpc('unshare_pack_from_project', { p_project_id: id, p_pack_id: packId }),
    linkAlbum: (id, albumId, linked) => rpc('link_album_to_project', { p_project_id: id, p_album_id: albumId, p_linked: linked !== false }),
    // Vitrines (étape 6, 28/09) : plusieurs par Projet, en blocs au format de l'AdReel (voir la migration 20260928200000).
    vitrines: id => rpc('list_project_vitrines', { p_project_id: id }),
    saveVitrine: (id, vitrine) => rpc('save_project_vitrine', { p_project_id: id, p: vitrine }),
    deleteVitrine: vitrineId => rpc('delete_project_vitrine', { p_vitrine_id: vitrineId }),
    renewVitrineToken: vitrineId => rpc('renew_vitrine_token', { p_vitrine_id: vitrineId }),
    vitrineFromSnapshot: (snapshotId, audience) => rpc('vitrine_from_snapshot', { p_snapshot_id: snapshotId, p_audience: audience || 'publisher' }),
    // Lecture publique : par adresse (publiée), par lien secret (éditeur) ou par identifiant (aperçu d'un membre).
    // Statistiques des vitrines (étape 6b) : écriture sans compte (visites des membres ignorées côté serveur), lecture membres.
    logVitrineEvent: (vitrineId, sessionId, name, detail, device) => rpc('log_vitrine_event', { p_vitrine_id: vitrineId, p_session_id: sessionId, p_event_name: name, p_detail: detail || {}, p_device: device || null }),
    vitrineStats: (vitrineId, days) => rpc('get_vitrine_stats', { p_vitrine_id: vitrineId, p_days: days || 30 }),
    getVitrine: ({ slug, token, id } = {}) => rpc('get_vitrine', { p_slug: slug || null, p_token: token || null, p_id: id || null }),
    // Fichiers : réservation + envoi (URL signée, type et taille verrouillés), lecture signée, effacement.
    // Empreinte SHA-256 du contenu (hexadécimal), ou null : fichier trop gros pour être lu d'un bloc, ou navigateur sans crypto.subtle.
    // Au-delà de HASH_MAX_BYTES on ne calcule rien : le fichier n'est alors jamais reconnu comme doublon (il est envoyé).
    async hashFile(file) {
      try {
        if (!file || file.size > P.HASH_MAX_BYTES || !(window.crypto && window.crypto.subtle) || !file.arrayBuffer) return null;
        const d = await window.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { return null; }
    },
    HASH_MAX_BYTES: 100 * 1024 * 1024,
    async upload(id, file, onProgress, knownHash) {
      const signed = await invoke('project-file-url', { action: 'upload', projectId: id, name: file.name, size: file.size });
      if (signed.error) return { data: null, error: signed.error };
      const res = await fetch(signed.data.url, { method: 'PUT', headers: signed.data.headers || {}, body: file }).catch(e => ({ ok: false, statusText: e.message }));
      if (!res.ok) {
        await rpc('delete_project_file', { p_file_id: signed.data.fileId });
        return { data: null, error: 'Envoi interrompu (' + (res.statusText || res.status) + ')' };
      }
      const hash = knownHash !== undefined ? knownHash : await P.hashFile(file);
      const done = await rpc('complete_project_file', hash ? { p_file_id: signed.data.fileId, p_hash: hash } : { p_file_id: signed.data.fileId });
      if (onProgress) onProgress(1);
      return done.error ? done : { data: { fileId: signed.data.fileId }, error: null };
    },
    // vitrineToken : lien secret d'une vitrine éditeur (lecture sans compte des fichiers qu'elle cite).
    async fileUrl(fileId, vitrineToken) {
      const r = await invoke('project-file-url', vitrineToken ? { action: 'read', fileId, vitrineToken } : { action: 'read', fileId });
      return r.error ? { data: null, error: r.error } : { data: r.data.url, error: null };
    },
    async deleteFile(fileId) {
      const r = await rpc('delete_project_file', { p_file_id: fileId });
      if (!r.error && r.data) await P.eraseStoredFile(r.data);
      return r;
    },
    async eraseStoredFile(path) {
      const r = await invoke('project-file-url', { action: 'delete', path });
      if (!r.error && r.data && r.data.url) await fetch(r.data.url, { method: 'DELETE' }).catch(() => {});
    },
  };
  window.LayerPitchProjects = P;
})();
