// api/packs.js — LayerPitch, CRUD packs via SDK Supabase (Décision 2, docs/infrastructure.md)
//
// Lecture directe (RLS "public read"). Écriture via la RPC upsert_pack (remplace atomiquement
// pack_tracks/pack_sfx à chaque appel — voir supabase/migrations pour le détail).

(function () {
  // Client Supabase partagé (api/supabase-client.js) — voir ce fichier pour le pourquoi.
  function getClient() {
    return window.LayerPitchSupabaseClient.getClient();
  }

  const PACK_SELECT = `*, pack_tracks(track_id, position), pack_sfx(sfx_id, position)`;

  function reshapePack(row) {
    if (!row) return null;
    const trackIds = [...(row.pack_tracks || [])].sort((a, b) => a.position - b.position).map(r => r.track_id);
    const sfxIds = [...(row.pack_sfx || [])].sort((a, b) => a.position - b.position).map(r => r.sfx_id);
    return {
      id: row.id, ownerId: row.owner_id, title: row.title, illustration: row.illustration,
      illustrationOriginalName: row.illustration_original_name, watermark: row.watermark,
      watermarkOriginalName: row.watermark_original_name, presentationFr: row.presentation_fr,
      presentationEn: row.presentation_en, buyable: row.buyable, buyUrl: row.buy_url,
      freeDownloadEnabled: row.free_download_enabled, videoTestModeEnabled: row.video_test_mode_enabled,
      bgColor: row.bg_color, textColor: row.text_color, font: row.font, trackIds, sfxIds,
      linkedAdReelId: row.linked_ad_reel_id, tags: row.tags,
      // Prix à l'unité en centimes d'euro (grille, D31) ; coût dans le catalogue abonnés (1/2/4 crédits, null = hors catalogue).
      priceEurCents: row.price_eur_cents, subscriberCredits: row.subscriber_credits,
      exampleSourceId: row.example_source_id || null, // pack d'exemple (4/11)
      catalogListed: row.catalog_listed !== false, // « Afficher dans le catalogue » (D34), vrai par défaut
    };
  }

  // opts.ownerId : voir le commentaire équivalent dans api/tracks.js (listTracks) — même correctif
  // d'isolation multi-compositeur.
  async function listPacks(opts) {
    let query = getClient().from('packs').select(PACK_SELECT);
    if (opts && opts.ownerId) query = query.eq('owner_id', opts.ownerId);
    const { data, error } = await query;
    if (error) return { packs: null, error: error.message };
    return { packs: data.map(reshapePack), error: null };
  }

  async function getPack(id) {
    const { data, error } = await getClient().from('packs').select(PACK_SELECT).eq('id', id).maybeSingle();
    if (error) return { pack: null, error: error.message };
    return { pack: reshapePack(data), error: null };
  }

  async function upsertPack(payload) {
    const { data, error } = await getClient().rpc('upsert_pack', { payload });
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  }

  // Suppression réelle en base (25/09, voir 20260925020000_delete_my_catalog_items.sql) -- appelée par publishAll()
  // pour chaque élément présent en base au chargement mais retiré depuis dans le Backstage. Idempotente côté
  // serveur. blocked = true : refus volontaire, pas une panne -- rien n'a été effacé. Deux raisons : pack déjà acheté
  // ('blocked_sold'), ou pack utilisé par un projet vidéo ('blocked_montages', audit robustesse B2, 23/11 : sa suppression
  // emportait les montages, leurs versions, l'historique d'export, les liens de relecture et les commentaires des clients).
  // detail : titres des projets vidéo concernés, renvoyés par la base.
  async function deletePack(id) {
    const { error } = await getClient().rpc('delete_my_pack', { p_id: id });
    if (error) {
      const blockedReason = error.hint === 'blocked_sold' ? 'sold' : error.hint === 'blocked_montages' ? 'montages' : null;
      return { ok: false, blocked: !!blockedReason, blockedReason, detail: error.details || '', error: error.message };
    }
    return { ok: true, blocked: false, error: null };
  }

  window.LayerPitchPacks = { listPacks, getPack, upsertPack, deletePack };
})();
