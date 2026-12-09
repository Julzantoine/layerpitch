// api/settings.js — LayerPitch, CRUD réglages personnels + réseaux sociaux via SDK Supabase
// (Décision 2, docs/infrastructure.md)
//
// `settings`/`socials` sont personnels par compositeur depuis le 1er septembre (une ligne par
// `owner_id`, plus un singleton global — trouvé en préparant l'authentification des testeurs,
// confirmé par Jules-Antoine : ces réglages ne doivent jamais être partagés entre compositeurs).
// Lecture via filtre `owner_id` (RLS reste "public read", cohérent avec le reste du schéma — le
// site public doit rester consultable sans compte). Écriture via les RPC upsert_settings/
// upsert_socials, ownership vérifiée côté serveur comme les autres RPC upsert_*.

(function () {
  // Client Supabase partagé (api/supabase-client.js) — voir ce fichier pour le pourquoi.
  function getClient() {
    return window.LayerPitchSupabaseClient.getClient();
  }

  // ownerId obligatoire (plus de singleton global — voir en-tête de fichier).
  async function getSettings(ownerId) {
    if (!ownerId) throw new Error('getSettings() : ownerId obligatoire (réglages personnels par compositeur).');
    const { data, error } = await getClient().from('settings').select('*').eq('owner_id', ownerId).maybeSingle();
    if (error) return { settings: null, error: error.message };
    if (!data) return { settings: null, error: null };
    return {
      settings: {
        publishedAt: data.published_at,
        implementationSkills: data.implementation_skills,
        noAiCertifiedGlobal: data.no_ai_certified_global,
        customFonts: data.custom_fonts,
        waveformStyle: data.waveform_style,
        seqMapTheme: data.seq_map_theme,
        embedAllowed: data.embed_allowed || {},
        sharePreview: data.share_preview || {},
      },
      error: null,
    };
  }

  async function listSocials(ownerId) {
    if (!ownerId) throw new Error('listSocials() : ownerId obligatoire (réglages personnels par compositeur).');
    const { data, error } = await getClient().from('socials').select('*').eq('owner_id', ownerId).order('position');
    if (error) return { socials: null, error: error.message };
    return { socials: data.map(row => ({ id: row.id, platform: row.platform, url: row.url })), error: null };
  }

  // payload : { publishedAt, implementationSkills, noAiCertifiedGlobal, customFonts, waveformStyle,
  // seqMapTheme, embedAllowed, sharePreview } — même forme que la partie correspondante de data.json.
  async function upsertSettings(payload) {
    const { data, error } = await getClient().rpc('upsert_settings', { payload });
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  }

  // payload : { socials: [{id, platform, url}, ...] } — remplace la liste complète du compositeur.
  async function upsertSocials(payload) {
    const { data, error } = await getClient().rpc('upsert_socials', { payload });
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  }

  // Réserve la publication (relecture du lot 1, 9/12, migration 20261209010000) : la date en base passe de `expected` (celle du
  // chargement) à `newAt` en une seule opération, ou rien ne change si elle a bougé entre-temps. claimed = réservée ;
  // missing = fonction absente (migration pas encore appliquée) : le Backstage revient alors à l'ancienne vérification.
  async function claimPublication(expected, newAt) {
    const { data, error } = await getClient().rpc('claim_my_publication', { p_expected: expected, p_new: newAt });
    if (error) {
      const missing = error.code === 'PGRST202' || /claim_my_publication/.test(error.message || '') && /(find|exist)/i.test(error.message || '');
      return { claimed: false, missing, livePublishedAt: null, error: error.message };
    }
    return { claimed: !!(data && data.ok), missing: false, livePublishedAt: data ? data.livePublishedAt : null, error: null };
  }

  window.LayerPitchSettings = { getSettings, listSocials, upsertSettings, upsertSocials, claimPublication };
})();
