// api/demo-client.js — LayerPitch, faux serveur local du MODE TUTORIEL (layerpitch-backstage.html?tuto)
//
// Faux client Supabase qui vit uniquement dans la page (window.LayerPitchDemoClient).
// Tous les api/*.js passent par window.LayerPitchSupabaseClient.getClient() (voir api/supabase-client.js), donc ils
// marchent sans aucune modification, mais ne parlent plus à aucun serveur :
//   - compte fictif « Compositeur de démonstration », connecté d'office (aucune vraie session n'est lue ni modifiée) ;
//   - bibliothèque d'exemple vide au départ (l'apprenant dépose ses fichiers dans les leçons) ;
//   - toutes les écritures (rpc, insert, upsert…) sont acceptées puis JETÉES : rien n'est enregistré, rien n'est
//     partagé, tout est remis à zéro au prochain chargement de la page ;
//   - les fonctions serveur (envoi de fichiers, aperçus de liens, invitations…) répondent « indisponible en mode
//     tutoriel » ; les appelants affichent déjà leurs erreurs.
// Chargé par loadPostgresReadScripts() (src/backstage/13-suivi-d-usage.js) uniquement quand l'adresse contient ?tuto.

(function () {
  const DEMO_USER = { id: 'demo-user', email: 'daniel@orcman-music.example', user_metadata: {}, app_metadata: {} };
  const DEMO_SESSION = { access_token: 'demo', refresh_token: 'demo', expires_in: 86400, token_type: 'bearer', user: DEMO_USER };
  const DEMO_COMPOSER_ID = 'demo-composer';

  // Feux verts ouverts dans le tutoriel : ce dont les leçons ont besoin, plus les nouveautés ouvertes à tous, pour que le tutoriel
  // montre le même écran qu'un vrai compte (08/12). À compléter à chaque feu vert qui change l'écran.
  const DEMO_FLAGS = ['in_app_lessons', 'audio_fx', 'bulk_drop', 'alt_drag_delete', 'quick_search', 'universal_menus', 'sends_tracking', 'adreel_map', 'adreel_link_preview_block', 'help_toggle', 'charte_jour_nuit', 'nav_new_tab'];
  // Droits de la matrice : tout ce qui touche à la vente ou au compte payant reste fermé.
  const DEMO_ENTITLEMENTS_ALLOWED = ['versioning'];
  const DEMO_ENTITLEMENTS_DENIED = ['custom_address', 'private_links', 'sell_albums', 'sell_packs', 'subscriber_catalog'];

  // Sur les pages Projets (liste et espace), le compte fictif peut créer des Projets ; ailleurs (Backstage), la fonction reste fermée.
  const onProjectPage = () => !!(window.location && /\/projets?\.html$/.test(window.location.pathname));
  // Leçon « Vérifier le tracking » (25/10, ?tuto&lesson=tracking) : tableau de bord Analytics PRO déjà garni, sur sept jours (chiffres inventés, jamais envoyés nulle part).
  // Même forme que les réponses de get_my_analytics_overview / get_my_analytics_entity (voir api/analytics.js et renderAnalyticsView).
  const analyticsDemo = (() => {
    const DAY = 86400000;
    const buckets = () => { const end = new Date(); end.setHours(0, 0, 0, 0); return [6, 5, 4, 3, 2, 1, 0].map(i => new Date(end.getTime() - i * DAY).toISOString()); };
    const ENTITIES = [
      { type: 'adreel', id: 'main', name: 'Principal (main)', visits: 38, plays: 112, series: [2, 3, 4, 5, 8, 7, 9], mobile: 14, desktop: 24 },
      { type: 'adreel', id: 'music-city', name: 'Music City : pitch musical', visits: 14, plays: 57, series: [0, 0, 1, 1, 6, 3, 3], mobile: 3, desktop: 11 },
      { type: 'pack', id: 'p-cities', name: 'Music City : les quatre villes', visits: 9, plays: 31, series: [0, 1, 1, 2, 1, 2, 2], mobile: 4, desktop: 5 },
    ];
    const overview = () => ({ ok: true, tier: 'pro', locked: false, windowStart: buckets()[0], windowEnd: buckets()[6], retentionDays: 365, bucket: 'day', buckets: buckets(),
      totals: { visits: 61, plays: 200, mobileShare: 31, items: ENTITIES.length },
      series: { visits: [2, 4, 6, 8, 15, 12, 14], plays: [4, 9, 14, 20, 62, 41, 50] },
      entities: ENTITIES.map(e => ({ type: e.type, id: e.id, name: e.name, visits: e.visits, plays: e.plays, series: e.series, lastVisit: new Date(Date.now() - 3 * 3600000).toISOString() })) });
    const entity = (a) => {
      const e = ENTITIES.find(x => x.id === a.p_id) || ENTITIES[0];
      return { ok: true, tier: 'pro', entity: { type: e.type, id: e.id, name: e.name }, bucket: 'day', buckets: buckets(),
        totals: { visits: e.visits, plays: e.plays, mobile: e.mobile, desktop: e.desktop, unknownDevice: 0 },
        series: { visits: e.series, plays: e.series.map(v => v * 3) },
        tracks: [['Jazz Hi Lay. Add.', 0.46, 0.74, 0.08], ['Jazz Hi-Lo Vert. Branch.', 0.27, 0.58, 0.19], ['Jazz Hi Seq. Branch.', 0.17, 0.64, 0.12], ['Jazz Lo Vert. Rand.', 0.10, 0.4, 0.3]]
          .map(([title, share, end, skip]) => { const plays = Math.round(e.plays * share); return { title, plays, reachedEnd: Math.round(plays * end), skipped: Math.round(plays * skip), completable: plays, avgSeconds: Math.round(30 + 90 * end) }; }),
        interactions: [{ name: 'voice_volume_change', count: 18 }, { name: 'seq_branch_select', count: 11 }, { name: 'pool_refresh', count: 7 }],
        fxButtons: [],
        recentSessions: [3, 26, 50].map((h, i) => ({ openedAt: new Date(Date.now() - h * 3600000).toISOString(), device: i === 1 ? 'Mobile' : 'Ordinateur', plays: [6, 2, 9][i] })) };
    };
    return { overview, entity };
  })();
  const demoOfficialTakes = {};
  const demoSends = () => {
    const ago = days => new Date(Date.now() - days * 86400000).toISOString();
    const send = (id, studio, person, over) => Object.assign({ id, code: id, adReelId: 'music-city', adReelLabel: 'Music City : pitch musical', adReelExists: true, studio, person, note: '', status: 'sent', followedUpAt: null, listened: false, visits: 0, plays: 0, firstVisitAt: null, lastVisitAt: null, trackIds: [] }, over);
    return [
      send('demo-send-1', 'Studio de Joshua', 'Joshua', { createdAt: ago(8), listened: true, visits: 3, plays: 9, firstVisitAt: ago(7), lastVisitAt: ago(6) }),
      send('demo-send-2', 'Pixel Harbor', 'Nina', { createdAt: ago(12) }),
      send('demo-send-3', 'Studio Boréal', 'Sam', { createdAt: ago(30), status: 'signed', listened: true, visits: 5, plays: 14, firstVisitAt: ago(29), lastVisitAt: ago(20) }),
    ];
  };
  const RPC_ANSWERS = {
    // Page « Mon compte » du compte fictif (annuaire des compositeurs : visible d'office, mots-clés d'exemple).
    get_my_notification_prefs: () => [{ email_announcements: true, lang: 'fr' }],
    get_my_directory: () => ({ optIn: true, keywords: ['Jazz', 'Adaptive Music', 'RPG'], photo: null }),
    directory_status: () => ({ open: true }),
    directory_tag_list: () => [{ id: 1, label: 'RPG', aliases: [], uses: 1 }, { id: 2, label: 'Jazz', aliases: [], uses: 1 }, { id: 3, label: 'Adaptive Music', aliases: ['Musique adaptative', 'Musique interactive'], uses: 1 }],
    set_ad_reel_access: a => ({ mode: a.p_mode, token: a.p_mode === 'magic' ? 'tutoriel-lien-magique' : null }), // accès privé simulé (leçon « Diffuser »)
    // Version officielle d'un morceau d'album (leçon « Créer un album », 26/10) : gardée en mémoire le temps de la page, pour que « Écouter »
    // rejoue la version que l'apprenant vient de valider. Rien n'est enregistré.
    set_album_track_default_settings: a => { demoOfficialTakes[a.p_album_id + '|' + a.p_track_id] = a.p_settings; return null; },
    list_album_rights: () => lessonParam() === 'album' ? { declaration: 'sole', ackAt: null, settled: false, sellerShareBps: 10000, holders: [] } : null,
    // Leçon « Vérifier le tracking » : trois envois inventés (un à relancer sans écoute, un écouté sans réponse, un signé).
    list_my_adreel_sends: () => lessonParam() === 'tracking' ? { tier: 'pro', detailed: true, sends: demoSends() } : { tier: 'pro', detailed: true, sends: [] },
    get_my_analytics_overview: (a) => lessonParam() === 'tracking' ? analyticsDemo.overview(a) : null,
    get_my_analytics_entity: (a) => lessonParam() === 'tracking' ? analyticsDemo.entity(a) : null,
    is_admin: () => false,
    my_feature_flags: () => DEMO_FLAGS.concat(onProjectPage() || /^pj-/.test(lessonParam() || '') ? ['projects'] : [], (lessonParam() === 'adreel' || lessonParam() === 'upload' || isVersioning()) ? ['video_upload', 'versioning'] : [], ['hybrid', 'hybrid-seq'].includes(lessonParam()) ? ['hybrid_sequential'] : []).map(key => ({ key, allowed: true })),
    my_entitlements: () => DEMO_ENTITLEMENTS_ALLOWED.concat(['album', 'upload'].includes(lessonParam()) ? ['sell_albums'] : [], lessonParam() === 'share' ? ['custom_address', 'private_links'] : [], onProjectPage() ? ['projects'] : [], isVersioning() ? ['test_in_game', 'no_watermark'] : []).map(f => ({ feature: f, allowed: true, amount: f === 'projects' ? 5 : null, level: (f === 'versioning' && (lessonParam() === 'adreel' || lessonParam() === 'upload' || isVersioning())) || f === 'test_in_game' ? 'saved' : 'pro', plan: 'pro', source: 'demo' }))
      .concat(DEMO_ENTITLEMENTS_DENIED.filter(f => !((['album', 'upload'].includes(lessonParam()) && f === 'sell_albums') || (lessonParam() === 'share' && (f === 'custom_address' || f === 'private_links')))).map(f => ({ feature: f, allowed: false, amount: null, level: null, plan: 'pro', source: 'demo' }))),
    get_trial_status: () => [{ plan: 'pro', trial_ends_at: null, real_plan: 'pro', preview_active: false }],
    my_billing: () => ({}),
    my_admin_preview: () => null,
    ensure_composer_profile: () => DEMO_COMPOSER_ID,
    my_studio: () => null,
    // Vidéos « envoyées » pendant la leçon d'envoi de fichiers (envoi simulé, gardé en mémoire le temps de la page) + montage d'exemple de « Music City ».
    list_my_videos: () => ({ videos: (mcMontageShown() ? MC_VIDEOS.map(v => ({ id: v.id, title: v.title, base: TUTO_BASE, file: v.file, originalName: v.file, sizeBytes: 0, durationSec: 30 })) : []).concat(UPLOADED_VIDEOS),
      interrupted: [], quotaGb: null, usedBytes: 0 }),
    upsert_video: a => { const p = (a && a.payload) || {}; UPLOADED_VIDEOS.push({ id: p.id, title: p.title, base: p.base, file: p.file, originalName: p.originalName, kind: 'upload', sizeBytes: p.sizeBytes || 0, durationSeconds: p.durationSeconds || 0, durationSec: p.durationSeconds || 0, updatedAt: new Date().toISOString() }); return null; },
    list_my_video_captures: a => (mcMontageShown() ? [MC_CAPTURE] : [...CAPTURES.values()].filter(c => !a || !a.p_pack_id || c.packId === a.p_pack_id)),
    // Musique 1 = l'export direct du montage (MC_CAPTURE.lastExportVideoId) ; musique 2 = une version vidéo du montage.
    list_video_capture_versions: a => (mcMontageShown() ? [{ id: 'ver-2', captureId: MC_CAPTURE.id, title: MC_VIDEOS[1].versionTitle, lastExportVideoId: MC_VIDEOS[1].id }] : [...VERSIONS.values()].filter(v => a && v.captureId === a.p_capture_id)),
    account_deletion_status: () => null,
    my_assistant_status: () => ({ open: false }),
    // Leçon « Versioning vidéo » (atelier vidéo, atelier.html?tuto&lesson=versioning) : montages et versions gardés EN MÉMOIRE (perdus
    // au rechargement), le compte fictif est le compositeur du pack d'exemple.
    resolve_composer_handle: () => DEMO_COMPOSER_ID,
    team_owns_pack: () => false,
    save_video_capture: a => { CAPTURES.set(a.p_id, { id: a.p_id, packId: a.p_pack_id, title: a.p_title || '', videoFilename: a.p_video_filename || null, events: a.p_events || [], laneOverrides: a.p_lane_overrides || {}, collapsedGroups: a.p_collapsed_groups || {}, markers: (a.p_markers || []).map(m => Object.assign({}, m)), lastExportVideoId: null, baseVideoId: null, createdAt: (CAPTURES.get(a.p_id) || {}).createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() }); return { ok: true, id: a.p_id, updatedAt: new Date().toISOString() }; },
    get_video_capture: a => CAPTURES.get(a.p_id) || (a.p_id === 'cap-dernier-etage-debut' ? DEBUT_CAPTURE : null),
    delete_video_capture: a => { CAPTURES.delete(a.p_id); return null; },
    save_video_capture_version: a => { VERSIONS.set(a.p_id, { id: a.p_id, captureId: a.p_capture_id, title: a.p_title || '', substitutions: a.p_substitutions || {}, lastExportVideoId: null, createdAt: (VERSIONS.get(a.p_id) || {}).createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() }); return { ok: true, id: a.p_id }; },
    delete_video_capture_version: a => { VERSIONS.delete(a.p_id); return null; },
    set_video_capture_export: () => ({ removed: [] }),
    set_video_capture_version_export: () => ({ removed: [] }),
    video_capture_base: () => null,
    // Lecteur à versions (AdReel, espace Projet) : le montage de « Music City », deux exports complets (musique 1, musique 2).
    // Espace Projet, leçon « Annoter » (18/11) : le vrai montage « Short SIW Test #1 » du projet de démo « Dernier Étage » (vidéo muette + deux sons, adresses publiques
    // de media.layerpitch.com), recopié tel que le rend get_public_video_montage.
    get_public_video_montage: a => (a.p_capture_id === 'cap-dernier-etage' ? DEMO_MONTAGE_DERNIER_ETAGE : a.p_capture_id === MC_CAPTURE.id ? { id: MC_CAPTURE.id, title: MC_CAPTURE.title, baseUrl: null, versions: [
      { key: 'original', title: null, url: TUTO_BASE + MC_VIDEOS[0].file, kind: 'video', cues: [] },
      { key: 'ver-2', title: MC_VIDEOS[1].versionTitle, url: TUTO_BASE + MC_VIDEOS[1].file, kind: 'video', cues: [] }] } : null),
    list_video_export_history: () => [],
  };
  const CAPTURES = new Map(), VERSIONS = new Map(), UPLOADED_VIDEOS = [];
  const isVersioning = () => ['versioning', 'versioning-adreel', 'versioning-pas'].includes(lessonParam()); // 05/11 : la partie AdReel est sa propre leçon
  const onAtelierPage = () => !!(window.location && /\/atelier\.html$/.test(window.location.pathname));
  // Montage d'exemple de « Music City » déjà publié en deux musiques : leçon AdReel, et partie « bloc vidéo » de la leçon Versioning (Backstage).
  // Dans l'atelier, la leçon Versioning part de zéro (montages gardés en mémoire ci-dessus).
  const mcMontageShown = () => lessonParam() === 'adreel' || (isVersioning() && !onAtelierPage());
  // Lignes lues « en direct » sur une table (select().maybeSingle()). Toute autre table : liste vide / null.
  const TABLE_ROWS = {
    composer_profiles: { id: DEMO_COMPOSER_ID, handle: 'demo' },
    profiles: { onboarding_completed: true },
  };

  const TUTO_BASE = 'https://media.layerpitch.com/tuto/';
  // Leçons Sfx et événements d'effets (?tuto&lesson=sfx / events) : le morceau « Jazz Lo Static » (statique, boucle quantifiée de la mesure 1 temps 3 à la fin de la mesure 9) déjà dans la
  // bibliothèque, pour y ajouter les Sfx créés pendant la leçon. Fichier dans media.layerpitch.com/tuto/Jazz Lo/.
  const DEMO_TRACK_JAZZ_SFX = { id: 't-jazz-lo', owner_id: 'demo-composer', folder_id: null, title: 'Jazz Lo Static', description: '', mode: 'static', loopable: true, loop_engine: 'quantized',
    bpm: 110, beats_per_bar: 4, loop_in_beat: 2, loop_out_beat: 34, duration: 20.48, base: TUTO_BASE + 'Jazz%20Lo/', layers: [{ label: 'Jazz Lo', file: 'Jazz Lo_2bts Intro_8M_110bpm.wav', originalFileName: 'Jazz Lo_2bts Intro_8M_110bpm.wav', gain: 1, duration: 20.48 }],
    intro: null, outro: null, loops: null, sections: null, segment_slots: [], track_sfx: [], tags: [], fx: null, fx_triggers: [], fx_sliders: [], protected: false, retired_at: null };
  // Les trois Sfx de la leçon Sfx, déjà dans la bibliothèque et dans le morceau pendant la leçon « événements d'effets » (22/10) : on les déclenche par-dessus
  // l'ambiance « groupe dans un coin » pour un vrai bar. Réglages relevés dans le Backstage de Jules-Antoine ; fichiers dans media.layerpitch.com/tuto/SFX/.
  const SFX_BASE = TUTO_BASE + 'SFX/';
  const sfxRow = (id, title, files, spatial) => ({ id, owner_id: 'demo-composer', folder_id: null, title, description_fr: '', description_en: '', rr_mode: 'random', duck_main_track: false,
    base: SFX_BASE, alternatives: files.map(f => ({ file: f, label: f.replace(/\.wav$/, ''), originalFileName: f })), spatial, tag: '', retired_at: null, protected: false });
  const SFX_SPACE = (x, y, mode, points, binaural, durationSec) => ({ x, y, room: 'room', enabled: true, binaural, path: { loop: 'loop', mode, points, durationSec: durationSec || null } });
  const DEMO_SFX = [
    sfxRow('sfx-glacons', 'Glaçons', ['Glaçons 1.wav', 'Glaçons 2.wav', 'Glaçons 3.wav'], SFX_SPACE(1.4, -0.5, 'steps', [{ x: 1.4, y: -0.5 }, { x: -1.4, y: -0.5 }, { x: 1.2, y: 0.7 }, { x: -1, y: 1.4 }, { x: -2, y: -0.1 }, { x: -0.5, y: -1.6 }], false)),
    sfxRow('sfx-verre', 'Se Remplir un Verre', ['Verre 1.wav', 'Verre 2.wav'], SFX_SPACE(1.4, 0.6, 'steps', [{ x: 1.4, y: 0.6 }, { x: -1.4, y: 0.6 }, { x: 1.1, y: -0.7 }, { x: 0.3, y: -1.7 }, { x: -1.9, y: -1.4 }], true)),
    sfxRow('sfx-bar', 'Se balader dans le Bar', ['Ambiance Bar.wav'], SFX_SPACE(1.5, 0.4, 'glide', [{ x: 1.5, y: 0.4 }, { x: -1.7, y: 1.3 }, { x: -1.9, y: -1.2 }, { x: 1.9, y: -1.4 }, { x: 2, y: 1.4 }, { x: -0.9, y: 0.3 }], true, 20)),
  ];
  // Morceaux INTERACTIFS de la série AdReels (25/10) : quatre morceaux de la série « Jazz Hi/Lo » de Jules-Antoine (110 bpm), lignes copiées de sa base (lecture seule) ;
  // fichiers déjà publics dans media.layerpitch.com/audio/<id>/. Couches additives, embranchement vertical, séquentiel à embranchement, aléatoire.
  const DEMO_TRACKS_JAZZ = [{"id":"bmvidtfhvfa5tt","folder_id":null,"title":"Jazz Hi Lay. Add.","description":"","mode":"vertical","loopable":false,"implementation_note":"","no_ai_override":null,"loop_engine":"quantized","bpm":"110","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"2","loop_out_beat":"34","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"21.96","base":"https://media.layerpitch.com/audio/bmvidtfhvfa5tt/","randomize_sections":false,"layers":[{"fx":null,"file":"0-jazz-cb-only-2bts-intro.ogg","gain":1,"label":"Jazz + CB Only 2bts intro","duration":18.99,"localUrl":null,"originalFileName":null},{"fx":null,"file":"1-jazz-drum-only-2bts-intro.ogg","gain":1,"label":"Jazz + Drum Only 2bts intro","duration":21.96,"localUrl":null,"originalFileName":null},{"fx":null,"file":"2-jazz-kb-only-2bts-intro.ogg","gain":1,"label":"Jazz + KB Only 2bts intro","duration":20.48,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-10-21T18:53:33.878Z","updated_at":"2026-10-22T11:40:52.992Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},{"id":"bmvidp6unbjfkq","folder_id":null,"title":"Jazz Hi-Lo Vert. Branch.","description":"","mode":"embranchement-vertical","loopable":false,"implementation_note":"","no_ai_override":null,"loop_engine":"simple","bpm":"110","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"0","loop_out_beat":"16","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"0","base":"https://media.layerpitch.com/audio/bmvidp6unbjfkq/","randomize_sections":false,"layers":[],"intro":null,"outro":null,"loops":[{"fx":null,"id":"bmvj7jern3kvzu","bpm":110,"bars":9,"file":"loop0-jazz-lo.ogg","gain":1,"label":"Jazz Lo","cutStyle":"fade","duration":21.96,"isDetour":false,"localUrl":null,"fxActions":null,"isInitial":true,"detourMode":"once","loopInBeat":4,"transition":null,"beatsPerBar":4,"loopOutBeat":36,"autoReturnUnit":"bars","startTrackBeat":0,"switchQuantize":"bar","autoReturnValue":4,"customCutFadeSec":null,"autoReturnEnabled":false,"endLoopButtonLabel":""},{"fx":null,"id":"bmvj7j4g4fcldu","bpm":null,"bars":9,"file":"loop1-jazz-hi.ogg","gain":1,"label":"Jazz Hi","cutStyle":"fade","duration":21.96,"isDetour":false,"localUrl":null,"fxActions":null,"isInitial":false,"detourMode":"once","loopInBeat":4,"transition":null,"beatsPerBar":4,"loopOutBeat":36,"autoReturnUnit":"bars","startTrackBeat":0,"switchQuantize":"beat","autoReturnValue":4,"customCutFadeSec":null,"autoReturnEnabled":false,"endLoopButtonLabel":""}],"sections":[],"created_at":"2026-10-21T18:53:33.924Z","updated_at":"2026-10-22T11:40:53.608Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},{"id":"bmvidx6a4320my","folder_id":null,"title":"Jazz Hi Seq. Branch.","description":"","mode":"sequential","loopable":false,"implementation_note":"","no_ai_override":null,"loop_engine":"simple","bpm":"110","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"0","loop_out_beat":"16","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"13.03","base":"https://media.layerpitch.com/audio/bmvidx6a4320my/","randomize_sections":false,"layers":[],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-10-21T18:53:34.060Z","updated_at":"2026-10-22T11:40:52.702Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[{"id":"bmvidx6a49ygkq","track_id":"bmvidx6a4320my","label":"Jazz City","avoid_immediate_repeat":true,"references_slot_id":null,"repeat_count":1,"quantization":"beat","cut_style":"custom","description_fr":"","description_en":"","alternatives":[{"bars":4,"file":"slot1-0-jazz-city.ogg","gain":1,"label":"Jazz City","localUrl":null,"volumeDb":0,"originalFileName":"Jazz City_4M_110bpm.wav"},{"bars":4,"file":"slot0-1-alt.ogg","gain":1,"label":"","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Hi Jazz City.2_4M_110bpm.wav"}],"position":0,"created_at":"2026-10-22T11:40:52.702Z","bpm":"110","beats_per_bar":null,"custom_cut_fade_sec":"2","fx":null,"segment_slot_transitions":[{"id":"e79380bf-1149-4aa6-9461-52c6c49baab2","from_slot_id":"bmvidx6a49ygkq","target_slot_id":"bmvjdomcybkydn","label":"","transition":{"fx":null,"bars":1,"file":"slot0-branch0-transition-trans-rock-city-1m.ogg","gain":1,"label":"Trans Rock City 1M","localUrl":null,"durationUnit":"bars","descriptionEn":"","descriptionFr":"","originalFileName":"Jazz Hi_Trans Rock City_1M.wav"},"position":0,"fx_actions":null}]},{"id":"bmvjdomcybkydn","track_id":"bmvidx6a4320my","label":"Rock City","avoid_immediate_repeat":true,"references_slot_id":null,"repeat_count":1,"quantization":"bar","cut_style":"fade","description_fr":"","description_en":"","alternatives":[{"bars":4,"file":"slot1-0-jazz-hi-rock-city.ogg","gain":1,"label":"Jazz Hi Rock City","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Hi_Rock City_4M_110bpm.wav"}],"position":1,"created_at":"2026-10-22T11:40:52.702Z","bpm":"110","beats_per_bar":null,"custom_cut_fade_sec":null,"fx":null,"segment_slot_transitions":[{"id":"1d3b012c-36b9-4ea7-8250-ca38d13be176","from_slot_id":"bmvjdomcybkydn","target_slot_id":"bmvidx6a4p6cyh","label":"","transition":{"fx":null,"bars":1,"file":"slot1-branch0-transition-transition.ogg","gain":1,"label":"","localUrl":null,"durationUnit":"bars","descriptionEn":"","descriptionFr":"","originalFileName":"Jazz Hi_Trans Disco City_1M.wav"},"position":0,"fx_actions":null},{"id":"72d82bb5-c905-46e0-96cf-9f96ca840edb","from_slot_id":"bmvjdomcybkydn","target_slot_id":"bmvidx6a49ygkq","label":"","transition":{"fx":null,"bpm":110,"bars":1,"file":"slot1-branch1-transition-jazz-hi-trans-jazz-city-1m.ogg","gain":1,"label":"Jazz Hi Trans Jazz City 1M","localUrl":null,"durationUnit":"bars","descriptionEn":"","descriptionFr":"","originalFileName":"Jazz Hi_Trans Jazz City_1M.wav"},"position":1,"fx_actions":null},{"id":"79ba74d3-2ada-4f94-8335-9c0efde1eb88","from_slot_id":"bmvjdomcybkydn","target_slot_id":"bmvidx6a4hg0us","label":"","transition":{"fx":null,"bpm":110,"bars":1,"file":"slot1-branch2-transition-transition.ogg","gain":1,"label":"","localUrl":null,"durationUnit":"bars","descriptionEn":"","descriptionFr":"","originalFileName":"Jazz Hi_Trans Synth City_1M.wav"},"position":2,"fx_actions":null}]},{"id":"bmvidx6a4p6cyh","track_id":"bmvidx6a4320my","label":"Disco City","avoid_immediate_repeat":true,"references_slot_id":null,"repeat_count":1,"quantization":"beat","cut_style":"custom","description_fr":"","description_en":"","alternatives":[{"bars":4,"file":"slot0-0-disco-city.ogg","gain":1,"label":"Disco City","localUrl":null,"volumeDb":0,"originalFileName":"Disco City_4M_110bpm.wav"}],"position":2,"created_at":"2026-10-22T11:40:52.702Z","bpm":"110","beats_per_bar":null,"custom_cut_fade_sec":"0.6","fx":null,"segment_slot_transitions":[{"id":"273b417d-e35c-4ebb-9c64-7e2ac686d88d","from_slot_id":"bmvidx6a4p6cyh","target_slot_id":"bmvjdomcybkydn","label":"","transition":{"fx":null,"bpm":110,"bars":1,"file":"slot2-branch0-transition-jazz-hi-trans-rock-city-1m.ogg","gain":1,"label":"Jazz Hi Trans Rock City 1M","localUrl":null,"durationUnit":"bars","descriptionEn":"","descriptionFr":"","originalFileName":"Jazz Hi_Trans Rock City_1M.wav"},"position":0,"fx_actions":null}]},{"id":"bmvidx6a4hg0us","track_id":"bmvidx6a4320my","label":"Synth city","avoid_immediate_repeat":true,"references_slot_id":null,"repeat_count":1,"quantization":"beat","cut_style":"custom","description_fr":"","description_en":"","alternatives":[{"bars":4,"file":"slot2-0-synth-city.ogg","gain":1,"label":"Synth city","localUrl":null,"volumeDb":0,"originalFileName":"Synth city_4M_110bpm.wav"}],"position":3,"created_at":"2026-10-22T11:40:52.702Z","bpm":"110","beats_per_bar":null,"custom_cut_fade_sec":"2","fx":null,"segment_slot_transitions":[{"id":"c07858ef-ecd0-4b49-8772-bd5a42c53e37","from_slot_id":"bmvidx6a4hg0us","target_slot_id":"bmvjdomcybkydn","label":"","transition":{"fx":null,"bpm":110,"bars":1,"file":"slot3-branch0-transition-jazz-hi-trans-rock-city-1m.ogg","gain":1,"label":"Jazz Hi Trans Rock City 1M","localUrl":null,"durationUnit":"bars","descriptionEn":"","descriptionFr":"","originalFileName":"Jazz Hi_Trans Rock City_1M.wav"},"position":0,"fx_actions":null}]}],"track_sfx":[]},{"id":"bmvin15j2vxt4p","folder_id":null,"title":"Jazz Lo Vert. Rand.","description":"","mode":"vertical-random","loopable":false,"implementation_note":"","no_ai_override":null,"loop_engine":"simple","bpm":"120","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"0","loop_out_beat":"16","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"20.48","base":"https://media.layerpitch.com/audio/bmvin15j2vxt4p/","randomize_sections":false,"layers":[],"intro":{"fx":null,"bpm":null,"bars":1,"file":"intro-intro.ogg","gain":1,"label":"Intro","localUrl":null,"timingOwn":true,"beatsPerBar":2,"descriptionEn":"","descriptionFr":"","originalFileName":null},"outro":null,"loops":[],"sections":[{"id":"bmvin15j26mmem","bpm":110,"label":"","pools":[{"fx":null,"id":"bmvin15j59c5sw","label":"Jazz Lo KB","alternatives":[{"file":"section0-pool0-0-jazz-lo-kb-carry-on.ogg","gain":1,"label":"Jazz Lo KB Carry On","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo KB_Carry On_4M_110bpm.wav"},{"file":"section0-pool0-1-jazz-lo-kb-fluid-chords.ogg","gain":1,"label":"Jazz Lo KB Fluid Chords","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo KB_Fluid Chords_4M_110bpm.wav"},{"file":"section0-pool0-2-jazz-lo-kb-journey-s-end.ogg","gain":1,"label":"Jazz Lo KB Journey's End","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo KB_Journey's End_4M_110bpm.wav"},{"file":"section0-pool0-3-jazz-lo-kb-perpetual-sunrise.ogg","gain":1,"label":"Jazz Lo KB Perpetual Sunrise","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo KB_Perpetual Sunrise_4M_110bpm.wav"},{"file":"section0-pool0-4-jazz-lo-kb-simply-said.ogg","gain":1,"label":"Jazz Lo KB Simply Said","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo KB_Simply Said_4M_110bpm.wav"},{"file":"section0-pool0-5-jazz-lo-kb-the-feels.ogg","gain":1,"label":"Jazz Lo KB The Feels","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo KB_The Feels_4M_110bpm.wav"},{"file":null,"gain":1,"label":"Silence","localUrl":null,"volumeDb":0,"originalFileName":null}],"referencesPoolId":null,"avoidImmediateRepeat":true},{"fx":null,"id":"bmvin15j6xxt5u","label":"Jazz Lo DM","alternatives":[{"file":"section0-pool1-0-jazz-lo-dm-dirtroad-1.ogg","gain":1,"label":"Jazz Lo DM DirtRoad 1","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo DM_DirtRoad 1_4M_110bpm.wav"},{"file":"section0-pool1-1-jazz-lo-dm-dirtroad-2.ogg","gain":1,"label":"Jazz Lo DM DirtRoad 2","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo DM_DirtRoad 2_4M_110bpm.wav"},{"file":"section0-pool1-2-jazz-lo-dm-dirtroad-3.ogg","gain":1,"label":"Jazz Lo DM DirtRoad 3","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo DM_DirtRoad 3_4M_110bpm.wav"}],"referencesPoolId":null,"avoidImmediateRepeat":true},{"fx":{"compressor":{"ratio":4,"makeup":2,"threshold":-30}},"id":"bmvin15j6z8zu7","label":"Jazz Lo BS","alternatives":[{"file":"section0-pool2-0-jazz-lo-bs-dirty-south-blender.ogg","gain":1,"label":"Jazz Lo BS Dirty South Blender","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo BS_Dirty South Blender_4M_110bpm.wav"},{"file":"section0-pool2-1-jazz-lo-bs-fog-machine.ogg","gain":1,"label":"Jazz Lo BS Fog Machine","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo BS_Fog Machine_4M_110bpm.wav"},{"file":"section0-pool2-2-jazz-lo-bs-stories-told.ogg","gain":1,"label":"Jazz Lo BS Stories Told","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo BS_Stories Told_4M_110bpm.wav"},{"file":"section0-pool2-3-jazz-lo-bs-straight-up.ogg","gain":1,"label":"Jazz Lo BS Straight Up","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo BS_Straight Up_4M_110bpm.wav"},{"file":"section0-pool2-4-jazz-lo-bs-sweet-summer.ogg","gain":1,"label":"Jazz Lo BS Sweet Summer","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo BS_Sweet Summer_4M_110bpm.wav"},{"file":"section0-pool2-5-jazz-lo-bs-walking-strong.ogg","gain":1,"label":"Jazz Lo BS Walking Strong","localUrl":null,"volumeDb":0,"originalFileName":"Jazz Lo BS_Walking Strong_4M_110bpm.wav"}],"referencesPoolId":null,"avoidImmediateRepeat":true}],"duration":8.73,"maxLoops":null,"loopInBeat":0,"beatsPerBar":4,"loopOutBeat":16,"startTrackBeat":0,"referencesSectionId":null}],"created_at":"2026-10-21T21:44:13.358Z","updated_at":"2026-10-22T11:40:54.187Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]}];
  // Leçons « Hybride à sections » et « Hybride à embranchement » (02/11, ?tuto&lesson=hybrid-seq / hybrid) : les deux morceaux statiques que « A little walk in Music City » de Jules-Antoine utilise en plus des quatre
  // ci-dessus (lignes copiées de sa base en lecture seule, fichiers publics sous media.layerpitch.com/audio/<id>/). Ses Sfx ne sont pas repris (track_sfx vide) ;
  // les événements d'effets de « Jazz Lo Static +FX » ne visent que le morceau, ils restent.
  const DEMO_TRACKS_HYBRID = DEMO_TRACKS_JAZZ.concat([{"id":"bmvilh6aprhhug","folder_id":null,"title":"Jazz Hi Static","description":"","mode":"static","loopable":true,"implementation_note":"","no_ai_override":null,"loop_engine":"quantized","bpm":"110","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"2","loop_out_beat":"34","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"21.96","base":"https://media.layerpitch.com/audio/bmvilh6aprhhug/","randomize_sections":false,"layers":[{"fx":null,"file":"0-jazz-hi-2bts-intro.ogg","gain":1,"label":"Jazz Hi 2bts Intro","duration":21.96,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-10-21T21:00:54.235Z","updated_at":"2026-11-02T11:18:32.420Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},{"id":"bmvjfdonbsfnkd","folder_id":null,"title":"Jazz Lo Static +FX","description":"","mode":"static","loopable":true,"implementation_note":"","no_ai_override":null,"loop_engine":"quantized","bpm":"110","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"2","loop_out_beat":"34","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"20.48","base":"https://media.layerpitch.com/audio/bmvjfdonbsfnkd/","randomize_sections":false,"layers":[{"fx":null,"file":"0-jazz-lo-2bts-intro.ogg","gain":1,"label":"Jazz Lo 2bts Intro","duration":20.48,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-10-22T10:56:54.831Z","updated_at":"2026-11-02T11:18:31.334Z","owner_id":"demo-composer","fx":null,"fx_triggers":[{"fx":{"lowcut":{"slope":24,"frequency":80},"reverb":{"wet":0.3,"decay":1.3},"volume":{"db":-8},"highcut":{"slope":24,"frequency":5000}},"id":"bmvjfdy9482wan","label":"La musique vient d'un groupe qui joue dans un coin","target":{"type":"track"},"fadeSec":null,"visible":true,"relations":null,"fadeOutSec":null,"showEffects":true},{"fx":{"lowcut":{"slope":24,"frequency":500},"volume":{"db":-18},"highcut":{"slope":24,"frequency":1500}},"id":"bmvjffs3mq4f6w","label":"La musique vient d'une radio","target":{"type":"track"},"fadeSec":null,"visible":true,"relations":null,"fadeOutSec":null,"showEffects":true}],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]}]);
  // Projet fictif « Music City » (02/11, remplace « Alone in the Barque ») : la musique du pack du compositeur fictif (pages Projets, leçon
  // « La musique du projet ») et de l'atelier (leçon « Versioning vidéo »). La vidéo a deux passages : la rue (un statique, Jazz Lo Static ->
  // Jazz Hi Static en version 2) et le club (couches additives, Jazz Hi Lay. Add. -> Jazz Lo Lay. Add. en version 2 : même mode, 3 couches
  // chacun), avec le Sfx « Glaçons » au bar. « Jazz Lo Lay. Add. » (02/11) : ligne copiée de sa base en lecture seule, mêmes réglages que
  // « Jazz Hi Lay. Add. », fichiers publics sous media.layerpitch.com/audio/<id>/.
  const DEMO_TRACK_JAZZ_LO_ADD = {"id":"bmvzpxrmghud9j","folder_id":null,"title":"Jazz Lo Lay. Add.","description":"","mode":"vertical","loopable":false,"implementation_note":"","no_ai_override":null,"loop_engine":"quantized","bpm":"110","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"2","loop_out_beat":"34","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"20.48","base":"https://media.layerpitch.com/audio/bmvzpxrmghud9j/","randomize_sections":false,"layers":[{"fx":null,"file":"0-jazz-lo-cb-only-2bts-intro.ogg","gain":1,"label":"Jazz Lo CB Only 2bts intro","duration":18.99,"localUrl":null,"originalFileName":"Jazz Lo_CB Only_2bts intro_8M_110bpm.wav"},{"fx":null,"file":"1-jazz-lo-drum-only-2bts-intro.ogg","gain":1,"label":"Jazz Lo Drum Only 2bts intro","duration":20.48,"localUrl":null,"originalFileName":"Jazz Lo_Drum Only_2bts intro_8M_110bpm.wav"},{"fx":null,"file":"2-jazz-lo-kb-only-2bts-intro.ogg","gain":1,"label":"Jazz Lo KB Only 2bts intro","duration":20.48,"localUrl":null,"originalFileName":"Jazz Lo_KB Only_2bts intro_8M_110bpm.wav"}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-11-02T20:36:28.654Z","updated_at":"2026-11-02T20:36:28.654Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]};
  // Morceaux de la carte « Music City » de Jules-Antoine (Projet réel, 02/11) : une musique par ville, « Street+Footsteps » sur les chemins
  // qui partent de Rock City et « City Birds » en ambiance de fond. Lignes copiées de la base ; leçons « la musique » et « se balader ».
  const DEMO_TRACKS_CITY_MAP = [
    {"id":"bmvill7tqkvevl","folder_id":null,"title":"Jazz Lo Static","description":"","mode":"static","loopable":true,"implementation_note":"","no_ai_override":null,"loop_engine":"quantized","bpm":110,"beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":2,"loop_out_beat":34,"start_track_beat":0,"max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":20.48,"base":"https://media.layerpitch.com/audio/bmvill7tqkvevl/","randomize_sections":false,"layers":[{"fx":null,"file":"0-jazz-lo-2bts-intro.ogg","gain":1,"label":"Jazz Lo 2bts Intro","duration":20.48,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-10-21T21:04:35.172124+00:00","updated_at":"2026-11-02T21:53:15.043721+00:00","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},
    {"id":"bmvzs0mx1ifoqg","folder_id":null,"title":"Jazz Hi Rock City 4M 110bpm","description":"","mode":"static","loopable":true,"implementation_note":"","no_ai_override":null,"loop_engine":"quantized","bpm":110,"beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":0,"loop_out_beat":16,"start_track_beat":0,"max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":13.03,"base":"https://media.layerpitch.com/audio/bmvzs0mx1ifoqg/","randomize_sections":false,"layers":[{"fx":null,"file":"0-jazz-hi-rock-city.ogg","gain":1,"label":"Jazz Hi Rock City","duration":13.03,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-11-02T21:34:22.236854+00:00","updated_at":"2026-11-02T21:53:15.719021+00:00","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},
    {"id":"bmvzrzt5b2xy8n","folder_id":null,"title":"Jazz Hi Disco City","description":"","mode":"static","loopable":true,"implementation_note":"","no_ai_override":null,"loop_engine":"simple","bpm":110,"beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":0,"loop_out_beat":16,"start_track_beat":0,"max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":8.73,"base":"https://media.layerpitch.com/audio/bmvzrzt5b2xy8n/","randomize_sections":false,"layers":[{"fx":null,"file":"0-jazz-hi-disco-city.ogg","gain":1,"label":"Jazz Hi Disco City","duration":8.73,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-11-02T21:33:39.534158+00:00","updated_at":"2026-11-02T21:53:15.552022+00:00","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},
    {"id":"bmvzs1ea70wix6","folder_id":null,"title":"Jazz Hi Synth city","description":"","mode":"static","loopable":true,"implementation_note":"","no_ai_override":null,"loop_engine":"simple","bpm":110,"beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":0,"loop_out_beat":16,"start_track_beat":0,"max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":8.73,"base":"https://media.layerpitch.com/audio/bmvzs1ea70wix6/","randomize_sections":false,"layers":[{"fx":null,"file":"0-jazz-hi-synth-city.ogg","gain":1,"label":"Jazz Hi Synth city","duration":8.73,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-11-02T21:34:48.702129+00:00","updated_at":"2026-11-02T21:53:15.95492+00:00","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},
    {"id":"bmvzsfnd1c3n9o","folder_id":null,"title":"Street+Footsteps","description":"","mode":"static","loopable":true,"implementation_note":"","no_ai_override":null,"loop_engine":"quantized","bpm":120,"beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":0,"loop_out_beat":55,"start_track_beat":0,"max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":28.73,"base":"https://media.layerpitch.com/audio/bmvzsfnd1c3n9o/","randomize_sections":false,"layers":[{"fx":null,"file":"0-street-footsteps.ogg","gain":1,"label":"Street+Footsteps","duration":28.73,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-11-02T21:46:08.2979+00:00","updated_at":"2026-11-02T21:53:16.030422+00:00","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},
    {"id":"bmvzsorsis6wyd","folder_id":null,"title":"City Birds","description":"","mode":"static","loopable":true,"implementation_note":"","no_ai_override":null,"loop_engine":"quantized","bpm":120,"beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":0,"loop_out_beat":51,"start_track_beat":0,"max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":25.89,"base":"https://media.layerpitch.com/audio/bmvzsorsis6wyd/","randomize_sections":false,"layers":[{"fx":null,"file":"0-city-birds.ogg","gain":1,"label":"City Birds","duration":25.89,"localUrl":null,"originalFileName":"City Birds.mp3"}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-11-02T21:53:16.068855+00:00","updated_at":"2026-11-02T21:53:16.068855+00:00","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},
  ];
  // Les deux morceaux à couches du club portent le Sfx « Glaçons » (04/11) : son bouton dans leur lecteur le joue PAR-DESSUS la musique et
  // la capture l'enregistre (le lancer depuis sa propre ligne de Sfx couperait le morceau en cours, sans rien enregistrer).
  const withGlacons = t => Object.assign({}, t, { track_sfx: [{ sfx_id: 'sfx-glacons', position: 0 }] });
  const DEMO_TRACKS = [DEMO_TRACK_JAZZ_SFX, DEMO_TRACKS_HYBRID.find(t => t.title === 'Jazz Hi Static'), withGlacons(DEMO_TRACKS_JAZZ.find(t => t.title === 'Jazz Hi Lay. Add.')), withGlacons(DEMO_TRACK_JAZZ_LO_ADD)];
  const DEMO_SFX_MUSIC_CITY = DEMO_SFX.filter(x => ['sfx-glacons', 'sfx-verre'].includes(x.id)); // les glaçons, puis il se sert à boire (05/11)
  // Leçon « Versioning vidéo » (05/11, demande de Jules-Antoine) : un seul morceau d'un bout à l'autre de la vidéo, « Jazz Lo Lay. Add. » pour la
  // première musique, « Jazz Hi Lay. Add. » pour la version ; l'atelier ne montre que ces deux-là (moins de lignes : la vidéo reste à l'écran).
  // 05/11 : l'ambiance de la rue (« Street+Footsteps », pluie et pas, statique) jusqu'à l'entrée dans le club, à bas volume (gain du fichier 0,3).
  const DEMO_TRACK_STREET_ATELIER = (t => Object.assign({}, t, { layers: t.layers.map(l => Object.assign({}, l, { gain: 0.3 })) }))(DEMO_TRACKS_CITY_MAP.find(t => t.title === 'Street+Footsteps'));
  const DEMO_TRACKS_ATELIER = [DEMO_TRACK_STREET_ATELIER].concat(['Jazz Lo Lay. Add.', 'Jazz Hi Lay. Add.'].map(title => Object.assign({}, DEMO_TRACKS.find(t => t.title === title), { track_sfx: DEMO_SFX_MUSIC_CITY.map((x, i) => ({ sfx_id: x.id, position: i })) })));
  // Morceaux du pack « 8 bits Comptines » de Jules-Antoine (copiés de sa base en lecture seule, fichiers publics sous media.layerpitch.com/audio/<id>/) : leçon « Vendre des assets audio » (pack, 26/10).
  const DEMO_TRACKS_8BIT = [{"id":"bmruc7dbdxf1i0","folder_id":null,"title":"Les Petits Poissons","description":"","mode":"static","loopable":false,"implementation_note":"","no_ai_override":null,"loop_engine":"simple","bpm":"120","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"0","loop_out_beat":"16","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"98.14","base":"https://media.layerpitch.com/audio/bmruc7dbdxf1i0/","randomize_sections":false,"layers":[{"fx":null,"file":"0-niveau-1.ogg","gain":0.877,"label":"Niveau 1","duration":0,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-08-31T10:53:12.519Z","updated_at":"2026-10-22T11:40:53.065Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},{"id":"bmruc9x0htabo1","folder_id":null,"title":"Doucement s'en va le jour","description":"","mode":"static","loopable":false,"implementation_note":"","no_ai_override":null,"loop_engine":"simple","bpm":"120","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"0","loop_out_beat":"16","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"108.54","base":"https://media.layerpitch.com/audio/bmruc9x0htabo1/","randomize_sections":false,"layers":[{"fx":null,"file":"0-niveau-1.ogg","gain":0.864,"label":"Niveau 1","duration":0,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-08-31T10:53:12.519Z","updated_at":"2026-10-22T11:40:53.345Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]},{"id":"bmruccnxudcuy8","folder_id":null,"title":"Dans la Forêt Lointaine","description":"","mode":"static","loopable":false,"implementation_note":"","no_ai_override":null,"loop_engine":"simple","bpm":"120","beats_per_bar":4,"loop_grid_unit":"bars","loop_in_beat":"0","loop_out_beat":"16","start_track_beat":"0","max_loops":null,"max_chain_loops":null,"normalize_volume":false,"duration":"112.82","base":"https://media.layerpitch.com/audio/bmruccnxudcuy8/","randomize_sections":false,"layers":[{"fx":null,"file":"0-niveau-1.ogg","gain":0.95,"label":"Niveau 1","duration":0,"localUrl":null,"originalFileName":null}],"intro":null,"outro":null,"loops":[],"sections":[],"created_at":"2026-08-31T10:53:12.519Z","updated_at":"2026-10-22T11:40:53.405Z","owner_id":"demo-composer","fx":null,"fx_triggers":[],"fx_sliders":[],"tags":[],"retired_at":null,"protected":false,"segment_slots":[],"track_sfx":[]}];
  // Leçon « C'est quoi un AdReel ? » (23/10, ?tuto&lesson=adreel-intro) : le Main AdReel de Daniel Orcman, DÉJÀ REMPLI (mêmes quatre villes que la leçon suivante).
  // Forme relevée dans la base réelle (voir reshapeAdReel dans api/adreels.js). Textes selon la langue de l'interface.
  const demoMainAdReel = () => {
    let en = false; try { en = localStorage.getItem('layerpitch_lang') === 'en'; } catch (e) { /* stockage indisponible : français */ }
    const T = en ? {
      title: 'Daniel Orcman', subtitle: 'Composer of interactive music for video games',
      bio: 'I write music that reacts to the player: layers that come in with the action, loops that never tire, transitions that follow the gameplay. Four interactive jazz pieces to play with, right here.',
      tracksTitle: 'Four interactive pieces', textTitle: 'My approach',
      text: 'Layers that stack up with the action, a branch that changes direction on the beat, a random draw that never repeats itself: the music adapts without ever breaking. Try it yourself in the player.',
      quote: 'Daniel understood our game in a single listen. The music follows the player like a shadow.', author: 'Joshua, creator of “Music City”', label: 'Main' ,
    } : {
      title: 'Daniel Orcman', subtitle: 'Compositeur de musique interactive pour jeux vidéo',
      bio: 'J’écris une musique qui réagit au joueur : des couches qui entrent avec l’action, des boucles qui ne lassent pas, des transitions qui suivent le gameplay. Quatre morceaux de jazz interactifs, à manipuler ici même.',
      tracksTitle: 'Quatre morceaux interactifs', textTitle: 'Ma façon de travailler',
      text: 'Des couches qui s’empilent avec l’action, un embranchement qui change de direction sur le temps, un tirage au sort qui ne se répète pas : la musique s’adapte sans jamais se casser. Essaie toi-même dans le lecteur.',
      quote: 'Daniel a compris notre jeu en une seule écoute. La musique suit le joueur comme son ombre.', author: 'Joshua, créateur de « Music City »', label: 'Principal (main)',
    };
    const withMedia = lessonParam() !== 'upload'; // leçon d'envoi de fichiers : le Main AdReel n'a ni vidéo ni photo, c'est l'apprenant qui les ajoute
    return { id: 'main', owner_id: DEMO_COMPOSER_ID, folder_id: null, label: T.label, lang: en ? 'en' : 'fr', allow_indexing: true, slug: null, access_mode: 'public',
      profile: { title: T.title, subtitle: T.subtitle, bio: T.bio, contactEmail: 'daniel@orcman-music.example', contactUrl: 'https://orcman-music.example', logo: null, photo: null, tagline: '',
        theme: { font: 'google:Space Grotesk', bgColor: '#1B1035', bgImage: null, titleColor: '#FF3EA5', contentColor: '#D9CFFF', bgImageOpacity: 1, sectionLabelColor: '#7A5FFF', separator: { visible: true, color: '#7A5FFF', thickness: 1 } }, effectivePlan: 'pro' },
      testimonials: [{ text: T.quote, author: T.author, avatar: null }],
      blocks: [{ id: 'b-header', type: 'header' }, { id: 'b-bio', type: 'bio' }, { id: 'b-tracks', type: 'tracks' }, ...(withMedia ? [{ id: 'b-video', type: 'video', videos: [{ url: 'https://youtu.be/vHJAhKIIlWc', title: 'Rescore Trailer DLC ProjectCars', source: 'url', comment: 'Halloween + Motor Racing Brutality = Pure Adrenaline', montageId: null, thumbnail: 'bmrc9ryuilymwc-thumb-0.png', defaultVersion: null, hiddenVersions: [], libraryVideoId: null }] }] : []), { id: 'b-text', type: 'text', align: 'left', title: T.textTitle, content: T.text },
        { id: 'b-testimonials', type: 'testimonials' }, { id: 'b-contact', type: 'contact' }],
      track_overrides: {}, ad_reel_tracks: DEMO_TRACKS_JAZZ.map((t, i) => ({ track_id: t.id, position: i })) };
  };
  // Autres AdReels de Daniel Orcman, pour la leçon « C'est quoi un AdReel ? » (passage « Gérer les AdReels », 26/10) : un AdReel par destinataire, chacun avec une sélection de morceaux.
  const demoOtherAdReels = () => {
    const main = demoMainAdReel();
    const make = (id, label, lang, tracks, title, subtitle) => Object.assign({}, main, { id, label, lang, slug: null,
      profile: Object.assign({}, main.profile, { title: title || main.profile.title, subtitle: subtitle || main.profile.subtitle }),
      blocks: [{ id: id + '-h', type: 'header' }, { id: id + '-b', type: 'bio' }, { id: id + '-t', type: 'tracks' }, { id: id + '-c', type: 'contact' }],
      testimonials: [], ad_reel_tracks: tracks.map((t, i) => ({ track_id: DEMO_TRACKS_JAZZ[t].id, position: i })) });
    const en = main.lang === 'en';
    return [
      make('studio-aurora', en ? 'Studio Aurora: pitch' : 'Studio Aurora : pitch musical', main.lang, [0, 1], null, en ? 'Music for “Aurora Run”' : 'Musique pour « Aurora Run »'),
      make('pixel-forge', en ? 'Pixel Forge: RPG demo' : 'Pixel Forge : démo RPG', main.lang, [2, 3], null, en ? 'Adaptive music for RPGs' : 'Musique adaptative pour RPG'),
      make('music-city', en ? 'Music City: musical pitch' : 'Music City : pitch musical', main.lang, [0, 1, 2, 3], null, en ? 'Four interactive moods for “Music City”' : 'Quatre ambiances interactives pour « Music City »'),
      make('english', 'English version', 'en', [0, 1, 2, 3], null, 'Composer of interactive music for video games'),
    ];
  };
  // AdReel de Joshua « Music City : pitch musical » TEL QU'ON LE LAISSE à la fin de la leçon « Mise en situation » : en-tête et bio repris du Main AdReel, un bloc texte, deux morceaux,
  // apparence NEUTRE (thème par défaut). Point de départ de la leçon « Apparence » (26/10).
  const demoJoshuaAdReel = () => {
    const main = demoMainAdReel(); const en = main.lang === 'en';
    return Object.assign({}, main, { id: 'music-city', label: en ? 'Music City: musical pitch' : 'Music City : pitch musical', slug: null,
      profile: Object.assign({}, main.profile, { theme: { font: 'default', bgColor: '#f6f5f3', bgImage: null, titleColor: '#262521', contentColor: '#262521', bgImageOpacity: 1, sectionLabelColor: '#516dc2' } }),
      blocks: [{ id: 'mc-h', type: 'header' }, { id: 'mc-b', type: 'bio' }, { id: 'mc-x', type: 'text', align: 'left', title: en ? 'Sound direction' : 'Direction sonore', content: en ? 'A common thread through all the cities: the same tempo, a different mood in each city.' : 'Un fil rouge entre toutes les villes : le même tempo, une ambiance différente à chaque ville.' }, { id: 'mc-t', type: 'tracks' }],
      testimonials: [], ad_reel_tracks: [0, 1].map((t, i) => ({ track_id: DEMO_TRACKS_JAZZ[t].id, position: i })) });
  };
  // Pack de la bibliothèque du compositeur fictif (leçon « La musique du projet » : on le partage au Projet).
  const DEMO_PACKS = [{ id: 'p-music-city', owner_id: 'demo-composer', title: 'Music City : le club de jazz (exemple)', illustration: null, illustration_original_name: null, watermark: null,
    watermark_original_name: null, presentation_fr: '', presentation_en: '', buyable: false, buy_url: null, free_download_enabled: false, video_test_mode_enabled: false,
    bg_color: null, text_color: null, font: null, linked_ad_reel_id: null, tags: [], price_eur_cents: null, subscriber_credits: null, catalog_listed: true,
    pack_tracks: DEMO_TRACKS.map((t, i) => ({ track_id: t.id, position: i })), pack_sfx: DEMO_SFX_MUSIC_CITY.map((x, i) => ({ sfx_id: x.id, position: i })) }];
  // Leçon « Versioning vidéo » (07/11, refaite le 14/11) : la vidéo de gameplay de « Joris » (accord de Joris), musiques de Jules-Antoine. Lignes copiées de sa base (lecture seule) ;
  // fichiers déjà publics dans media.layerpitch.com/audio/<id>/. Pack « Joris » : « Welcome to the Office Dynamic Edition Alt 1 » (musique 1, trois couches : drone/percussions, clavier,
  // boîte à musique), l'ascenseur, « Drone Urbex#1_Joris » (musique 2) ; la version les remplace par « Alt2 » (drone, percussions, effets sonores) et « Drone Urbex#2_Joris ».
  // Les pas (« Concrete Walk » / « Stone Walk », passe additive en direct) feront une leçon à part.
  const JORIS_VIDEO = 'dernier-etage-gameplay-muet.mp4';
  // Le nom « Joris » (repère de travail de Jules-Antoine) n'apparaît jamais à l'écran (08/12). Les noms de fichiers audio en ligne ne changent pas.
  const PACK_TITLE = (() => { try { return localStorage.getItem('layerpitch_lang') === 'en' ? 'Last Floor' : 'Dernier Étage'; } catch (e) { return 'Dernier Étage'; } })();
  const DEMO_TRACKS_JORIS = [{"id": "bmwb6s3d467w77", "title": "Welcome to the Office Dynamic Edition Alt 1", "description": "", "mode": "vertical", "loopable": false, "implementation_note": "", "no_ai_override": null, "loop_engine": "quantized", "bpm": "65", "beats_per_bar": 4, "loop_grid_unit": "bars", "loop_in_beat": "0", "loop_out_beat": "88", "start_track_beat": "0", "max_loops": null, "max_chain_loops": null, "normalize_volume": false, "duration": "88.62", "base": "https://media.layerpitch.com/audio/bmwb6s3d467w77/", "randomize_sections": false, "layers": [{"fx": null, "file": "0-welcome-to-the-office-1.ogg", "gain": 1, "label": "Layer 1 : Drone/Percussions", "duration": 88.62, "localUrl": null, "originalFileName": null}, {"fx": null, "file": "1-welcome-to-the-office-2.ogg", "gain": 1, "label": "Layer 2 : Clavier", "duration": 88.62, "localUrl": null, "originalFileName": null}, {"fx": null, "file": "2-welcome-to-the-office-3.ogg", "gain": 1, "label": "Layer 3 : Boite à musique", "duration": 88.62, "localUrl": null, "originalFileName": null}], "intro": null, "outro": null, "loops": [], "sections": [], "fx": null, "fx_triggers": [], "fx_sliders": [], "tags": [], "retired_at": null, "protected": false, "example_source_id": null}, {"id": "bmwf5gpcfqqjyd", "title": "Welcome to the Office Dynamic Edition Alt2", "description": "", "mode": "vertical", "loopable": false, "implementation_note": "", "no_ai_override": null, "loop_engine": "quantized", "bpm": "65", "beats_per_bar": 4, "loop_grid_unit": "bars", "loop_in_beat": "0", "loop_out_beat": "88", "start_track_beat": "0", "max_loops": null, "max_chain_loops": null, "normalize_volume": false, "duration": "88.62", "base": "https://media.layerpitch.com/audio/bmwf5gpcfqqjyd/", "randomize_sections": false, "layers": [{"fx": null, "file": "0-welcome-to-the-office-1-alt2.ogg", "gain": 1, "label": "Layer 1 : Drone", "duration": 88.62, "localUrl": null, "originalFileName": null}, {"fx": null, "file": "1-welcome-to-the-office-2-alt2.ogg", "gain": 1, "label": "Layer 2 : Percussions", "duration": 88.62, "localUrl": null, "originalFileName": null}, {"fx": null, "file": "2-welcome-to-the-office-3-alt2.ogg", "gain": 1, "label": "Layer 3 : Effets Sonores", "duration": 88.62, "localUrl": null, "originalFileName": null}], "intro": null, "outro": null, "loops": [], "sections": [], "fx": null, "fx_triggers": [], "fx_sliders": [], "tags": [], "retired_at": null, "protected": true, "example_source_id": null}, {"id": "bmw41gclr2m44q", "title": "Drone Urbex#1", "description": "", "mode": "static", "loopable": false, "implementation_note": "", "no_ai_override": null, "loop_engine": "simple", "bpm": "120", "beats_per_bar": 4, "loop_grid_unit": "bars", "loop_in_beat": "0", "loop_out_beat": "16", "start_track_beat": "0", "max_loops": null, "max_chain_loops": null, "normalize_volume": false, "duration": "412.68", "base": "https://media.layerpitch.com/audio/bmw41gclr2m44q/", "randomize_sections": false, "layers": [{"fx": null, "file": "0-drone-urbex-joris.ogg", "gain": 1, "label": "Drone Urbex", "duration": 412.68, "localUrl": null, "originalFileName": null}], "intro": null, "outro": null, "loops": [], "sections": [], "fx": null, "fx_triggers": [], "fx_sliders": [], "tags": [], "retired_at": null, "protected": false, "example_source_id": null}, {"id": "bmw3ds8idckeds", "title": "Drone Urbex#2", "description": "", "mode": "static", "loopable": true, "implementation_note": "", "no_ai_override": null, "loop_engine": "quantized", "bpm": "120", "beats_per_bar": 4, "loop_grid_unit": "bars", "loop_in_beat": "0", "loop_out_beat": "707", "start_track_beat": "0", "max_loops": null, "max_chain_loops": null, "normalize_volume": false, "duration": "369.62", "base": "https://media.layerpitch.com/audio/bmw3ds8idckeds/", "randomize_sections": false, "layers": [{"fx": null, "file": "0-drone-rencontre-joris.ogg", "gain": 1, "label": "Drone Rencontre", "duration": 369.62, "localUrl": null, "originalFileName": null}], "intro": null, "outro": null, "loops": [], "sections": [], "fx": null, "fx_triggers": [], "fx_sliders": [], "tags": [], "retired_at": null, "protected": false, "example_source_id": null}].map(t => Object.assign({}, t, { owner_id: 'demo-composer', folder_id: null, segment_slots: [], track_sfx: [], created_at: '2026-11-05T10:10:28.500Z', updated_at: '2026-11-13T20:45:19.000Z' }));
  // Carte du niveau 1 de « Dernier Étage » (18/11, projet de démo de la landing studio) : « RoomTone » est l'ambiance de fond et le son du parcours couloir -> archives.
  // Ligne copiée de la base en lecture seule. Protégé dans sa bibliothèque, mais audible partout tant qu'il est dans un pack (can_hear_track) : le lecteur
  // retombe sur le lien signé (Edge Function track-audio-url) quand l'adresse publique répond 404, comme dans le projet de démo.
  const DEMO_TRACK_ROOMTONE = Object.assign({"id": "bmwla2l74uxhxw", "title": "RoomTone", "description": "", "mode": "static", "loopable": true, "implementation_note": "", "no_ai_override": null, "loop_engine": "quantized", "bpm": 120, "beats_per_bar": 4, "loop_grid_unit": "bars", "loop_in_beat": 4, "loop_out_beat": 212, "start_track_beat": 0, "max_loops": null, "max_chain_loops": null, "normalize_volume": false, "duration": 107.86, "base": "https://media.layerpitch.com/audio/bmwla2l74uxhxw/", "randomize_sections": false, "layers": [{"fx": null, "file": "0-roomtone.ogg", "gain": 1, "label": "RoomTone", "duration": 107.86, "localUrl": null, "originalFileName": "RoomTone.wav"}], "intro": null, "outro": null, "loops": [], "sections": [], "fx": null, "fx_triggers": [], "fx_sliders": [], "tags": [], "retired_at": null, "protected": false, "example_source_id": null, "track_sfx": [], "segment_slots": []}, { owner_id: 'demo-composer', folder_id: null, created_at: '2026-11-17T22:43:00.000Z', updated_at: '2026-11-17T22:43:47.000Z' });
  const DEMO_TRACKS_LEVEL_MAP = DEMO_TRACKS_JORIS.concat([DEMO_TRACK_ROOMTONE]);
  const joSfx = s => Object.assign({}, s, { owner_id: 'demo-composer', folder_id: null, created_at: '2026-11-05T10:00:00.000Z', updated_at: '2026-11-06T20:45:17.000Z' });
  const DEMO_SFX_JORIS = [{"id": "bmw40wgx1bwy7y", "title": "Short Elevator", "description_fr": "", "description_en": "", "rr_mode": "random", "duck_main_track": false, "base": "https://media.layerpitch.com/audio/sfx-bmw40wgx1bwy7y/", "alternatives": [{"file": "0-short-elevator.ogg", "label": "Short Elevator", "localUrl": null, "originalFileName": "Short Elevator.mp3"}], "spatial": null, "tag": "", "retired_at": null, "protected": false, "example_source_id": null}].map(joSfx);
  const DEMO_PACKS_JORIS = [Object.assign({}, DEMO_PACKS[0], { id: 'p-dernier-etage', title: PACK_TITLE, video_test_mode_enabled: true,
    pack_tracks: DEMO_TRACKS_JORIS.map((t, i) => ({ track_id: t.id, position: i })), pack_sfx: DEMO_SFX_JORIS.map((x, i) => ({ sfx_id: x.id, position: i })) })];
  // Leçon « Les pas » (14/11, versioning-pas) : le montage Joris est DÉJÀ PRÊT (quatre marqueurs, « Welcome to the Office Alt 1 » en trois couches arrêtées à l'ascenseur, ascenseur, « Drone Urbex#1 »),
  // chargé d'office à l'ouverture de la vidéo (window.__lpTutoMontageId, atelier-lecons.js). On y ajoute les pas en passe additive (« Stone Walk », pack Joris), puis la version les passe en
  // « Concrete Walk » (pack « Footsteps », à ajouter). Lignes de sfx_library copiées de la base de Jules-Antoine (lecture seule, 14/11), audio public media.layerpitch.com/audio/sfx-<id>/.
  const sfxPas = (id, title, slug, n) => joSfx({ id, title, description_fr: '', description_en: '', rr_mode: 'random', duck_main_track: false, base: 'https://media.layerpitch.com/audio/sfx-' + id + '/',
    alternatives: n.map((k, i) => ({ file: i + '-sx-fs-' + slug + '-' + k + '.ogg', label: ('SX FS ' + slug + ' ' + k).toUpperCase().replace(/-/g, ' '), localUrl: null, originalFileName: ('SX_FS_' + slug + '_' + k + '.wav').toUpperCase().replace(/-/g, '_') })),
    spatial: null, tag: '', retired_at: null, protected: false, example_source_id: null });
  const SFX_STONE = 'bmw3dg2foqzndw', SFX_CONCRETE = 'bmw3dfcf4ye93a', SFX_ELEVATOR = 'bmw40wgx1bwy7y';
  const DEMO_SFX_PAS = [sfxPas(SFX_STONE, 'Stone Walk', 'stone-walk', ['02', '03', '04']), sfxPas(SFX_CONCRETE, 'Concrete Walk', 'concrete-walk', ['01', '02', '03', '04'])]
    .concat(DEMO_SFX_JORIS.filter(x => x.id === SFX_ELEVATOR));
  const DEMO_TRACKS_PAS = DEMO_TRACKS_JORIS.filter(t => ['bmwb6s3d467w77', 'bmw41gclr2m44q'].includes(t.id));
  const packPas = (id, title, trackIds, sfxIds) => Object.assign({}, DEMO_PACKS[0], { id, title, video_test_mode_enabled: true,
    pack_tracks: trackIds.map((t, i) => ({ track_id: t, position: i })), pack_sfx: sfxIds.map((x, i) => ({ sfx_id: x, position: i })) });
  const DEMO_PACKS_PAS = [packPas('p-dernier-etage', PACK_TITLE, DEMO_TRACKS_PAS.map(t => t.id), [SFX_STONE, SFX_ELEVATOR]), packPas('p-footsteps', 'Footsteps', [], [SFX_CONCRETE])];
  // Événements du montage prêt (instants en secondes ; 65 bpm : une mesure = 3,692 s, les couches 2 et 3 entrent à la mesure suivante). La vidéo dure 2 min 42 (162,47 s).
  const PAS_CAPTURE = { id: 'cap-dernier-etage-pas', packId: 'p-dernier-etage', title: 'Du bureau à l’ascenseur', videoFilename: JORIS_VIDEO, lastExportVideoId: null, baseVideoId: null, createdAt: '2026-11-14T10:00:00Z', updatedAt: '2026-11-14T10:00:00Z',
    events: [
      { t: 0, name: 'layer_segment', detail: { trackId: 'bmwb6s3d467w77', layerIndex: 0, duration: 50.4 } },
      { t: 18.46, name: 'layer_segment', detail: { trackId: 'bmwb6s3d467w77', layerIndex: 1, duration: 31.94 } },
      { t: 40.62, name: 'layer_segment', detail: { trackId: 'bmwb6s3d467w77', layerIndex: 2, duration: 9.78 } },
      { t: 50.4, name: 'stinger_play', detail: { sfxId: SFX_ELEVATOR, variationIndex: 0 } },
      { t: 55, name: 'layer_segment', detail: { trackId: 'bmw41gclr2m44q', layerIndex: 0, duration: 107.47 } },
    ],
    laneOverrides: {}, collapsedGroups: {},
    markers: [{ id: 'mk-photo', t: 16.8, label: 'Photocopieuse' }, { id: 'mk-hall', t: 38, label: 'Couloir' }, { id: 'mk-elev', t: 50.4, label: 'Ascenseur' }, { id: 'mk-exit', t: 55, label: 'Sortie' }] };
  // Leçon AdReel : la vidéo de gameplay de « Music City » en DEUX versions vidéo (même montage, deux musiques), dans la bibliothèque
  // vidéo du compte fictif. Le bloc vidéo propose alors de choisir la version affichée. FICHIERS À DÉPOSER par Jules-Antoine dans
  // media.layerpitch.com/tuto/ sous ces noms (tant qu'ils manquent, la vidéo ne se lit pas, la leçon se déroule quand même).
  const DEMO_MONTAGE_DERNIER_ETAGE = {"id": "28151565-0d5c-499f-bb58-32467da87ab4", "title": "Short SIW Test #1", "baseUrl": "https://media.layerpitch.com/video/641da856-f936-4a9f-ab9b-a72e006fcd2b/base.mp4", "versions": [{"key": "original", "url": "https://media.layerpitch.com/video/6d213387-5959-486d-978e-988bfa5bdc56/audio.mp4", "cues": [{"end": 50.991, "row": 0, "kind": "state", "text": "Welcome to the Office#1", "start": 0, "style": "layer"}, {"end": 51.43, "row": 1, "kind": "state", "text": "Welcome to the Office#2", "start": 16.905, "style": "layer"}, {"end": 51.43, "row": 2, "kind": "state", "text": "Welcome to the Office#3", "start": 37.95, "style": "layer"}, {"end": 54.829, "row": 0, "kind": "stinger", "text": "Short Elevator", "start": 50.279, "style": "flash"}, {"end": 160.802, "row": 0, "kind": "state", "text": "Drone Urbex", "start": 53.466, "style": "layer"}], "kind": "audio", "title": null}, {"key": "1c6a73b3-2ae8-44d7-8f27-0e002045764f", "url": "https://media.layerpitch.com/video/d01d998b-1e6d-44e5-837f-ed41da5b439b/audio.mp4", "cues": [{"end": 51.43, "row": 0, "kind": "state", "text": "Welcome to the Office#1 Alt2", "start": 0.438, "style": "layer"}, {"end": 51.43, "row": 1, "kind": "state", "text": "Welcome to the Office#2 Alt2", "start": 16.553, "style": "layer"}, {"end": 51.43, "row": 2, "kind": "state", "text": "Welcome to the Office#3 Alt2", "start": 37.95, "style": "layer"}, {"end": 54.829, "row": 0, "kind": "stinger", "text": "Short Elevator", "start": 50.279, "style": "flash"}, {"end": 160.802, "row": 0, "kind": "state", "text": "Drone Rencontre", "start": 53.466, "style": "layer"}], "kind": "audio", "title": "Version alternative #2"}]};
  const MC_VIDEOS = [
    { id: 'vid-music-city-1', title: 'Music City : gameplay, musique 1', file: 'music-city-gameplay-musique1.mp4', versionTitle: 'Musique 1 : Jazz Lo Lay. Add.' },
    { id: 'vid-music-city-2', title: 'Music City : gameplay, musique 2', file: 'music-city-gameplay-musique2.mp4', versionTitle: 'Musique 2 : Jazz Hi Lay. Add.' },
  ];
  const MC_CAPTURE = { id: 'cap-music-city', packId: 'p-music-city', title: 'Music City : de la rue au club', videoFilename: 'music-city-gameplay-muette.mp4', lastExportVideoId: 'vid-music-city-1', createdAt: '2026-10-20T10:00:00Z', updatedAt: '2026-10-20T10:00:00Z' };
  const lessonParam = () => { try { return new URLSearchParams(window.location.search).get('lesson'); } catch (e) { return null; } };
  if (lessonParam() === 'versioning-pas') CAPTURES.set(PAS_CAPTURE.id, PAS_CAPTURE);
  // Leçon « Versioning » : montage vide, avec le seul repère de la photocopieuse (atelier-lecons.js). Lu à l'ouverture de la vidéo, pas listé.
  const DEBUT_CAPTURE = Object.assign({}, PAS_CAPTURE, { id: 'cap-dernier-etage-debut', title: '', events: [], laneOverrides: {}, collapsedGroups: {}, markers: [{ id: 'mk-photo', t: 16.8, label: 'Photocopieuse' }] });
  const isLivePlayPackPage = () => lessonParam() === 'live-play' && !!(window.location && /\/pack\.html$/.test(window.location.pathname));
  // Morceaux d'exemple : leçon AdReel (Backstage) et pages Projets (leur propre bibliothèque, pour le pack et la carte). Pack : pages Projets.
  const listRows = table => {
    const projectPage = !!(window.location && /\/projets?\.html$/.test(window.location.pathname));
    if (table === 'ad_reels' && (['adreel-intro', 'adreel', 'upload', 'appearance', 'share', 'shortcuts'].includes(lessonParam()))) return lessonParam() === 'adreel-intro' ? [demoMainAdReel()].concat(demoOtherAdReels()) : (['appearance', 'share'].includes(lessonParam()) ? [demoMainAdReel(), demoJoshuaAdReel()] : [demoMainAdReel()]);
    if (table === 'tracks' && lessonParam() === 'pack' && !projectPage) return DEMO_TRACKS_8BIT.filter(t => t.id !== 'bmruc9x0htabo1'); // « Doucement s'en va le jour » : son fichier audio est introuvable en ligne (404), on ne le propose pas
    if (table === 'tracks' && ['adreel', 'adreel-intro', 'album', 'tracking', 'upload', 'appearance', 'share', 'shortcuts'].includes(lessonParam()) && !projectPage) return lessonParam() === 'share' ? DEMO_TRACKS_JAZZ.map(t => Object.assign({}, t, { protected: true })) : DEMO_TRACKS_JAZZ; // « Diffuser » : morceaux déjà protégés (sinon la demande de protection complique l'étape du mot de passe)
    if (table === 'tracks' && projectPage) return ['pj-map-music', 'pj-map-walk', 'pj-vitrine', 'pj-vitrine-look'].includes(lessonParam()) ? DEMO_TRACKS_LEVEL_MAP : DEMO_TRACKS; // sans doublon de titre (« Jazz Lo Static »)
    if (table === 'tracks' && ['hybrid', 'hybrid-seq'].includes(lessonParam())) return DEMO_TRACKS_HYBRID;
    if (table === 'tracks' && lessonParam() === 'sfx') return [DEMO_TRACK_JAZZ_SFX];
    // Leçon « Remplacer un fichier » (12/12) : le morceau à embranchement de la leçon 2, déjà réglé, dont on remplace le fichier de « Jazz Hi ».
    if (table === 'tracks' && lessonParam() === 'replace') return DEMO_TRACKS_JAZZ.filter(t => t.mode === 'embranchement-vertical');
    if (table === 'tracks' && lessonParam() === 'events') return [Object.assign({}, DEMO_TRACK_JAZZ_SFX, { track_sfx: DEMO_SFX.map((x, i) => ({ sfx_id: x.id, position: i })) })];
    if (table === 'sfx_library' && lessonParam() === 'events') return DEMO_SFX;
    if (table === 'sfx_library' && projectPage && ['pj-map-music', 'pj-map-walk'].includes(lessonParam())) return DEMO_SFX_JORIS.filter(x => x.id === 'bmw40wgx1bwy7y'); // « Short Elevator » (carte)
    if (table === 'packs' && projectPage) return DEMO_PACKS.map(p => Object.assign({}, p, { title: 'Dernier Étage : le bureau (exemple)' })); // espace Projet : décor « Dernier Étage » (18/11)
    // Atelier vidéo (21/10 : l'outil de capture a quitté la page du pack pour l'atelier, ouvert dans le Backstage).
    const packPage = onAtelierPage();
    // Atelier, leçon « Versioning » : le pack « Joris » (et « Footsteps » à ajouter dans le Versioning) ; la leçon AdReel (Backstage) garde « Music City ».
    // Leçon « Les pas » (14/11, versioning-pas) : montage Joris déjà prêt ; le pack « Joris » a « Stone Walk » (la passe), le pack « Footsteps » « Concrete Walk » (la version).
    if (packPage && lessonParam() === 'versioning-pas' && table === 'tracks') return DEMO_TRACKS_PAS;
    if (packPage && lessonParam() === 'versioning-pas' && table === 'sfx_library') return DEMO_SFX_PAS;
    if (packPage && lessonParam() === 'versioning-pas' && table === 'packs') return DEMO_PACKS_PAS;
    if (packPage && lessonParam() === 'versioning' && table === 'tracks') return DEMO_TRACKS_JORIS;
    if (packPage && lessonParam() === 'versioning' && table === 'sfx_library') return DEMO_SFX_JORIS;
    if (packPage && lessonParam() === 'versioning' && table === 'packs') return DEMO_PACKS_JORIS;
    if (packPage && isVersioning() && table === 'tracks') return DEMO_TRACKS_ATELIER;
    if (packPage && isVersioning() && table === 'sfx_library') return DEMO_SFX_MUSIC_CITY;
    if (packPage && isVersioning() && table === 'packs') return DEMO_PACKS.map(p => Object.assign({}, p, { video_test_mode_enabled: true, pack_tracks: DEMO_TRACKS_ATELIER.map((t, i) => ({ track_id: t.id, position: i })) }));
    // Leçon « Jouer en direct sur une vidéo » (05/11, pack.html?id=p-music-city&tuto&lesson=live-play) : la page publique du pack « Music City »,
    // case « Tester en jeu » cochée, pour jouer les morceaux sur la vidéo muette pendant qu'elle défile (rien n'est enregistré).
    if (isLivePlayPackPage() && table === 'tracks') return DEMO_TRACKS;
    if (isLivePlayPackPage() && table === 'sfx_library') return DEMO_SFX_MUSIC_CITY;
    if (isLivePlayPackPage() && table === 'packs') return DEMO_PACKS.map(p => Object.assign({}, p, { video_test_mode_enabled: true }));
    return null;
  };

  const OK = (data) => ({ data: data === undefined ? null : data, error: null });
  const UNAVAILABLE = { message: 'Indisponible en mode tutoriel : rien n\'est enregistré.' };

  // Requête chaînable (select/eq/order…) qui se résout au « await » : la liste de la table, ou la ligne unique demandée.
  // Filtres « eq » retenus pour deux lectures d'une seule ligne : un morceau par son identifiant (getTrack, version automatique d'un
  // album) et la version officielle d'un morceau d'album (album_tracks). Les autres filtres sont ignorés.
  function singleRow(table, eqs) {
    if (table === 'tracks' && eqs.id) { const list = listRows('tracks'); return (list && list.find(t => t.id === eqs.id)) || null; }
    if (table === 'album_tracks' && eqs.album_id && eqs.track_id) { const t = demoOfficialTakes[eqs.album_id + '|' + eqs.track_id]; return t ? { default_settings: t } : null; }
    return TABLE_ROWS[table] || null;
  }
  function makeQuery(table, isWrite, payload) {
    let single = false;
    const eqs = {};
    const ins = []; // .in(col, valeurs) : seul filtre appliqué aux listes (ex. les morceaux d'une carte, demandés par identifiant)
    const q = new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === 'then') {
          const row = TABLE_ROWS[table];
          let result;
          if (isWrite) result = OK(single ? (payload || null) : null);
          else if (single) result = OK(singleRow(table, eqs));
          else result = OK((listRows(table) || (row ? [row] : [])).filter(r => ins.every(([c, v]) => !(c in r) || v.includes(r[c]))));
          return (res, rej) => Promise.resolve(result).then(res, rej);
        }
        if (prop === 'single' || prop === 'maybeSingle') return () => { single = true; return q; };
        if (prop === 'eq') return (col, val) => { eqs[col] = val; return q; };
        if (prop === 'in') return (col, vals) => { if (Array.isArray(vals)) ins.push([col, vals]); return q; };
        return () => q; // select, order, limit, filter… : on ignore, la réponse est de toute façon locale
      },
    });
    return q;
  }

  const listeners = [];
  const auth = {
    getSession: async () => OK({ session: DEMO_SESSION }),
    getUser: async () => OK({ user: DEMO_USER }),
    onAuthStateChange(cb) {
      listeners.push(cb);
      setTimeout(() => { try { cb('INITIAL_SESSION', DEMO_SESSION); } catch (e) { console.warn(e); } }, 0);
      return { data: { subscription: { unsubscribe() { const i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); } } } };
    },
    // Quitter le tutoriel = retour au vrai Backstage (la page de démonstration n'a pas de vraie session à fermer).
    signOut: async () => { window.location.href = window.location.pathname; return { error: null }; },
    signInWithOtp: async () => ({ data: null, error: UNAVAILABLE }),
    verifyOtp: async () => ({ data: null, error: UNAVAILABLE }),
  };

  const demoClient = {
    auth,
    from: (table) => ({
      select: () => makeQuery(table, false),
      insert: (p) => makeQuery(table, true, p),
      upsert: (p) => makeQuery(table, true, p),
      update: (p) => makeQuery(table, true, p),
      delete: () => makeQuery(table, true),
    }),
    rpc: async (name, args) => {
      const answer = RPC_ANSWERS[name];
      return OK(answer ? answer(args || {}) : null);
    },
    // Temps réel (présence, « ça a changé ») : rien à écouter dans un tutoriel à un seul utilisateur.
    channel: () => { const c = { on: () => c, subscribe: () => c, track: () => c, send: () => c, presenceState: () => ({}), unsubscribe() {} }; return c; },
    removeChannel: () => {},
    // Copie d'un morceau (Option/Alt + glisser, leçon « Raccourcis clavier ») : la copie reste dans la page, rien n'est copié pour de vrai.
    functions: { invoke: async (name) => name === 'copy-track-files' ? OK({ ok: true, files: 0 }) : { data: null, error: UNAVAILABLE } },
    storage: { from: () => ({ upload: async () => ({ data: null, error: UNAVAILABLE }), getPublicUrl: () => ({ data: { publicUrl: '' } }), remove: async () => OK(null) }) },
  };

  // loadPostgresReadScripts() met ensuite ce client à la place du vrai (window.LayerPitchSupabaseClient.getClient).
  window.LayerPitchDemoClient = demoClient;
})();
