// api/tracks.js — LayerPitch, CRUD morceaux via SDK Supabase (Décision 2, docs/infrastructure.md)
//
// Lecture : directe via le SDK (RLS "public read"). Écriture : passe par la RPC upsert_track
// (jamais d'écriture directe sur tracks/segment_slots/segment_slot_transitions/track_sfx depuis
// le front) — seule la RPC valide le graphe segmentSlots/nextOptions avant d'écrire quoi que ce
// soit, une contrainte FK seule ne pouvant pas exprimer "la cible doit appartenir au même morceau".
//
// Nécessite le SDK Supabase + api/supabase-client.js chargés en amont (voir api/auth.js pour le
// détail des <script> requis).

(function () {
  // Client Supabase partagé (api/supabase-client.js) — voir ce fichier pour le pourquoi.
  function getClient() {
    return window.LayerPitchSupabaseClient.getClient();
  }

  // `!from_slot_id` : segment_slot_transitions porte deux FK vers segment_slots (from_slot_id et
  // target_slot_id), PostgREST ne peut pas deviner laquelle utiliser pour l'imbrication sans cet
  // indice explicite (trouvé au test réel via le navigateur — l'appel échouait silencieusement
  // avec "more than one relationship was found").
  const TRACK_SELECT = `*, track_sfx(sfx_id, position), segment_slots(*, segment_slot_transitions!from_slot_id(*))`;

  // Reconstruit la forme attendue par player.js (mêmes noms de champs que data.json) à partir des
  // lignes Postgres (snake_case, imbriquées via l'embedding PostgREST).
  function reshapeTrack(row) {
    if (!row) return null;
    const segmentSlots = [...(row.segment_slots || [])]
      .sort((a, b) => a.position - b.position)
      .map(s => {
        const nextOptions = [...(s.segment_slot_transitions || [])]
          .sort((a, b) => a.position - b.position)
          .map(tr => ({ targetId: tr.target_slot_id, label: tr.label, transition: tr.transition, fxActions: tr.fx_actions || null }));
        return {
          id: s.id, label: s.label, avoidImmediateRepeat: s.avoid_immediate_repeat,
          referencesSlotId: s.references_slot_id, repeatCount: s.repeat_count, quantization: s.quantization,
          cutStyle: s.cut_style, descriptionFr: s.description_fr, descriptionEn: s.description_en,
          alternatives: s.alternatives, nextOptions: nextOptions.length ? nextOptions : null,
          bpm: s.bpm != null ? Number(s.bpm) : null, beatsPerBar: s.beats_per_bar,
          customCutFadeSec: s.custom_cut_fade_sec != null ? Number(s.custom_cut_fade_sec) : null,
          fx: s.fx || null,
        };
      });
    const sfxIds = [...(row.track_sfx || [])].sort((a, b) => a.position - b.position).map(r => r.sfx_id);
    return {
      id: row.id, folderId: row.folder_id, title: row.title, description: row.description, mode: row.mode,
      loopable: row.loopable, implementationNote: row.implementation_note, noAiOverride: row.no_ai_override,
      loopEngine: row.loop_engine, bpm: row.bpm != null ? Number(row.bpm) : null, beatsPerBar: row.beats_per_bar,
      loopGridUnit: row.loop_grid_unit, loopInBeat: row.loop_in_beat != null ? Number(row.loop_in_beat) : null,
      loopOutBeat: row.loop_out_beat != null ? Number(row.loop_out_beat) : null,
      startTrackBeat: row.start_track_beat != null ? Number(row.start_track_beat) : null,
      maxLoops: row.max_loops, maxChainLoops: row.max_chain_loops, normalizeVolume: row.normalize_volume,
      protected: !!row.protected,
      // Exemple préchargé (4/11, migration 20261104020000) : id du morceau source, null pour un morceau ordinaire.
      exampleSourceId: row.example_source_id || null,
      duration: Number(row.duration), base: row.base, layers: row.layers, intro: row.intro, outro: row.outro,
      segmentSlots, loops: row.loops, randomizeSections: row.randomize_sections, sections: row.sections, sfxIds,
      // Effets audio (22-23/09) : fx de morceau entier (pitch "vitesse") et triggers d'effets -- colonnes
      // ajoutées par 20260923010000_track_fx_persistence.sql, jamais présentes avant.
      fx: row.fx || null, fxTriggers: row.fx_triggers || [], fxSliders: row.fx_sliders || [],
      // Tags (24/09, 20260924230000) : stockés en liste, rendus au Backstage et au lecteur sous la forme texte
      // "a, b, c" qu'ils ont toujours manipulée. Absents (migration pas encore appliquée) : chaîne vide.
      tags: Array.isArray(row.tags) ? row.tags.join(', ') : (row.tags || ''),
    };
  }

  // Séquentiel hybride (31/10) : le lecteur reçoit chaque section avec son morceau (sec.track), même si ce morceau n'est pas sur la
  // page publique ou l'AdReel. Les morceaux déjà lus servent directement ; les autres sont demandés d'un coup.
  async function attachHybridSections(tracks) {
    const hybrids = tracks.filter(t => t && t.mode === 'hybrid-sequential');
    if (!hybrids.length) return tracks;
    const byId = new Map(tracks.filter(Boolean).map(t => [t.id, t]));
    const missing = [...new Set(hybrids.flatMap(t => (t.sections || []).map(s => s.trackId)))].filter(id => id && !byId.has(id));
    if (missing.length) {
      const { data } = await getClient().from('tracks').select(TRACK_SELECT).in('id', missing);
      (data || []).forEach(row => byId.set(row.id, reshapeTrack(row)));
    }
    hybrids.forEach(t => { t.sections = (t.sections || []).map(s => Object.assign({}, s, { track: byId.get(s.trackId) || null })); });
    return tracks;
  }

  // opts.ownerId : filtre par compositeur (Session C/D, isolation multi-compositeur — sans ce
  // filtre, listTracks() renvoyait le catalogue de TOUS les compositeurs mélangés, sans distinction
  // possible entre bibliothèque du backstage courant et celle des autres comptes ; trouvé en
  // préparant l'authentification des testeurs, voir docs/LAYERPITCH_CHANGELOG.md). Omis = comportement
  // historique inchangé (utilisé nulle part après ce correctif, gardé pour compatibilité ascendante).
  async function listTracks(opts) {
    let query = getClient().from('tracks').select(TRACK_SELECT);
    if (opts && opts.ownerId) query = query.eq('owner_id', opts.ownerId);
    const { data, error } = await query;
    if (error) return { tracks: null, error: error.message };
    // Morceau retiré (27/09, supprimé par son compositeur mais gardé pour les fans qui l'ont obtenu) : plus dans le
    // catalogue. Filtré ici plutôt que dans la requête : la colonne n'existe qu'une fois la migration 20260927020000
    // appliquée, et getTrack (page fan) doit toujours le trouver.
    return { tracks: await attachHybridSections(data.filter(r => !r.retired_at).map(reshapeTrack)), error: null };
  }

  // Morceaux précis, tous compositeurs confondus (espace studio : packs achetés, packs custom). Lecture publique,
  // comme les pages publiques ; un morceau retiré reste lisible ici pour qui l'a déjà acquis.
  async function listTracksByIds(ids) {
    if (!ids || !ids.length) return { tracks: [], error: null };
    const { data, error } = await getClient().from('tracks').select(TRACK_SELECT).in('id', ids);
    if (error) return { tracks: null, error: error.message };
    return { tracks: await attachHybridSections(data.map(reshapeTrack)), error: null };
  }

  // Organisation propre au backstage — jamais lue par le rendu public (index.html/pack.html/
  // collection.html), mais nécessaire dès qu'un consommateur (ex. le backstage lui-même) reconstruit
  // library.folderId : son garde-fou existant réinitialise à null tout folderId ne correspondant à
  // aucun dossier connu, donc une liste de dossiers absente/vide y est interprétée comme "tous les
  // dossiers supprimés" plutôt que comme "non demandée".
  // opts.ownerId : voir le commentaire d'isolation multi-compositeur plus haut (listTracks).
  async function listTrackFolders(opts) {
    let query = getClient().from('track_folders').select('*');
    if (opts && opts.ownerId) query = query.eq('owner_id', opts.ownerId);
    const { data, error } = await query;
    if (error) return { folders: null, error: error.message };
    return { folders: data.slice().sort((a, b) => (a.position || 0) - (b.position || 0)).map(f => ({ id: f.id, label: f.label, exampleSourceId: f.example_source_id || null })), error: null };
  }

  // Écrit la liste COMPLÈTE et ordonnée des dossiers d'un type ('tracks' | 'sfx' | 'adreels') du compositeur courant
  // (21/10, migration 20261021070000) : crée, renomme, réordonne, supprime les absents. À appeler avant d'écrire les
  // éléments qui y sont rangés.
  async function syncFolders(kind, folders) {
    const { error } = await getClient().rpc('sync_my_folders', { p_kind: kind, p_folders: (folders || []).map(f => ({ id: f.id, label: f.label || '' })) });
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  async function getTrack(id) {
    const { data, error } = await getClient().from('tracks').select(TRACK_SELECT).eq('id', id).maybeSingle();
    if (error) return { track: null, error: error.message };
    return { track: (await attachHybridSections([reshapeTrack(data)]))[0], error: null };
  }

  // payload : même forme qu'un morceau de data.json (voir reshapeTrack ci-dessus pour le mapping
  // inverse). Réservé au compositeur propriétaire du morceau — la RPC elle-même vérifie
  // l'appartenance (current_composer_id(), voir 20260901150000_fix_upsert_track_null_next_options.sql)
  // et refuse toute tentative sur un morceau appartenant à quelqu'un d'autre.
  async function upsertTrack(payload) {
    const { data, error } = await getClient().rpc('upsert_track', { payload });
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  }

  // Suppression réelle en base (25/09, voir 20260925020000_delete_my_catalog_items.sql) -- appelée par publishAll()
  // pour chaque élément présent en base au chargement mais retiré depuis dans le Backstage. Idempotente côté
  // serveur. blocked = true : refus volontaire (élément déjà acheté), pas une panne -- rien n'a été effacé.
  async function deleteTrack(id) {
    const { data, error } = await getClient().rpc('delete_my_track', { p_id: id });
    if (error) return { ok: false, blocked: error.hint === 'blocked_sold', retired: false, error: error.message };
    // 'retired' : obtenu par des fans, donc retiré du catalogue mais gardé pour eux (20260927020000).
    return { ok: true, blocked: false, retired: data === 'retired', error: null };
  }

  // Combien de Projets contiennent ce morceau ou ce pack (migration 20261209050000) : sert à la question avant suppression. 0 si on ne sait pas.
  async function countProjectsUsing(kind, id) {
    try {
      const { data, error } = await getClient().rpc('my_catalog_item_projects', { p_kind: kind, p_id: id });
      return error ? 0 : (Number(data) || 0);
    } catch (e) { return 0; }
  }

  // Protéger un morceau (fichiers dans le seau privé) ou le rendre public : Edge Function set-track-protection, qui déplace
  // les fichiers puis règle tracks.protected (29/09, migration 20260929050000). Réservé au compositeur du morceau.
  async function setTrackProtected(trackId, isProtected) {
    const { data, error } = await getClient().functions.invoke('set-track-protection', { body: { trackId, protected: !!isProtected } });
    if (error) {
      let body = null;
      try { body = error.context && typeof error.context.json === 'function' ? await error.context.json() : null; } catch (e) {}
      return { ok: false, error: (body && body.error) || await window.LayerPitchAuth.describeFunctionError(error) };
    }
    return data && data.ok ? { ok: true, files: data.files, leftover: data.leftover } : { ok: false, error: (data && data.error) || 'Réponse inattendue.' };
  }

  // Copie des fichiers d'un morceau publié vers un nouvel identifiant (6/10, « copier un morceau ») : Edge Function copy-track-files,
  // copie côté serveur, refusée pour un morceau protégé.
  async function copyTrackFiles(fromTrackId, toTrackId) {
    const { data, error } = await getClient().functions.invoke('copy-track-files', { body: { fromTrackId, toTrackId } });
    if (error) {
      let body = null;
      try { body = error.context && typeof error.context.json === 'function' ? await error.context.json() : null; } catch (e) {}
      return { ok: false, error: (body && body.error && window.LayerPitchAuth.storageError(body.error)) || await window.LayerPitchAuth.describeFunctionError(error) };
    }
    return data && data.ok ? { ok: true, files: data.files } : { ok: false, error: (data && data.error) || 'Réponse inattendue.' };
  }

  window.LayerPitchTracks = { syncFolders, copyTrackFiles, setTrackProtected, listTracks, getTrack, upsertTrack, deleteTrack, countProjectsUsing, listTrackFolders, listTracksByIds };
})();
