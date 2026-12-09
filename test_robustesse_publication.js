// Audit robustesse, lot 1 (23/11) -- publishAll() du vrai Backstage, avec une base et un stockage simulés.
//
// B1 -- onglet périmé : un 2e onglet (ou un autre appareil) a enregistré le catalogue depuis l'ouverture de celui-ci.
//   * une date de publication changée en base bloque l'enregistrement, AVANT tout envoi de fichier et toute écriture ;
//   * deux publications de suite dans le même onglet passent (la date retenue suit chaque publication réussie) ;
//   * avertissement « Backstage déjà ouvert dans un autre onglet » (BroadcastChannel).
// I1 -- un fichier son pouvait en écraser un autre : supprimer la 1re de deux couches sans nom, en ajouter une, enregistrer
//   -> avant, la nouvelle couche reprenait le nom `1-piste.ogg` de la couche restante et l'écrasait. Désormais deux fichiers
//   distincts ; l'ancien fichier d'un élément remplacé n'est effacé qu'après l'écriture en base, et jamais s'il sert encore.
const { loadBackstage, readLocal } = require('./scripts/test-harness.js');

let failures = 0;
function check(label, cond) { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; }

(async () => {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-notify.js', 'layerpitch-help.js', 'player.js'] });
  const { window } = dom;
  const ev = code => window.eval(code);
  const COMPOSER = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  // ---- Faux services : base (avec une date de publication), stockage, conversion audio ----
  const journal = []; // ordre de tout ce qui touche au serveur
  const db = { publishedAt: 1000, tracks: {} };
  const puts = [], deletes = [];
  const ok = { ok: true, error: null };
  window.loadPostgresReadScripts = async () => {};
  window.LayerPitchSubscriptions = { getTrialStatus: async () => ({ status: { plan: 'pro', trialEndsAt: null }, error: null }) };
  window.LayerPitchAuth = Object.assign({}, window.LayerPitchAuth, { ensureMyComposerProfile: async () => ({ composerId: COMPOSER, error: null }) });
  window.LayerPitchSettings = {
    getSettings: async () => { journal.push('getSettings'); return { settings: { publishedAt: db.publishedAt }, error: null }; },
    upsertSettings: async s => { journal.push('upsertSettings'); db.publishedAt = s.publishedAt; return ok; },
    upsertSocials: async () => ok,
  };
  window.LayerPitchTracks = {
    syncFolders: async () => { journal.push('syncFolders'); return ok; },
    upsertTrack: async t => { journal.push('upsertTrack'); db.tracks[t.id] = JSON.parse(JSON.stringify(t)); return ok; },
    deleteTrack: async () => ok, setTrackProtected: async () => ok,
  };
  window.LayerPitchSfx = { upsertSfx: async () => ok, deleteSfx: async () => ok };
  window.LayerPitchPacks = { upsertPack: async () => ok, deletePack: async () => ok };
  window.LayerPitchAdReels = { upsertAdReel: async () => ok, deleteAdReel: async () => ok };
  window.LayerPitchCollections = { upsertCollection: async () => ok, deleteCollection: async () => ok };
  window.finishAtelierMontage = async () => 'nothing';
  window.r2PutFile = async key => { journal.push('put ' + key); puts.push(key); };
  window.r2DeleteFileLogged = key => { journal.push('delete ' + key); deletes.push(key); };
  window.wavFileToOgg = async () => ({ bytes: new Uint8Array(4), duration: 8, measure: null });
  const errors = [];
  const realError = window.LayerPitchNotify.error;
  window.LayerPitchNotify.error = (m, o) => { errors.push(String(m)); return realError(m, o); };

  // ---- Catalogue « chargé depuis la base » : un morceau à deux couches SANS nom, déjà en ligne ----
  ev(`library = [{ id: 'trk', title: 'Morceau', mode: 'vertical', duration: 8, bpm: 120, beatsPerBar: 4,
        layers: [{ id: 'L0', label: '', remoteFile: '0-piste.ogg', pendingFile: null, duration: 8 },
                 { id: 'L1', label: '', remoteFile: '1-piste.ogg', pendingFile: null, duration: 8 }] }];
      sfxLibrary = []; packs = []; collections = []; customFonts = [];
      loadedPublishedAt = 1000; dataLoadOk = true; rememberPublishedCatalog();
      pendingR2Deletes.clear(); pendingOrphanR2Keys.clear();`);
  const settle = () => new Promise(r => setTimeout(r, 30));
  const fakeWav = name => new window.File([new Uint8Array(8)], name, { type: 'audio/wav' });

  // ================= B1 : onglet périmé =================
  db.publishedAt = 2000; // un autre onglet vient d'enregistrer
  ev(`library[0].layers[1].pendingFile = null; library[0].layers.push({ id: 'L2', label: '', remoteFile: null, pendingFile: null });`);
  window.__wav = fakeWav('nouvelle.wav');
  ev(`library[0].layers[2].pendingFile = window.__wav;`);
  journal.length = 0;
  await ev('publishAll()');
  check('onglet périmé : la date en base est relue avant tout', journal[0] === 'getSettings');
  check('onglet périmé : aucun fichier envoyé', puts.length === 0);
  check('onglet périmé : aucune écriture en base', !journal.some(j => /^(upsert|syncFolders)/.test(j)));
  check('onglet périmé : rien n\'est effacé', deletes.length === 0);
  check('onglet périmé : message clair (recharger)', errors.some(m => /enregistré ailleurs depuis l'ouverture de cet onglet\. Recharge/.test(m)));
  check('onglet périmé : le fichier choisi reste en attente (rien de perdu)', ev('library[0].layers[2].pendingFile') === window.__wav);
  check('onglet périmé : le bouton redevient cliquable', window.document.getElementById('btnPublish').disabled === false);
  ev(`library[0].layers.pop()`);

  // Base revenue à la date de cet onglet : on peut publier.
  db.publishedAt = 1000; errors.length = 0;

  // ================= I1 : supprimer la 1re de deux couches sans nom, en ajouter une, enregistrer =================
  const removeLayer = () => {
    // Même geste que le bouton « retirer la couche » (20b-actions-bibliotheque-morceaux.js) : l'ancien fichier va dans la file.
    const src = readLocal('src/backstage/20b-actions-bibliotheque-morceaux.js');
    check('geste réel : retirer une couche met son fichier dans la file des orphelins', /queueR2Delete\(`audio\/\$\{library\[ti\]\.id\}\/\$\{removedLayer\.remoteFile\}`\)/.test(src));
    ev(`{ const removed = library[0].layers.splice(0, 1)[0]; queueR2Delete('audio/trk/' + removed.remoteFile); }`);
  };
  removeLayer();
  ev(`library[0].layers.push({ id: 'L3', label: '', remoteFile: null, pendingFile: window.__wav });`);
  journal.length = 0;
  await ev('publishAll()');
  await settle();
  const layers = ev('library[0].layers.map(l => l.remoteFile)');
  check('1re publication : passe (date identique)', errors.length === 0 && db.publishedAt !== 1000);
  check('la couche restante garde son fichier', layers[0] === '1-piste.ogg');
  check('deux fichiers distincts', new Set(layers).size === 2);
  check('envoi sous le nom neuf, jamais par-dessus 1-piste.ogg', puts.length === 1 && puts[0] === 'audio/trk/' + layers[1]);
  check('en base : deux couches, deux fichiers distincts', db.tracks.trk && new Set(db.tracks.trk.layers.map(l => l.file || l.remoteFile)).size === 2);
  check('la couche retirée est effacée, APRÈS l\'écriture du morceau', deletes.join() === 'audio/trk/0-piste.ogg'
    && journal.indexOf('delete audio/trk/0-piste.ogg') > journal.indexOf('upsertTrack'));
  check('la date retenue suit la publication réussie', ev('loadedPublishedAt') === db.publishedAt);

  // ================= B1 : 2e publication de suite dans le même onglet + remplacement d'un fichier =================
  puts.length = 0; deletes.length = 0; journal.length = 0;
  const before = ev('library[0].layers[1].remoteFile');
  ev(`library[0].layers[1].pendingFile = window.__wav;`);
  await new Promise(r => setTimeout(r, 5));
  await ev('publishAll()');
  await settle();
  const after = ev('library[0].layers[1].remoteFile');
  check('2e publication de suite dans le même onglet : passe', errors.length === 0 && puts.length === 1);

  // Un fichier remplacé mais encore utilisé ailleurs (copie d'une couche, « Dupliquer ») n'est pas effacé.
  puts.length = 0; deletes.length = 0;
  ev(`library[0].layers.push({ id: 'C0', label: '', remoteFile: library[0].layers[0].remoteFile, pendingFile: null });
      library[0].layers[0].pendingFile = window.__wav;`);
  await ev('publishAll()');
  await settle();
  check('ancien fichier encore cité ailleurs : gardé', deletes.length === 0);

  // ---- Images : nom neuf aussi, l'ancien n'est effacé que s'il ne sert plus ----
  puts.length = 0; deletes.length = 0;
  window.__png = new window.File([new Uint8Array(8)], 'logo.png', { type: 'image/png' });
  ev(`adReels = [{ id: 'main', label: 'Main', blocks: [], profile: { title: '', logo: '${COMPOSER}/logo-main.png', photo: null, theme: Object.assign({}, DEFAULT_THEME) },
        testimonials: [], trackIds: [], trackOverrides: {} }];
      currentAdReelId = 'main'; blocks = adReels[0].blocks; profile = adReels[0].profile; testimonials = adReels[0].testimonials;
      trackIds = adReels[0].trackIds; trackOverrides = adReels[0].trackOverrides; logoPendingFile = window.__png;`);
  await ev('publishAll()');
  await settle();
  const logo = ev('adReels[0].profile.logo');
  check('logo : nom neuf', new RegExp(`^${COMPOSER}/logo-main-[0-9a-z]+\\.png$`).test(logo) && puts.includes('images/' + logo));
  ev(`adReels.push(JSON.parse(JSON.stringify(adReels[0]))); adReels[1].id = 'copie'; logoPendingFile = window.__png;`);
  puts.length = 0; deletes.length = 0;
  await ev('publishAll()');
  await settle();
  check('image remplacée mais encore utilisée par une copie d\'AdReel : gardée', !deletes.includes('images/' + logo));

  // ---- Toutes les familles de fichiers reçoivent un nom neuf (lecture de la vraie fonction) ----
  const pub = readLocal('src/backstage/42-publication.js');
  const body = pub.slice(pub.indexOf('async function publishAll'));
  const names = [...body.matchAll(/const (?:fileName|transFileName) = `([^`]+)`/g)].map(m => m[1]);
  const iCheck = body.indexOf("getSettings(myComposerId)");
  check('contrôle de la date avant le premier envoi de fichier', iCheck > 0 && iCheck < body.indexOf('r2PutFile('));
  check('date retenue mise à jour juste après l\'écriture des réglages', /settingsRes\.ok[\s\S]{0,400}loadedPublishedAt = data\.publishedAt/.test(body));

  // ---- Avertissement « déjà ouvert dans un autre onglet » ----
  const tabs = readLocal('src/backstage/39-brouillon-automatique.js');
  check('BroadcastChannel : présence annoncée et avertissement', /new BroadcastChannel\('layerpitch-backstage'\)/.test(tabs) && /type: 'hello'/.test(tabs) && /warnBackstageOtherTab\(\)/.test(tabs));
  errors.length = 0;
  ev(`backstageChannel && backstageChannel.onmessage({ data: { type: 'hello', from: 'autre-onglet' } })`);
  check('un autre onglet se signale : avertissement affiché', typeof window.BroadcastChannel === 'undefined' || errors.some(m => /déjà ouvert dans un autre onglet/.test(m)));
  const i18n = readLocal('layerpitch-i18n.js');
  check('textes FR et EN présents', /publishStaleTab: 'Ton catalogue a été enregistré ailleurs/.test(i18n) && /publishStaleTab: 'Your catalogue was saved somewhere else/.test(i18n)
    && (i18n.match(/backstageOpenElsewhere:/g) || []).length === 2);

  // ---- Relecture du 9/12, défaut 6 : un chargement qui plante après la lecture ne change pas la date retenue ----
  const beforeDate = ev('loadedPublishedAt');
  const beforeTitles = ev('library.map(t => t.title).join()');
  window.fetchSiteData = async () => ({ publishedAt: 9999, library: [null] }); // version plus récente, illisible
  await ev('loadData(true)');
  check('chargement raté : la date retenue reste celle du catalogue en mémoire', ev('loadedPublishedAt') === beforeDate);
  check('chargement raté : le catalogue en mémoire est inchangé', ev('library.map(t => t.title).join()') === beforeTitles);
  db.publishedAt = 9999; errors.length = 0; journal.length = 0;
  await ev('publishAll()');
  check('chargement raté : enregistrer est bloqué (version plus récente ailleurs)', !journal.some(j => /^(upsert|syncFolders)/.test(j)) && errors.some(m => /enregistré ailleurs/.test(m)));
  window.fetchSiteData = async () => null; // chargement réussi (premier lancement)
  await ev('loadData(true)');
  check('chargement réussi : la date retenue suit', ev('loadedPublishedAt') === null);

  // ---- Relecture du 9/12, défaut 2 : la publication est réservée en base au début (claim_my_publication) ----
  const claims = [];
  window.LayerPitchSettings.claimPublication = async (expected, newAt) => {
    claims.push([expected, newAt]); journal.push('claim');
    if (db.publishedAt !== expected) return { claimed: false, missing: false, livePublishedAt: db.publishedAt, error: null };
    db.publishedAt = newAt; return { claimed: true, missing: false, livePublishedAt: newAt, error: null };
  };
  ev(`loadedPublishedAt = 9999`); errors.length = 0; journal.length = 0;
  const realUpsertAdReel = window.LayerPitchAdReels.upsertAdReel;
  window.LayerPitchAdReels.upsertAdReel = async () => ({ ok: false, error: 'panne au milieu' });
  await ev('publishAll()');
  check('réservation : faite avant toute écriture', journal[0] === 'claim' && claims[0][0] === 9999);
  const reserved = db.publishedAt;
  check('réservation : la date en base est celle de cette publication, même si elle échoue en route', reserved !== 9999 && ev('loadedPublishedAt') === reserved);
  // Un 2e onglet resté sur 9999 est refusé, alors que la publication du 1er a échoué.
  const other = await window.LayerPitchSettings.claimPublication(9999, 12345);
  check('réservation : un autre onglet parti de l\'ancienne version est refusé', other.claimed === false && db.publishedAt === reserved);
  window.LayerPitchAdReels.upsertAdReel = realUpsertAdReel;
  errors.length = 0; journal.length = 0;
  await ev('publishAll()');
  check('réservation : cet onglet peut réessayer après l\'échec, et la publication aboutit', journal.includes('upsertSettings') && !errors.some(m => /enregistré ailleurs/.test(m)));
  const lastClaim = claims[claims.length - 1][1];
  check('réservation : la date finale est NEUVE (clé de cache des pages publiques), et retenue par l\'onglet', db.publishedAt > lastClaim && ev('loadedPublishedAt') === db.publishedAt);
  db.publishedAt = 1; errors.length = 0; journal.length = 0;
  await ev('publishAll()');
  check('réservation refusée : message « enregistré ailleurs », aucune écriture', errors.some(m => /enregistré ailleurs/.test(m)) && journal.join() === 'claim');
  window.LayerPitchSettings.claimPublication = async () => ({ claimed: false, missing: false, error: 'réseau coupé' });
  errors.length = 0; journal.length = 0;
  await ev('publishAll()');
  check('réservation impossible (panne) : rien n\'est enregistré', !journal.some(j => /^(upsert|syncFolders)/.test(j)));

  console.log('\n' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'));
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
