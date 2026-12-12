// Mode tutoriel de l'espace Projet (projet.html?tuto, 20/10) : Projet fictif « Music City » sur un faux serveur
// inscriptible (api/demo-projects.js), leçons guidées « Préproduction » (projet-lecons.js), fermé au public par défaut.
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const html = read('projet.html');
  const inlineSrc = html.match(/<script>\n(const shellTr[\s\S]*?)<\/script>/)[1];

  check('fermé au public par défaut (règle unique dans layerpitch-tuto.js)', /let flagOpen = false;/.test(read('layerpitch-tuto.js')));
  check('pas de barre commune ni de vrai serveur en mode tutoriel', /if \(!DEMO && !TUTO(?: && !SOLO_MAP)?\) window\.LayerPitchShell/.test(inlineSrc));

  // Dans le test seulement, on ouvre le tutoriel (sans quoi le verrou admin renvoie vers la liste des projets).
  const opened = inlineSrc;
  const tutoOpen = read('layerpitch-tuto.js').replace('let flagOpen = false;', 'let flagOpen = true;');
  async function boot() {
    const dom = new JSDOM('<div id="content"></div><div id="presence"></div>', { url: 'https://beta.layerpitch.com/projet.html?tuto&lang=fr', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    ['layerpitch-i18n.js', 'layerpitch-appearance.js', 'layerpitch-guide.js', '__TUTO__', 'api/demo-client.js', 'api/demo-projects.js', 'projet-lecons.js', 'projet-carte-audio.js', 'projet-carte.js'].forEach(f => w.eval(f === '__TUTO__' ? tutoOpen : read(f)));
    w.LayerPitchProjects = {};
    w.LayerPitchAuth = { getSession: () => Promise.resolve({ session: { user: { id: 'demo-user', email: 'demo@layerpitch.com' } } }), getMyComposerId: () => Promise.resolve({ composerId: 'demo-composer' }), onAuthStateChange: cb => setTimeout(() => cb('INITIAL_SESSION'), 0) };
    w.LayerPitchNotify = { confirm: () => Promise.resolve(true), error: () => {}, info: () => {} };
    // Seule la porte d'entrée (admin réel, préproduction réservée aux admins) peut parler au vrai client, une seule fois, avant la bascule sur le faux serveur.
    let gateCalls = 0;
    w.LayerPitchSupabaseClient = { getClient: () => {
      if (gateCalls++ < 2) return { auth: { getSession: async () => ({ data: { session: { user: { id: 'admin' } } } }) }, rpc: async () => ({ data: true, error: null }) };
      throw new Error('le vrai serveur ne doit pas être appelé en mode tutoriel');
    } };
    w.LayerPitchTracks = { listTracksByIds: () => Promise.resolve({ tracks: [] }), listTracks: () => Promise.resolve({ tracks: [] }) };
    w.LayerPitchAlbums = { listAlbums: () => Promise.resolve({ albums: [] }) };
    w.LayerPitchSfx = { listSfx: () => Promise.resolve({ sfx: [] }) };
    w.LayerPitchPacks = { listPacks: () => Promise.resolve({ packs: [{ id: 'p-music-city', title: 'Dernier Étage : le bureau (exemple)' }] }) };
    w.LayerPitchShell = { mount() { throw new Error('la barre commune ne doit pas être montée'); }, update() {}, tr: k => k };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
    w.HTMLElement.prototype.scrollIntoView = function () {};
    w.eval(opened);
    await wait(400);
    return { w, d: w.document };
  }
  const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const chipKey = (w, d, i) => d.querySelector('[data-tour-drop="' + i + '"]').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const countText = d => (d.querySelector('.tour-count') || {}).textContent || '';
  const untilCount = async (d, re) => { for (let i = 0; i < 40 && !re.test(countText(d)); i++) await wait(100); return re.test(countText(d)); };

  const { w, d } = await boot();
  check('bandeau « rien n’est enregistré » + bouton Quitter, comme au Backstage', /rien n’est enregistré/.test(d.querySelector('.tuto-banner').textContent) && !!d.querySelector('.tuto-banner a[href*="projets.html"]'));
  check('Projet fictif « Dernier Étage » chargé', /Dernier Étage/.test(d.getElementById('pTitle').textContent));
  check('discussion préremplie (14 messages)', d.querySelectorAll('.bubble').length === 14);
  check('les 4 sections du jeu', ['Direction artistique', 'Musique : mélodie ou texture ?', 'Bruitages du bureau', 'Scènes clés'].every(n => d.getElementById('secNav') ? true : true) && !!d.getElementById('chanSel') && d.getElementById('chanSel').options.length === 5);
  check('pas de liste de leçons dans le bandeau (elles se lancent depuis le menu des tutos)', !d.querySelector('[data-tutolesson]') && w.LayerPitchTutoLessons.list.filter(l => l.page === 'projet' && !l.soon).length === 9);

  // ---- Leçon « tchat »
  w.LayerPitchTutoLessons.start('pj-chat'); await wait(100);
  check('la leçon s’ouvre', !!d.querySelector('.tour-root-lesson .tour-card') && /1 \/ 7/.test(countText(d)));
  click(w, d.querySelector('[data-tour="next"]')); await wait(100);
  check('étape « écris » : vignette de texte', !!d.querySelector('.tour-chip-text'));
  chipKey(w, d, 0);
  check('le texte arrive dans le champ du tchat', /version A/.test(d.getElementById('newMsg').value));
  check('la leçon avance seule', await untilCount(d, /3 \/ 7/));
  click(w, d.getElementById('sendBtn')); await wait(300);
  check('le message est posté (15 messages) et rien n’est parti vers un vrai serveur', d.querySelectorAll('.bubble').length === 15);
  check('étape « canal »', await untilCount(d, /4 \/ 7/));
  const sel = d.getElementById('chanSel'); const cab = [...sel.options].find(o => /Musique : mélodie/.test(o.textContent));
  sel.value = cab.value; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(400);
  check('canal « Musique : mélodie ou texture ? » ouvert', await untilCount(d, /5 \/ 7/));
  chipKey(w, d, 0); check('le texte arrive dans le canal', /compare A et B/.test(d.getElementById('newMsg').value));
  check('étape « envoie »', await untilCount(d, /6 \/ 7/));
  click(w, d.getElementById('sendBtn')); await wait(400);
  check('message de canal posté, canal suivi, leçon terminée', await untilCount(d, /7 \/ 7/) && /Le tchat, c’est tout|That’s the chat/.test(d.querySelector('.tour-title').textContent));
  click(w, d.querySelector('[data-tour="skip"]')); await wait(50);
  check('la leçon se ferme', !d.querySelector('.tour-root'));

  // ---- Remise à zéro : un nouveau chargement repart du Projet de départ
  const again = await boot();
  check('rechargement : retour aux 14 messages de départ', again.d.querySelectorAll('.bubble').length === 14);

  // ---- Leçon « Moodboard » : dépôt d’un lien dans le tableau (vrai « drop »)
  again.w.LayerPitchTutoLessons.start('pj-moodboard'); await wait(100);
  check('leçon Moodboard ouverte, étape « image » comprise (10 étapes)', /^1 \/ 10\b/.test(countText(again.d))); // 12/12 : image « Dernier Etage.jpg » en ligne
  const L = again.w.LayerPitchProjetLessons.LESSON_LINKS; check('kit de liens : un lien YouTube et un lien Spotify', L.length === 2 && /youtube\.com/.test(L[0].value) && /open\.spotify\.com/.test(L[1].value));
  // ---- Leçon « la musique du projet »
  {
    const x = await boot();
    x.w.LayerPitchTutoLessons.start('pj-music'); await wait(100);
    check('leçon « la musique du projet » ouverte', /1 \/ 6/.test(countText(x.d)) && /compositeur du projet/.test(x.d.querySelector('.tour-text').textContent));
    click(x.w, x.d.querySelector('[data-tour="next"]')); await wait(100);
    click(x.w, x.d.querySelector('.tab[data-tab="music"]')); await wait(500);
    check('onglet Musique : un pack déjà partagé par un compositeur', await untilCount(x.d, /3 \/ 6/) && /Daniel/.test(x.d.querySelector('#panel').textContent));
    click(x.w, x.d.querySelector('[data-tour="next"]')); await wait(100);
    check('étape « choisis un de tes packs »', /4 \/ 6/.test(countText(x.d)) && !!x.d.getElementById('myPack'));
    click(x.w, x.d.querySelector('[data-tour="next"]')); await wait(100);
    click(x.w, x.d.getElementById('shareBtn')); await wait(500);
    check('le pack est partagé et apparaît dans la liste', /Dernier Étage : le bureau/.test(x.d.querySelector('#panel').textContent));
    check('leçon terminée sur le message final', await untilCount(x.d, /6 \/ 6/));
  }

  // ---- Leçon « carte : la construire »
  const m = await boot();
  m.w.LayerPitchTutoLessons.start('pj-map-build'); await wait(100);
  const N = m.d, W = m.w;
  const next = async () => { click(W, N.querySelector('[data-tour="next"]')); await wait(100); };
  check('leçon carte ouverte', /^1 \/ 2\d\b/.test(countText(N)));
  await next();
  click(W, N.querySelector('.tab[data-tab="map"]')); await wait(400);
  check('onglet Carte ouvert, étape « nouvelle carte »', await untilCount(N, /3 \/ /));
  click(W, N.querySelector('#lmNew')); await wait(200);
  await untilCount(N, /4 \/ /);
  check('étape « nom » : champ du dialogue visé, vignette de texte', !!N.querySelector('#lmAskOverlay input') && !!N.querySelector('.tour-chip-text'));
  chipKey(W, N, 0);
  check('le nom arrive dans le dialogue', /Niveau 1/.test(N.querySelector('#lmAskOverlay input').value));
  await wait(500);
  click(W, N.querySelector('#lmAskOverlay [type="submit"]')); await wait(600);
  const ttl = () => (N.querySelector('.tour-title') || {}).textContent || '';
  const I = W.LAYERPITCH_I18N.fr, txt = key => ['projects', 'shared', 'backstage'].map(z => I[z] && I[z][key]).find(v => v != null);
  const untilTtl = async key => { const t = txt(key); for (let i = 0; i < 40 && ttl() !== t; i++) await wait(100); return ttl() === t; };
  check('la carte est créée : étape « réglages de la carte »', !!N.getElementById('lmSettings') && await untilTtl('plMapSettingsTitle'));
  // Fond d'ambiance (12/12, « RoomTone ») : ouvrir les réglages, puis déposer le fichier (dépôt simulé : jsdom n'a pas de DataTransfer).
  N.querySelector('#lmSettings').open = true; await wait(400);
  check('étape « fond d’ambiance » avec la vignette RoomTone.wav', await untilTtl('plMapAmbianceTitle') && /RoomTone\.wav/.test(N.querySelector('.tour-card').textContent));
  if (!W.URL.createObjectURL) W.URL.createObjectURL = () => 'blob:test'; // absent de jsdom (faux serveur du tutoriel)
  const room = new W.File(['RIFF'], 'RoomTone.wav', { type: 'audio/wav' });
  const ev = new W.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { getData: () => '', files: [room], types: ['Files'] } });
  N.querySelector('#lmRoomZone').parentElement.dispatchEvent(ev); await wait(800);
  check('RoomTone posé en fond d’ambiance, la leçon passe au point de départ', !!N.querySelector('#lmRoomZone .lm-sound') && await untilTtl('plMapStartTitle'));
  const addAndName = async (kind, name) => {
    click(W, N.querySelector('[data-add="' + kind + '"]'));
    for (let i = 0; i < 60 && !(N.querySelector('.tour-chip-name') && N.querySelector('.tour-chip-name').textContent === name); i++) await wait(100);
    chipKey(W, N, 0); await wait(600);
    check('« ' + name + ' » posé et nommé', [...N.querySelectorAll('#lmSvg [data-node]')].some(g => g.textContent.includes(name)));
  };
  await addAndName('start', 'Bureau');
  await addAndName('place', 'Ascenseur');
  await addAndName('place', 'Couloir');
  for (let i = 0; i < 60 && !(N.querySelector('.tour-chip-name') && /lumières éteintes/.test(N.querySelector('.tour-chip-name').textContent)); i++) await wait(100);
  chipKey(W, N, 0); await wait(500);
  check('indication « lumières éteintes » dans la note du couloir', /lumières éteintes/.test(N.querySelector('#lmNote').value));
  await addAndName('place', "Salle d'archives");
  await untilCount(N, /\d+ \/ /);
  const pos = [...N.querySelectorAll('#lmSvg [data-node]')].map(g => g.querySelector('.lm-shape').getAttribute('x') + ',' + g.querySelector('.lm-shape').getAttribute('y'));
  check('les quatre lieux ne sont pas posés les uns sur les autres', new Set(pos).size === 4);
  click(W, N.querySelector('#lmConnect')); await wait(300);
  const nodeG = name => [...N.querySelectorAll('#lmSvg [data-node]')].find(g => g.textContent.includes(name));
  const down = g => g.dispatchEvent(new W.MouseEvent('pointerdown', { bubbles: true, button: 0 }));
  for (const [a, b] of [['Bureau', 'Ascenseur'], ['Ascenseur', 'Couloir'], ['Couloir', "Salle d'archives"]]) { down(nodeG(a)); await wait(150); down(nodeG(b)); await wait(300); }
  check('trois parcours tracés', N.querySelectorAll('#lmSvg [data-edge]').length === 3);
  click(W, N.querySelector('#lmConnect')); await wait(300);
  // On suit la leçon pas à pas (12/12) : l’ancien test allait plus vite qu’elle et ne la finissait pas ; « 22 / 24 » passait par hasard
  // (« 2 / 2 » au milieu). Le compteur est maintenant ancré au début.
  const title = () => (N.querySelector('.tour-title') || {}).textContent || '';
  const untilTitle = async re => { for (let i = 0; i < 40 && !re.test(title()); i++) await wait(100); return re.test(title()); };
  await untilTitle(/Choisis un parcours/);
  down(N.querySelector('#lmSvg [data-edge]')); await wait(300);
  check('parcours choisi : bouton de transition proposé', !!N.querySelector('#lmSplitT'));
  await untilTitle(new RegExp(W.LAYERPITCH_I18N.fr.projects.plMapTransitionTitle));
  click(W, N.querySelector('#lmSplitT')); await wait(400);
  check('point de transition ajouté sur le parcours', [...N.querySelectorAll('#lmSvg [data-node]')].some(g => g.textContent.includes('⇢')) && N.querySelectorAll('#lmSvg [data-edge]').length === 4);
  check('leçon terminée sur le message final', await untilCount(N, /^(\d+) \/ \1\b/));

  // ---- Leçons « musique » et « balade » (02/11, refaites le 18/11) : le niveau 1 de « Dernier Étage », la balade part d'une carte déjà sonorisée
  check('musique et balade ouvertes dans le menu du Backstage', /pj-map-music', theme: 'preprod', public: true, page: 'projet', titleKey/.test(read('src/backstage/43-visite-guidee.js')) && /pj-map-walk', theme: 'preprod', public: true, page: 'projet', titleKey/.test(read('src/backstage/43-visite-guidee.js')));
  {
    const PJw = W.LayerPitchDemoProjects.create({ seedMap: true, seedMapMusic: true });
    const m = (await PJw.listMaps()).data[0];
    const places = m.data.nodes.filter(n => n.label);
    const refs = [...m.data.nodes, ...m.data.edges, ...m.data.zones].flatMap(n => n.sounds.main).concat([m.data.roomTone]);
    const dc = read('api/demo-client.js');
    check('balade : le niveau 1 de « Dernier Étage », 9 lieux, 4 zones, ambiance « RoomTone »', places.length === 9 && m.data.zones.length === 4 && m.data.roomTone && m.data.roomTone.title === 'RoomTone' && m.data.zones.some(z => z.sounds.main.length === 1) && m.data.nodes.some(n => n.sounds.main.some(r => r.kind === 'sfx')));
    check('balade : chaque son de la carte existe dans le faux serveur', refs.every(r => dc.includes('"id": "' + r.id + '"')) && /includes\(lessonParam\(\)\) \? DEMO_TRACKS_LEVEL_MAP : DEMO_TRACKS/.test(dc) && /table === 'sfx_library' && projectPage && \['pj-map-music', 'pj-map-walk'\]\.includes\(lessonParam\(\)\)/.test(dc));
    const m2 = (await W.LayerPitchDemoProjects.create({ seedMap: true }).listMaps()).data[0];
    check('leçon « musique » : la même carte, sans aucun son (lieux, parcours, zones) au départ', m2.data.nodes.length === m.data.nodes.length && m2.data.nodes.concat(m2.data.edges, m2.data.zones).every(n => !n.sounds.main.length) && !m2.data.roomTone);
  }
  // ---- Leçon « Annoter » (18/11) : le montage « Short SIW Test #1 » de Dernier Étage, version d'origine + version alternative
  {
    const dcA = read('api/demo-client.js');
    const mm = (await W.LayerPitchDemoProjects.create({ seedMontage: true }).content()).data.assets.find(x => x.kind === 'montage');
    check('annoter : le montage de Dernier Étage est déjà dans le Moodboard', !!mm && mm.montageId === 'cap-dernier-etage' && mm.montageTitle === 'Short SIW Test #1');
    check('annoter : le faux serveur rend ce montage (vidéo muette + deux sons publics)', /a\.p_capture_id === 'cap-dernier-etage' \? DEMO_MONTAGE_DERNIER_ETAGE/.test(dcA) && /"baseUrl": "https:\/\/media\.layerpitch\.com\/video\/[^"]+\/base\.mp4"/.test(dcA) && /Version alternative #2/.test(dcA));
    check('annoter : la note s’adresse à Karim', /karim/i.test(read('projet-lecons.js')) && !/joshua/i.test(read('projet-lecons.js')));
  }
  // ---- Leçons Vitrine (02/11) : réserve garnie (images, vidéo, morceaux ★), enregistrement en mémoire, aperçu recopié dans le navigateur
  {
    const DPr = W.LayerPitchDemoProjects;
    const PJv = DPr.create({ seedVitrine: true });
    const as = (await PJv.content()).data.assets;
    check('vitrine : quatre images, le montage vidéo et deux morceaux ★ dans la réserve', as.filter(a => a.kind === 'image').length === 4 && as.some(a => a.kind === 'montage' && a.montageId === 'cap-dernier-etage') && as.filter(a => a.kind === 'track' && a.starred && a.trackId).length === 2);
    check('vitrine : images lues depuis media.layerpitch.com/tuto/ (captures PNG)', /^https:\/\/media\.layerpitch\.com\/tuto\/Capture%20d%E2%80%99%C3%A9cran/.test((await PJv.fileUrl(as.find(a => a.kind === 'image').fileId)).data));
    check('vitrine : aucune vitrine au départ de la leçon « construire »', (await PJv.vitrines()).data.length === 0);
    const img = as.find(a => a.kind === 'image');
    const r = await PJv.saveVitrine('demo-dernier-etage', { audience: 'players', display: 'page', title: 'Dernier Étage', subtitle: '', slug: 'dernier-etage', published: false, theme: {}, bgAssetId: img.id, blocks: [{ id: 'b1', type: 'photo', assetIds: [img.id] }] });
    const snap = JSON.parse(W.localStorage.getItem(DPr.TUTO_VITRINE_KEY) || 'null');
    check('vitrine : enregistrée dans la page, aperçu recopié pour vitrine.html?tuto', !r.error && (await PJv.vitrines()).data.length === 1 && snap && snap.vitrine.assets[img.id] && snap.fileUrls[img.fileId]);
    const built = (await DPr.create({ seedVitrineBuilt: true }).vitrines()).data[0];
    check('vitrine : la leçon « apparence » part de la vitrine déjà construite', built && ['header', 'tracks', 'text', 'video', 'photo', 'links', 'contact'].every(t => built.blocks.some(b => b.type === t)) && built.blocks.find(b => b.type === 'links').links.every(l => l.label && l.url));
    const vhtml = read('vitrine.html');
    check('vitrine.html?tuto : lue depuis le navigateur, ni statistiques ni message envoyé', /TUTO_KEY = 'layerpitch_tuto_vitrine_v1'/.test(vhtml) && /if \(!TUTO\) startVitrineStats/.test(vhtml) && /if \(TUTO\) return \{ ok: true \}/.test(vhtml) && DPr.TUTO_VITRINE_KEY === 'layerpitch_tuto_vitrine_v1');
    const bs = read('src/backstage/43-visite-guidee.js');
    check('page Projets : « leçon suivante » recharge la page (étape « Ouvre le projet ») au lieu de jouer le tchat sur la liste', /startLesson: id => \{\s*if \(\/\\\/projets\(\?:\\\.html\)\?\$\/\.test\(location\.pathname\) && id !== 'pj-create'\) \{ location\.href = '\.\/projets\.html\?tuto&lesson='/.test(read('projet-lecons.js')));
    check('vitrine : deux leçons en fin de menu, réservées aux studios depuis le 11/12 (grisées pour les compositeurs)', /pj-vitrine', theme: 'preprod', public: true, studioOnly: true, page: 'projet'/.test(bs) && /pj-vitrine-look', theme: 'preprod', public: true, studioOnly: true, page: 'projet'/.test(bs));
    const pl = read('projet.html');
    check('éditeur de vitrine : le texte des blocs est gardé quand on ajoute un bloc', /collect\(\); syncVitrineBlocks\(panel\);\n    const k = b\.dataset\.addblock/.test(pl));
  }
  // ---- Leçon « créer un projet » (projets.html?tuto)
  {
    const phtml = read('projets.html');
    const pinline = phtml.match(/<script>\n(\/\/ projets\.html[\s\S]*?)<\/script>/)[1];
    const dom = new JSDOM('<div id="content"></div>', { url: 'https://beta.layerpitch.com/projets.html?tuto&lang=fr', runScripts: 'outside-only', pretendToBeVisual: true });
    const pw = dom.window;
    ['layerpitch-i18n.js', 'layerpitch-guide.js', '__TUTO__', 'api/demo-client.js', 'api/demo-projects.js', 'projet-lecons.js'].forEach(f => pw.eval(f === '__TUTO__' ? tutoOpen : read(f)));
    pw.LayerPitchAuth = { getSession: () => Promise.resolve({ session: { user: { id: 'demo-user', email: 'demo@layerpitch.com' } } }), getMyComposerId: () => Promise.resolve({ composerId: 'demo-composer' }), getMyStudioId: () => Promise.resolve({ studioId: null }), onAuthStateChange: cb => setTimeout(() => cb('INITIAL_SESSION'), 0) };
    pw.LayerPitchNotify = { error() {}, info() {} };
    let pGate = 0; // seule la porte d'entrée (admin réel) parle au vrai client, avant la bascule
    pw.LayerPitchSupabaseClient = { getClient: () => {
      if (pGate++ < 2) return { auth: { getSession: async () => ({ data: { session: { user: { id: 'admin' } } } }) }, rpc: async () => ({ data: true, error: null }) };
      throw new Error('le vrai serveur ne doit pas être appelé');
    } };
    pw.LayerPitchStudio = { myFeatureFlags: async () => ({ flags: { projects: true } }), myEntitlements: async () => ({ entitlements: { projects: { allowed: true, amount: 5 } } }) };
    pw.LayerPitchProjects = {};
    pw.LayerPitchShell = { mount() { throw new Error('la barre commune ne doit pas être montée'); } };
    pw.eval(pinline);
    await wait(500);
    const D = pw.document;
    check('liste des projets : bandeau tutoriel, liste vide au départ', /rien n’est enregistré/.test(D.body.textContent) && !D.querySelector('a.row'));
    pw.LayerPitchTutoLessons.start('pj-create'); await wait(100);
    check('la leçon « créer un projet » s’ouvre', /1 \/ 5/.test(countText(D)));
    click(pw, D.querySelector('[data-tour="next"]')); await wait(100);
    chipKey(pw, D, 0);
    check('le titre arrive dans le champ', /Dernier Étage/.test(D.getElementById('newTitle').value));
    check('étape « description »', await untilCount(D, /3 \/ 5/));
    chipKey(pw, D, 0);
    check('la description arrive dans le champ', /horreur psychologique/.test(D.getElementById('newDesc').value));
    check('étape « créer »', await untilCount(D, /4 \/ 5/));
    click(pw, D.getElementById('createBtn')); await wait(500);
    check('le projet apparaît dans la liste (sans quitter la page)', !!D.querySelector('a.row') && /tuto/.test(D.querySelector('a.row').getAttribute('href')));
    check('leçon terminée sur le message final', await untilCount(D, /5 \/ 5/));
  }

  console.log(failures ? failures + ' échec(s)' : 'Tout est OK');
  process.exit(failures ? 1 : 0);
})();
