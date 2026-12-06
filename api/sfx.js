// api/sfx.js — LayerPitch, CRUD Sfx via SDK Supabase (Décision 2, docs/infrastructure.md)
//
// Lecture directe (RLS "public read"). Écriture via la RPC upsert_sfx (Session C, ajoutée le
// 1er septembre — construite plus tard que upsert_track/upsert_pack/upsert_ad_reel, faute de
// besoin avant la conversion des Sfx dans le backstage en ligne).

(function () {
  // Client Supabase partagé (api/supabase-client.js) — voir ce fichier pour le pourquoi.
  function getClient() {
    return window.LayerPitchSupabaseClient.getClient();
  }

  // Reconstruit la forme attendue par player.js/index.html (mêmes noms de champs que data.json).
  function reshapeSfx(row) {
    if (!row) return null;
    return {
      id: row.id, folderId: row.folder_id, title: row.title, protected: !!row.protected, exampleSourceId: row.example_source_id || null,
      descriptionFr: row.description_fr, descriptionEn: row.description_en,
      tag: row.tag || '',
      rrMode: row.rr_mode, duckMainTrack: row.duck_main_track, duckLevel: row.duck_level != null ? +row.duck_level : null, base: row.base,
      alternatives: row.alternatives,
      spatial: row.spatial || null,
    };
  }

  // opts.ownerId : voir le commentaire équivalent dans api/tracks.js (listTracks) — même correctif
  // d'isolation multi-compositeur.
  async function listSfx(opts) {
    let query = getClient().from('sfx_library').select('*');
    if (opts && opts.ownerId) query = query.eq('owner_id', opts.ownerId);
    const { data, error } = await query;
    if (error) return { sfx: null, error: error.message };
    // Sfx retiré (attaché à un morceau gardé pour des fans, 27/09) : plus dans le catalogue -- voir api/tracks.js.
    return { sfx: data.filter(r => !r.retired_at).map(reshapeSfx), error: null };
  }

  // Sfx précis, tous compositeurs confondus (espace studio : voir listTracksByIds, api/tracks.js).
  async function listSfxByIds(ids) {
    if (!ids || !ids.length) return { sfx: [], error: null };
    const { data, error } = await getClient().from('sfx_library').select('*').in('id', ids);
    if (error) return { sfx: null, error: error.message };
    return { sfx: data.map(reshapeSfx), error: null };
  }

  async function getSfx(id) {
    const { data, error } = await getClient().from('sfx_library').select('*').eq('id', id).maybeSingle();
    if (error) return { sfx: null, error: error.message };
    return { sfx: reshapeSfx(data), error: null };
  }

  // Voir le commentaire équivalent dans api/tracks.js (listTrackFolders) — même raison d'être.
  async function listSfxFolders(opts) {
    let query = getClient().from('sfx_folders').select('*');
    if (opts && opts.ownerId) query = query.eq('owner_id', opts.ownerId);
    const { data, error } = await query;
    if (error) return { folders: null, error: error.message };
    return { folders: data.slice().sort((a, b) => (a.position || 0) - (b.position || 0)).map(f => ({ id: f.id, label: f.label, exampleSourceId: f.example_source_id || null })), error: null };
  }

  // payload : même forme qu'un Sfx de data.json (voir reshapeSfx ci-dessus pour le mapping inverse).
  async function upsertSfx(payload) {
    const { data, error } = await getClient().rpc('upsert_sfx', { payload });
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  }

  // Suppression réelle en base (25/09, voir 20260925020000_delete_my_catalog_items.sql) -- appelée par publishAll()
  // pour chaque élément présent en base au chargement mais retiré depuis dans le Backstage. Idempotente côté
  // serveur. blocked = true : refus volontaire (élément déjà acheté), pas une panne -- rien n'a été effacé.
  async function deleteSfx(id) {
    const { data, error } = await getClient().rpc('delete_my_sfx', { p_id: id });
    if (error) return { ok: false, blocked: error.hint === 'blocked_sold', retired: false, error: error.message };
    return { ok: true, blocked: false, retired: data === 'retired', error: null };
  }

  // Protéger un effet sonore ou le rendre public (Edge Function set-track-protection, { sfxId }) : réservé à son compositeur.
  async function setSfxProtected(sfxId, isProtected) {
    const { data, error } = await getClient().functions.invoke('set-track-protection', { body: { sfxId, protected: !!isProtected } });
    if (error) {
      let body = null;
      try { body = error.context && typeof error.context.json === 'function' ? await error.context.json() : null; } catch (e) {}
      return { ok: false, error: (body && body.error) || await window.LayerPitchAuth.describeFunctionError(error) };
    }
    return data && data.ok ? { ok: true, files: data.files } : { ok: false, error: (data && data.error) || 'Réponse inattendue.' };
  }

  window.LayerPitchSfx = { setSfxProtected, listSfx, getSfx, listSfxFolders, upsertSfx, deleteSfx, listSfxByIds };
})();
