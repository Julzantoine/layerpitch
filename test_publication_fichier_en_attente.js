// Fichier d'image d'AdReel envoyé pendant la publication (10/12). Bug vécu sur « Kou de Maître » : « Nom d'image refusé
// (fond du thème) ». Après l'envoi du fond de thème, la variable de travail themeBgImagePendingFile gardait le fichier ;
// le brouillon automatique (draftState -> saveWorkingPendingIntoCurrent), déclenché pendant les envois, le recopiait dans
// l'AdReel et la publication envoyait en base une adresse locale « blob:… », refusée par le verrou des noms d'images.
// Vérifie, sur le vrai publishAll() avec base et stockage simulés :
//   * aucune adresse blob: dans ce qui part en base (logo, photo, fond du thème), même si le brouillon passe en plein envoi ;
//   * après publication, plus rien en attente (variables de travail comprises) : la publication suivante ne renvoie rien ;
//   * une image encore en attente quand les données de publication sont fabriquées : l'image déjà publiée part (l'aperçu,
//     lui, montre la nouvelle).
const { loadBackstage } = require('./scripts/test-harness.js');

let failures = 0;
function check(label, cond) { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; }

(async () => {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-notify.js', 'layerpitch-help.js', 'player.js'] });
  const { window } = dom;
  const ev = code => window.eval(code);
  const COMPOSER = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ok = { ok: true, error: null };
  const db = { publishedAt: 1000 };
  const sentAdReels = [], puts = [];
  let duringPut = null;
  window.loadPostgresReadScripts = async () => {};
  window.LayerPitchSubscriptions = { getTrialStatus: async () => ({ status: { plan: 'pro', trialEndsAt: null }, error: null }) };
  window.LayerPitchAuth = Object.assign({}, window.LayerPitchAuth, { ensureMyComposerProfile: async () => ({ composerId: COMPOSER, error: null }) });
  window.LayerPitchSettings = {
    getSettings: async () => ({ settings: { publishedAt: db.publishedAt }, error: null }),
    upsertSettings: async s => { db.publishedAt = s.publishedAt; return ok; },
    upsertSocials: async () => ok,
  };
  window.LayerPitchTracks = { syncFolders: async () => ok, upsertTrack: async () => ok, deleteTrack: async () => ok, setTrackProtected: async () => ok };
  window.LayerPitchSfx = { upsertSfx: async () => ok, deleteSfx: async () => ok };
  window.LayerPitchPacks = { upsertPack: async () => ok, deletePack: async () => ok };
  window.LayerPitchAdReels = { upsertAdReel: async a => { sentAdReels.push(JSON.parse(JSON.stringify(a))); return ok; }, deleteAdReel: async () => ok };
  window.LayerPitchCollections = { upsertCollection: async () => ok, deleteCollection: async () => ok };
  window.finishAtelierMontage = async () => 'nothing';
  window.r2PutFile = async key => { puts.push(key); if (duringPut) duringPut(key); };
  window.r2DeleteFileLogged = () => {};
  let blobN = 0; window.URL.createObjectURL = () => 'blob:http://localhost/' + (++blobN); // absent de jsdom

  ev(`library = []; sfxLibrary = []; packs = []; collections = []; customFonts = [];
      adReels = [{ id: 'kou-de-maitre', label: 'Kou de Maître', lang: 'fr', blocks: [], profile: { title: 'Kou', subtitle: '', bio: '', contactEmail: '', contactUrl: '', logo: null, photo: null, theme: Object.assign({}, DEFAULT_THEME) }, testimonials: [], trackIds: [], trackOverrides: {}, allowIndexing: true, logoPendingFile: null, photoPendingFile: null, themeBgImagePendingFile: null, folderId: null }];
      currentAdReelId = 'kou-de-maitre'; switchAdReel('kou-de-maitre');
      loadedPublishedAt = 1000; dataLoadOk = true; rememberPublishedCatalog();
      pendingR2Deletes.clear(); pendingOrphanR2Keys.clear();`);
  const img = name => new window.File([new Uint8Array(8)], name, { type: 'image/jpeg' });
  const isBlob = v => typeof v === 'string' && /^blob:/.test(v);
  const nameOk = v => v == null || /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/.test(v);

  // ---- 1. Fond, logo et photo choisis ; le brouillon automatique passe à chaque envoi de fichier ----
  window.__bg = img('koudemaitre.jpg'); window.__logo = img('logo.jpg'); window.__photo = img('photo.jpg');
  ev('themeBgImagePendingFile = window.__bg; logoPendingFile = window.__logo; photoPendingFile = window.__photo;');
  duringPut = () => ev('draftState()');
  await ev('publishAll()');
  const sent = sentAdReels[sentAdReels.length - 1];
  check('publication : l\'AdReel est écrit en base', !!sent);
  const th = sent && sent.profile.theme || {};
  check('fond du thème : nom de fichier stocké, pas d\'adresse blob:', !isBlob(th.bgImage) && /theme-bg-kou-de-maitre-/.test(th.bgImage || '') && nameOk(th.bgImage));
  check('logo : nom de fichier stocké, pas d\'adresse blob:', sent && !isBlob(sent.profile.logo) && /\/logo-kou-de-maitre-/.test(sent.profile.logo || ''));
  check('photo : nom de fichier stocké, pas d\'adresse blob:', sent && !isBlob(sent.profile.photo) && /\/photo-kou-de-maitre-/.test(sent.profile.photo || ''));
  check('après publication : variables de travail vidées', ev('themeBgImagePendingFile === null && logoPendingFile === null && photoPendingFile === null'));
  check('après publication : rien en attente dans l\'AdReel, même après un brouillon', (ev('draftState()'), ev("adReels[0].themeBgImagePendingFile === null && adReels[0].logoPendingFile === null && adReels[0].photoPendingFile === null")));

  // ---- 2. Publication suivante sans rien changer : aucun fichier renvoyé ----
  duringPut = null; puts.length = 0;
  await ev('publishAll()');
  check('publication suivante : aucune image renvoyée', !puts.some(k => /^images\//.test(k)));

  // ---- 3. Image encore en attente au moment de fabriquer les données de publication (choisie pendant la publication) :
  // la version déjà publiée part, jamais une adresse locale ; l'aperçu, lui, montre bien la nouvelle image. ----
  const published = ev('adReels[0].profile.theme.bgImage');
  window.__bg2 = img('nouveau-fond.jpg');
  ev('themeBgImagePendingFile = window.__bg2; saveWorkingPendingIntoCurrent();');
  const pub = ev('buildDataSnapshot("pro", 1, { forPublish: true })').adReels[0].profile.theme.bgImage;
  const prev = ev('buildDataSnapshot("pro", 0)').adReels[0].profile.theme.bgImage;
  check('données de publication : la version déjà publiée, pas d\'adresse blob:', pub === published);
  check('aperçu : la nouvelle image s\'affiche (adresse locale)', isBlob(prev));
  check('image choisie pendant la publication : reste en attente', ev('adReels[0].themeBgImagePendingFile === window.__bg2'));

  console.log(failures ? `\n${failures} ÉCHEC(S)` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
