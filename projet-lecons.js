/* projet-lecons.js — leçons guidées « Préproduction » de l'espace Projet (projet.html?tuto), 20/10.
 *
 * Utilise le moteur partagé layerpitch-guide.js (le même que les leçons du Backstage). La page projet.html fournit son
 * contexte à init() : { tr, S, $ } (traduction, état de la page, accès aux éléments). Chaque leçon travaille sur le Projet
 * fictif « Music City » (api/demo-projects.js) : rien n'est enregistré, tout repart de zéro au rechargement.
 *
 * Le kit de chaque leçon (textes à déposer, liens) est déclaré en tête : à compléter avec les vrais liens quand ils
 * seront fournis ; une étape qui dépend d'un kit encore vide est sautée (skip).
 */
(function () {
  // Références musicales à déposer dans le Moodboard (une par service, pour montrer la reconnaissance automatique).
  // Format : { label, value (adresse) }. Décidé le 20/10 : un lien YouTube et un lien Spotify ; choisis le 02/11 pour « Music City »
  // (refait le 18/11 pour « Dernier Étage » : Chernobyl en YouTube, Silent Hill 2 en Spotify). Image du Moodboard : LESSON_IMAGES.
  const LESSON_LINKS = [
    { label: 'Chernobyl : « Bridge of Death » (YouTube)', value: 'https://www.youtube.com/watch?v=aM_HhU_CV44' },
    { label: 'Silent Hill 2 : bande originale (Spotify)', value: 'https://open.spotify.com/album/5XjZ6xhbPbALPVGd5Zx0Cw' },
  ];
  // Image du Moodboard (12/12) : bureau de nuit de « Dernier Étage », générée pour la leçon et téléversée par Jules-Antoine.
  const LESSON_IMAGES = [{ label: 'Dernier Etage.jpg', name: 'Dernier Etage.jpg', url: 'https://media.layerpitch.com/tuto/Dernier%20Etage.jpg' }];

  // Sons d'exemple de la carte : { label, name, url }. Fond d'ambiance général : les étapes sont sautées si la liste est vide.
  // Musique de la carte (02/11) : celle que Jules-Antoine a posée sur sa carte « Music City » (WALK_MAP dans api/demo-projects.js).
  // 12/12 : « RoomTone », déjà l'ambiance de fond de la carte du projet de démo « Dernier Étage » (media.layerpitch.com/tuto/RoomTone.wav).
  const MAP_AMBIANCE = [{ label: 'RoomTone.wav', name: 'RoomTone.wav', url: 'https://media.layerpitch.com/tuto/RoomTone.wav' }];
  const WALK_MAP = (window.LayerPitchDemoProjects && window.LayerPitchDemoProjects.WALK_MAP) || null;

  const LESSON_THEME_ID = 'preprod';
  // Leçons de cette page, dans l'ordre du menu. Les textes sont dans la zone « projects » de layerpitch-i18n.js.
  const LESSON_LIST = [
    { id: 'pj-create', theme: LESSON_THEME_ID, page: 'projets', titleKey: 'plCreateTitle', descKey: 'plCreateDesc' },
    { id: 'pj-chat', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plChatTitle', descKey: 'plChatDesc' },
    { id: 'pj-moodboard', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plBoardTitle', descKey: 'plBoardDesc' },
    { id: 'pj-music', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plMusicTitle', descKey: 'plMusicDesc' },
    { id: 'pj-map-build', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plMapBuildTitle', descKey: 'plMapBuildDesc' },
    { id: 'pj-map-music', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plMapMusicTitle', descKey: 'plMapMusicDesc' },
    { id: 'pj-map-walk', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plMapWalkTitle', descKey: 'plMapWalkDesc' },
    // « bientôt » tant que les deux vidéos de « Music City » (music-city-gameplay-musique1/2.mp4) ne sont pas en ligne (media.layerpitch.com/tuto/).
    { id: 'pj-annotate', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plAnnTitle', descKey: 'plAnnDesc' },
    // Vitrine (02/11), tout à la fin : la construire, puis son apparence.
    { id: 'pj-vitrine', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plVitTitle', descKey: 'plVitDesc' },
    { id: 'pj-vitrine-look', theme: LESSON_THEME_ID, page: 'projet', titleKey: 'plLookTitle', descKey: 'plLookDesc' },
  ];

  function init(ctx) {
    const { S, $ } = ctx;
    const hasText = id => !!($(id) && $(id).value.trim().length > 1);
    const secMsgCount = () => (S.secMsgs || []).length;
    // ---- Carte de niveau : retrouver un élément du dessin par son nom (le dessin est refait à chaque geste) ----
    const nodeEls = () => [...document.querySelectorAll('#lmSvg [data-node]')];
    // Nom entier d'abord (data-label) : le dessin coupe les noms longs (« Poste de… » sur le losange de départ).
    const nodeEl = label => nodeEls().find(g => g.dataset.label === label) || nodeEls().find(g => (g.dataset.label || g.textContent).includes(label)) || null;
    const nodeCount = () => nodeEls().length;
    const edgeCount = () => document.querySelectorAll('#lmSvg [data-edge]').length;
    const isHere = label => { const g = nodeEl(label); return !!(g && g.classList.contains('here')); };
    const linking = () => !!document.querySelector('#lmSvg .link-from');
    // Cible d'un trait à tracer : le premier lieu tant qu'aucun n'est choisi, puis le second.
    const linkTarget = (a, b) => () => (linking() ? nodeEl(b) : nodeEl(a));
    const label = (text) => ({ kind: 'text', label: text, value: text });
    const labelStep = (name, text) => ({ selector: '#lmLabel', titleKey: 'plMapLabelTitle', textKey: 'plMapLabelText', textVars: { name: text }, done: () => !!nodeEl(text), drops: [label(text)] });
    const hasAmbiance = () => MAP_AMBIANCE.length > 0;
    const fileDrops = list => list.map(f => ({ kind: 'file', label: f.label, url: f.url, name: f.name }));
    // Bulles de leçon : même moteur que le Backstage, textes cherchés dans la page, puis dans la zone du Backstage
    // (boutons « Suivant », « Quitter »…) puis en français.
    function tr(key, vars) {
      const I = window.LAYERPITCH_I18N || { fr: {}, en: {} };
      const zones = l => [I[l] && I[l].projects, I[l] && I[l].shared, I[l] && I[l].backstage];
      let s = null;
      for (const l of [ctx.lang, 'fr']) { for (const z of zones(l)) { if (z && z[key] != null) { s = z[key]; break; } } if (s != null) break; }
      if (s == null) s = key;
      if (vars) Object.keys(vars).forEach(k => { s = s.split('{' + k + '}').join(vars[k]); });
      return s;
    }
    const lessons = {
      'pj-create': [
        { titleKey: 'plCreateWelcomeTitle', textKey: 'plCreateWelcomeText' },
        { selector: '#newTitle', titleKey: 'plCreateNameTitle', textKey: 'plCreateNameText', done: () => hasText('newTitle'),
          drops: [{ kind: 'text', label: 'Dernier Étage', value: 'Dernier Étage' }] },
        { selector: '#newDesc', titleKey: 'plCreateDescTitle', textKey: 'plCreateDescText', done: () => hasText('newDesc'),
          drops: [{ kind: 'text', label: 'Jeu d’horreur psychologique sur le burn-out en entreprise.', value: 'Jeu d’horreur psychologique sur le burn-out en entreprise.' }] },
        { selector: '#createBtn', titleKey: 'plCreateBtnTitle', textKey: 'plCreateBtnText', clickDone: true, done: () => !!document.querySelector('a.row') },
        { selector: 'a.row', titleKey: 'plCreateDoneTitle', textKey: 'plCreateDoneText', final: true },
      ],
      // Arrivée depuis le Backstage pour une leçon du projet : on ouvre le projet d'exemple, la leçon demandée démarre à l'intérieur.
      'pj-open': [
        { selector: 'a.row', titleKey: 'plOpenTitle', textKey: 'plOpenText', clickDone: true },
      ],
      'pj-chat': [
        { titleKey: 'plChatWelcomeTitle', textKey: 'plChatWelcomeText' },
        { selector: '#newMsg', titleKey: 'plChatWriteTitle', textKey: 'plChatWriteText', done: () => hasText('newMsg'),
          drops: [{ kind: 'text', label: 'On valide la version A pour jeudi ?', value: 'On valide la version A pour jeudi ?' }] },
        { selector: '#sendBtn', titleKey: 'plChatSendTitle', textKey: 'plChatSendText', clickDone: true },
        { selector: '#chanSel', titleKey: 'plChatChannelTitle', textKey: 'plChatChannelText', done: () => !!S.chan },
        { selector: '#newMsg', titleKey: 'plChatSectionWriteTitle', textKey: 'plChatSectionWriteText', done: () => hasText('newMsg'),
          drops: [{ kind: 'text', label: 'Pour le test de jeudi, on compare A et B sur la même image.', value: 'Pour le test de jeudi, on compare A et B sur la même image.' }] },
        { selector: '#sendBtn', titleKey: 'plChatSendTitle', textKey: 'plChatSectionSendText', done: () => secMsgCount() > 0 },
        { titleKey: 'plChatDoneTitle', textKey: 'plChatDoneText', final: true },
      ],
      'pj-music': [
        { titleKey: 'plMusicWelcomeTitle', textKey: 'plMusicWelcomeText' },
        { selector: '.tab[data-tab="music"]', titleKey: 'plMusicTabTitle', textKey: 'plMusicTabText', done: () => S.tab === 'music' },
        { selector: () => document.querySelector('#panel .list-row'), titleKey: 'plMusicSharedTitle', textKey: 'plMusicSharedText' },
        { selector: '#myPack', titleKey: 'plMusicPickTitle', textKey: 'plMusicPickText' },
        { selector: '#shareBtn', titleKey: 'plMusicShareTitle', textKey: 'plMusicShareText', clickDone: true, done: () => (S.content.packs || []).some(p => p.mine) },
        { titleKey: 'plMusicDoneTitle', textKey: 'plMusicDoneText', final: true },
      ],
      // Annoter un montage vidéo (21/10, suite de la leçon « Versioning » du Backstage) : onglet Vidéos, choisir la version, noter à un
      // instant (la note retient l'instant ET la version regardée), l'adresser au studio.
      'pj-annotate': [
        { titleKey: 'plAnnWelcomeTitle', textKey: 'plAnnWelcomeText' },
        { selector: '.tab[data-tab="videos"]', titleKey: 'plAnnTabTitle', textKey: 'plAnnTabText', done: () => S.tab === 'videos' },
        // Chaque geste est exigé (05/11) : la version alternative, la pause quand la 2e couche arrive (~17 s, photocopieuse), la note adressée à Karim.
        { selector: '#montageGrid .lp-video-versions select', titleKey: 'plAnnVersionTitle', textKey: 'plAnnVersionText',
          done: () => { const sel = document.querySelector('#montageGrid .lp-video-versions select'); return !!(sel && sel.value && sel.value !== 'original'); } },
        { selector: '#montageGrid video', titleKey: 'plAnnPlayTitle', textKey: 'plAnnPlayText',
          done: () => { const v = document.querySelector('#montageGrid video'); return !!(v && v.paused && v.currentTime >= 16 && v.currentTime <= 22); } },
        { selector: '#montageGrid [data-act="notes"]', titleKey: 'plAnnOpenTitle', textKey: 'plAnnOpenText',
          done: () => !!document.querySelector('#montageGrid [data-role="noteHere"]') },
        { selector: '#montageGrid [data-role="noteHere"]', titleKey: 'plAnnHereTitle', textKey: 'plAnnHereText',
          done: () => { const l = document.querySelector('#montageGrid [data-role="noteAtLabel"]'); return !!(l && l.textContent.trim()); } },
        { selector: '#montageGrid [data-role="noteBody"]', titleKey: 'plAnnBodyTitle', textKey: 'plAnnBodyText',
          done: () => { const t = document.querySelector('#montageGrid [data-role="noteBody"]'); return !!(t && t.value.trim().length > 3); },
          drops: [label('Ici, la deuxième couche entre pile à la photocopieuse : on la voudrait un peu plus tôt.')] },
        { selector: '#montageGrid [data-role="noteTo"]', titleKey: 'plAnnToTitle', textKey: 'plAnnToText',
          done: () => { const sel = document.querySelector('#montageGrid [data-role="noteTo"]'); const o = sel && sel.selectedOptions && sel.selectedOptions[0]; return !!(o && /karim/i.test(o.textContent)); } },
        { selector: '#montageGrid [data-role="noteAdd"]', titleKey: 'plAnnAddTitle', textKey: 'plAnnAddText',
          done: () => !!document.querySelector('#montageGrid [data-note]') },
        { titleKey: 'plAnnDoneTitle', textKey: 'plAnnDoneText', final: true },
      ],
      'pj-moodboard': [
        { titleKey: 'plBoardWelcomeTitle', textKey: 'plBoardWelcomeText' },
        { selector: '.tab[data-tab="board"]', titleKey: 'plBoardTabTitle', textKey: 'plBoardTabText', done: () => S.tab === 'board' },
        { selector: '#addKind', titleKey: 'plBoardKindTitle', textKey: 'plBoardKindText', done: () => $('addKind') && $('addKind').value === 'note' },
        { selector: '#fTitle', titleKey: 'plBoardNoteTitleTitle', textKey: 'plBoardNoteTitleText', done: () => hasText('fTitle'),
          drops: [{ kind: 'text', label: 'La photocopieuse', value: 'La photocopieuse' }] },
        { selector: '#fBody', titleKey: 'plBoardNoteBodyTitle', textKey: 'plBoardNoteBodyText', done: () => hasText('fBody'),
          drops: [{ kind: 'text', label: 'Un bruit régulier et mécanique qui rythme la journée de bureau.', value: 'Un bruit régulier et mécanique qui rythme la journée de bureau.' }] },
        { selector: '#addBtn', titleKey: 'plBoardAddTitle', textKey: 'plBoardAddText', clickDone: true },
        // Déposer un lien (YouTube, Spotify…) : reconnu automatiquement, lecteur intégré. Sauté tant que le kit est vide.
        { selector: '#grid', titleKey: 'plBoardLinkTitle', textKey: 'plBoardLinkText', skip: () => !LESSON_LINKS.length,
          done: () => (S.content.assets || []).some(a => a.url && LESSON_LINKS.some(l => l.value === a.url)),
          drops: LESSON_LINKS.map(l => ({ kind: 'link', label: l.label, value: l.value })) },
        // Déposer une image : elle devient un objet du Projet et apparaît dans le tableau (sauté tant que le fichier n'est pas fourni).
        { selector: '#grid', titleKey: 'plBoardImageTitle', textKey: 'plBoardImageText', skip: () => !LESSON_IMAGES.length,
          done: () => (S.content.assets || []).some(a => a.kind === 'image'), drops: LESSON_IMAGES.map(f => ({ kind: 'file', label: f.label, url: f.url, name: f.name })) },
        { selector: '#secNav', titleKey: 'plBoardSectionTitle', textKey: 'plBoardSectionText', done: () => !!S.sections && S.sel !== 'all' && S.sel !== 'none' },
        { titleKey: 'plBoardDoneTitle', textKey: 'plBoardDoneText', final: true },
      ],
    };

    lessons['pj-map-build'] = [
      { titleKey: 'plMapWelcomeTitle', textKey: 'plMapWelcomeText' },
      { selector: '.tab[data-tab="map"]', titleKey: 'plMapTabTitle', textKey: 'plMapTabText', done: () => S.tab === 'map' },
      { selector: '#lmNew', titleKey: 'plMapNewTitle', textKey: 'plMapNewText', clickDone: true },
      { selector: '#lmAskOverlay input', titleKey: 'plMapNameTitle', textKey: 'plMapNameText', done: () => { const i = document.querySelector('#lmAskOverlay input'); return !!i && i.value.trim().length > 1; },
        drops: [label('Niveau 1 : le bureau, le couloir, les archives')] },
      { selector: '#lmAskOverlay [type="submit"]', titleKey: 'plMapCreateTitle', textKey: 'plMapCreateText', done: () => !!$('lmSettings') },
      // Ambiance générale : un fond sonore qui tourne sous toute la carte (sauté tant que le fichier n'est pas fourni).
      { selector: '#lmSettings summary', titleKey: 'plMapSettingsTitle', textKey: 'plMapSettingsText', skip: () => !hasAmbiance(), done: () => !!($('lmSettings') && $('lmSettings').open) },
      { selector: '#lmRoomZone', titleKey: 'plMapAmbianceTitle', textKey: 'plMapAmbianceText', skip: () => !hasAmbiance(), done: () => !!document.querySelector('#lmRoomZone .lm-sound'), drops: fileDrops(MAP_AMBIANCE) },
      // Les lieux (18/11, carte du projet de démo « Dernier Étage ») : le bureau au départ, l'ascenseur, le couloir, la salle d'archives.
      { selector: '[data-add="start"]', titleKey: 'plMapStartTitle', textKey: 'plMapStartText', done: () => nodeCount() >= 1 },
      labelStep('start', 'Bureau'),
      { selector: '[data-add="place"]', titleKey: 'plMapPlaceTitle', textKey: 'plMapPlaceText', done: () => nodeCount() >= 2 },
      labelStep('lift', 'Ascenseur'),
      { selector: '[data-add="place"]', titleKey: 'plMapPlace2Title', textKey: 'plMapPlace2Text', done: () => nodeCount() >= 3 },
      labelStep('hall', 'Couloir'),
      { selector: '#lmNote', titleKey: 'plMapManorNoteTitle', textKey: 'plMapManorNoteText', done: () => !!($('lmNote') && /lumières éteintes/i.test($('lmNote').value)),
        drops: [{ kind: 'text', label: 'On déambule, lumières éteintes. Un seul drone.', value: 'On déambule, lumières éteintes. Un seul drone.' }] },
      { selector: '[data-add="place"]', titleKey: 'plMapPlace3Title', textKey: 'plMapPlace3Text', done: () => nodeCount() >= 4 },
      labelStep('archives', "Salle d'archives"),
      // Les parcours : relier les lieux.
      { selector: '#lmConnect', titleKey: 'plMapConnectTitle', textKey: 'plMapConnectText', done: () => !!($('lmConnect') && $('lmConnect').classList.contains('primary')) },
      { selector: linkTarget('Bureau', 'Ascenseur'), titleKey: 'plMapLink1Title', textKey: 'plMapLink1Text', done: () => edgeCount() >= 1 },
      { selector: linkTarget('Ascenseur', 'Couloir'), titleKey: 'plMapLink2Title', textKey: 'plMapLink2Text', done: () => edgeCount() >= 2 },
      { selector: linkTarget('Couloir', "Salle d'archives"), titleKey: 'plMapLink3Title', textKey: 'plMapLink3Text', done: () => edgeCount() >= 3 },
      { selector: '#lmConnect', titleKey: 'plMapDisconnectTitle', textKey: 'plMapDisconnectText', done: () => !($('lmConnect') && $('lmConnect').classList.contains('primary')) },
      // Un point de transition sur un parcours : le fichier qui se jouera quand on le traverse.
      { selector: () => document.querySelector('#lmSvg [data-edge]'), titleKey: 'plMapEdgeTitle', textKey: 'plMapEdgeText', done: () => !!$('lmSplitT') },
      { selector: '#lmSplitT', titleKey: 'plMapTransitionTitle', textKey: 'plMapTransitionText', done: () => nodeEls().some(g => g.textContent.includes('⇢')) },
      { titleKey: 'plMapBuildDoneTitle', textKey: 'plMapBuildDoneText', final: true },
    ];
    // Leçons « musique » (glisser la musique de chaque lieu et de chaque zone) et « balade » (la carte a déjà sa musique, voir seedMapMusic).
    // L'onglet Carte d'abord : la carte d'exemple s'y ouvre toute seule.
    const mapTabStep = { selector: '.tab[data-tab="map"]', titleKey: 'plMapTabTitle', textKey: 'plMapTabText', done: () => S.tab === 'map' && !!document.querySelector('#lmSvg') };
    // On glisse chaque morceau de la bibliothèque (à gauche) sur sa ville, puis les pas sur les chemins, puis l'ambiance de fond.
    const libItem = title => () => [...document.querySelectorAll('#lmLib .lm-sound')].find(el => { const t = el.querySelector('.lm-t'); return t && t.textContent === title; }) || null;
    const edgeEl = id => document.querySelector(`#lmSvg [data-edge="${id}"]`);
    const W = WALK_MAP || { nodes: [], edges: [], zones: [], roomTone: null };
    const placeName = id => { const n = W.nodes.find(x => x.id === id); return n ? n.label : ''; };
    const zoneEl = id => () => document.querySelector(`#lmSvg g[data-zone="${id}"]`);
    const zoneName = id => { const z = (W.zones || []).find(x => x.id === id); return z ? z.label : ''; };
    const zoneHas = id => () => { const g = zoneEl(id)(); return !!g && /♪/.test(g.textContent); };
    const zoneHere = id => () => { const g = zoneEl(id)(); return !!g && g.classList.contains('here'); };
    const nodeById = id => W.nodes.find(x => x.id === id);
    const soundOf = x => (x && x.sounds && x.sounds.main && x.sounds.main[0]) || null;
    const libTabStep = kind => ({ selector: `#lmLib [data-lt="${kind}"]`, titleKey: kind === 'sfx' ? 'plMapMusicSfxTabTitle' : 'plMapMusicTrackTabTitle', textKey: kind === 'sfx' ? 'plMapMusicSfxTabText' : 'plMapMusicTrackTabText',
      done: () => { const b = document.querySelector(`#lmLib [data-lt="${kind}"]`); return !!(b && b.classList.contains('primary')); } });
    // Musique du niveau 1 (18/11) : le morceau du bureau sur le poste de travail, le Sfx de l'ascenseur, un drone par zone (archives, salle secrète),
    // le son du parcours couloir -> archives, puis l'ambiance de fond (« RoomTone », qui sert aussi de son de parcours).
    const nodeDrop = (id, kindTab) => { const n = nodeById(id), r = soundOf(n); return r ? [{ selector: libItem(r.title), titleKey: 'plMapMusicDropTitle', textKey: 'plMapMusicDropText',
      textVars: { name: n.label, track: r.title }, done: () => { const g = nodeEl(n.label); return !!g && /♪/.test(g.textContent); } }] : []; };
    const zoneDrop = id => { const z = (W.zones || []).find(x => x.id === id), r = soundOf(z); return r ? [{ selector: libItem(r.title), titleKey: 'plMapMusicZoneTitle', textKey: 'plMapMusicZoneText',
      textVars: { name: z.label, track: r.title }, done: zoneHas(id) }] : []; };
    const edgeDrop = id => { const e = W.edges.find(x => x.id === id), r = soundOf(e); return r ? [{ selector: libItem(r.title), titleKey: 'plMapMusicPathTitle', textKey: 'plMapMusicPathText',
      textVars: { from: placeName(e.from), to: placeName(e.to), track: r.title }, done: () => { const g = edgeEl(e.id); return !!g && /♪/.test(g.textContent); } }] : []; };
    lessons['pj-map-music'] = [
      { titleKey: 'plMapMusicWelcomeTitle', textKey: 'plMapMusicWelcomeText' },
      mapTabStep,
      ...nodeDrop('poste'),
      libTabStep('sfx'),
      ...nodeDrop('ascenseur'),
      libTabStep('track'),
      ...zoneDrop('z-archives'),
      ...zoneDrop('z-secrete'),
      ...edgeDrop('e5'),
      ...(W.roomTone ? [
        { selector: '#lmSettings > summary', titleKey: 'plMapMusicRoomOpenTitle', textKey: 'plMapMusicRoomOpenText', done: () => !!($('lmSettings') && $('lmSettings').open) },
        { selector: libItem(W.roomTone.title), titleKey: 'plMapMusicRoomTitle', textKey: 'plMapMusicRoomText', textVars: { track: W.roomTone.title },
          done: () => !!($('lmRoomZone') && $('lmRoomZone').querySelector('.lm-t') && $('lmRoomZone').querySelector('.lm-t').textContent === W.roomTone.title) },
      ] : []),
      { titleKey: 'plMapMusicDoneTitle', textKey: 'plMapMusicDoneText', final: true },
    ];
    lessons['pj-map-walk'] = [
      { titleKey: 'plMapWalkWelcomeTitle', textKey: 'plMapWalkWelcomeText' },
      mapTabStep,
      { selector: '#lmPlay', titleKey: 'plMapWalkStartTitle', textKey: 'plMapWalkStartText', done: () => !!document.querySelector('#lmCanvas.playing') },
      { selector: () => nodeEl('Poste de travail'), titleKey: 'plMapWalkCabinTitle', textKey: 'plMapWalkCabinText', done: () => isHere('Poste de travail') },
      { selector: () => nodeEl('Ascenseur'), titleKey: 'plMapWalkForestTitle', textKey: 'plMapWalkForestText', done: () => isHere('Ascenseur') },
      { selector: zoneEl('z-archives'), titleKey: 'plMapWalkManorTitle', textKey: 'plMapWalkManorText', done: zoneHere('z-archives') },
      { titleKey: 'plMapWalkDoneTitle', textKey: 'plMapWalkDoneText', final: true },
    ];

    // ---- Vitrine (02/11) : le brouillon en cours (S.vitrineDraft), et la carte de chacun de ses blocs (le dernier bloc de ce type) ----
    const DP = window.LayerPitchDemoProjects || {};
    const draft = () => S.vitrineDraft;
    const hasBlock = type => !!(draft() && draft().blocks.some(b => b.type === type));
    const vbEl = type => { const d = draft(); const b = d && d.blocks.filter(x => x.type === type).pop(); return b ? document.querySelector(`[data-vb="${b.id}"]`) : null; };
    const vbField = (type, f) => () => { const r = vbEl(type); return r && r.querySelector(`[data-f="${f}"]`); };
    const vbHas = (type, f) => { const el = vbField(type, f)(); return !!(el && el.value.trim().length > 1); };
    const pickedMontage = () => { const d = draft(); const b = d && d.blocks.filter(x => x.type === 'video').pop(); return !!(b && (b.assetIds || []).some(id => (S.content.assets || []).some(a => a.id === id && a.kind === 'montage'))); };
    const picked = type => { const d = draft(); const b = d && d.blocks.filter(x => x.type === type).pop(); return b ? (b.assetIds || []).length : 0; };
    const linkRows = () => { const r = vbEl('links'); return r ? r.querySelectorAll('[data-link]').length : 0; };
    const linkUrl = j => () => { const r = vbEl('links'); const row = r && r.querySelector(`[data-link="${j}"]`); return row && row.querySelector('[data-f="url"]'); };
    const linkHas = j => { const el = linkUrl(j)(); return !!(el && /^https:\/\//.test(el.value.trim())); };
    const LINKS = DP.SHOWCASE_LINKS || [];
    const linkName = j => () => { const r = vbEl('links'); const row = r && r.querySelector(`[data-link="${j}"]`); return row && row.querySelector('[data-f="label"]'); };
    // Un lien = son nom (sinon la vitrine affiche l'adresse brute), puis son adresse.
    const linkStep = (j, titleKey, textKey, name) => [
      { selector: linkName(j), titleKey: 'plVitLinkNameTitle', textKey: 'plVitLinkNameText', textVars: { name }, done: () => { const el = linkName(j)(); return !!(el && el.value.trim()); },
        drops: [{ kind: 'text', label: name, value: name }] },
      { selector: linkUrl(j), titleKey, textKey, done: () => linkHas(j), drops: LINKS[j] ? [{ kind: 'link', label: LINKS[j], value: LINKS[j] }] : [] }];
    const moreLink = n => ({ selector: () => { const r = vbEl('links'); return r && r.querySelector('[data-addlink]'); }, titleKey: 'plVitLinkMoreTitle', textKey: 'plVitLinkMoreText', done: () => linkRows() >= n });
    const showcaseTab = { selector: '.tab[data-tab="showcase"]', titleKey: 'plVitTabTitle', textKey: 'plVitTabText', done: () => S.tab === 'showcase' && !!document.querySelector('[data-new]') };
    const saveStep = { selector: '#vSave', titleKey: 'plVitSaveTitle', textKey: 'plVitSaveText', done: () => !draft() && (S.vitrines || []).length > 0 };
    // L'aperçu s'ouvre dans un nouvel onglet (vitrine.html?tuto) : la vitrine y est relue depuis le navigateur.
    const previewStep = { selector: 'a[href*="vitrine.html?id="]', titleKey: 'plVitPreviewTitle', textKey: 'plVitPreviewText', clickDone: true };
    lessons['pj-vitrine'] = [
      { titleKey: 'plVitWelcomeTitle', textKey: 'plVitWelcomeText' },
      showcaseTab,
      { selector: '[data-new="players"]', titleKey: 'plVitNewTitle', textKey: 'plVitNewText', done: () => !!draft() },
      { selector: '#vSub', titleKey: 'plVitSubTitle', textKey: 'plVitSubText', done: () => hasText('vSub'),
        drops: [{ kind: 'text', label: 'Un jeu d’horreur psychologique : le burn-out, étage par étage.', value: 'Un jeu d’horreur psychologique : le burn-out, étage par étage.' }] },
      { selector: '#vSlug', titleKey: 'plVitSlugTitle', textKey: 'plVitSlugText', done: () => hasText('vSlug'), drops: [{ kind: 'text', label: 'dernier-etage', value: 'dernier-etage' }] },
      { selector: () => vbEl('tracks'), titleKey: 'plVitTracksTitle', textKey: 'plVitTracksText' },
      { selector: '[data-addblock="text"]', titleKey: 'plVitAddTextTitle', textKey: 'plVitAddTextText', done: () => hasBlock('text') },
      { selector: vbField('text', 'title'), titleKey: 'plVitTextTitleTitle', textKey: 'plVitTextTitleText', done: () => vbHas('text', 'title'), drops: [{ kind: 'text', label: 'Le pitch', value: 'Le pitch' }] },
      { selector: vbField('text', 'content'), titleKey: 'plVitTextBodyTitle', textKey: 'plVitTextBodyText', done: () => vbHas('text', 'content'),
        drops: DP.SHOWCASE_PITCH ? [{ kind: 'text', label: DP.SHOWCASE_PITCH, value: DP.SHOWCASE_PITCH }] : [] },
      { selector: '[data-addblock="video"]', titleKey: 'plVitAddVideoTitle', textKey: 'plVitAddVideoText', done: () => hasBlock('video') },
      { selector: () => vbEl('video'), titleKey: 'plVitPickVideoTitle', textKey: 'plVitPickVideoText', done: pickedMontage },
      { selector: '[data-addblock="photo"]', titleKey: 'plVitAddPhotoTitle', textKey: 'plVitAddPhotoText', done: () => hasBlock('photo') },
      { selector: () => vbEl('photo'), titleKey: 'plVitPickPhotoTitle', textKey: 'plVitPickPhotoText', done: () => picked('photo') >= 4 },
      { selector: '[data-addblock="links"]', titleKey: 'plVitAddLinksTitle', textKey: 'plVitAddLinksText', done: () => hasBlock('links') },
      ...linkStep(0, 'plVitLink1Title', 'plVitLink1Text', 'Instagram'),
      moreLink(2),
      ...linkStep(1, 'plVitLink3Title', 'plVitLink3Text', 'Steam'),
      { selector: '[data-addblock="contact"]', titleKey: 'plVitAddContactTitle', textKey: 'plVitAddContactText', done: () => hasBlock('contact') },
      saveStep,
      previewStep,
      { titleKey: 'plVitDoneTitle', textKey: 'plVitDoneText', final: true },
    ];
    // Apparence : la vitrine de la leçon précédente est déjà là (seedVitrineBuilt).
    const textBlockAp = sel => () => { const r = vbEl('text'); return r && r.querySelector(sel); };
    lessons['pj-vitrine-look'] = [
      { titleKey: 'plLookWelcomeTitle', textKey: 'plLookWelcomeText' },
      showcaseTab,
      { selector: '[data-edit]', titleKey: 'plLookEditTitle', textKey: 'plLookEditText', done: () => !!draft() },
      { selector: '#vFont', titleKey: 'plLookFontTitle', textKey: 'plLookFontText', done: () => !!($('vFont') && $('vFont').value !== 'default') },
      { selector: '[data-theme="titleColor"]', titleKey: 'plLookColorTitle', textKey: 'plLookColorText', done: () => { const i = document.querySelector('[data-theme="titleColor"]'); return !!(i && i.value.toLowerCase() !== '#24262b'); } },
      { selector: '#vBg', titleKey: 'plLookBgTitle', textKey: 'plLookBgText', done: () => !!($('vBg') && $('vBg').value) },
      { selector: '#vBgOp', titleKey: 'plLookOpacityTitle', textKey: 'plLookOpacityText', done: () => !!($('vBgOp') && Number($('vBgOp').value) <= 0.2) },
      { selector: '#vSep', titleKey: 'plLookSepTitle', textKey: 'plLookSepText', done: () => !!($('vSep') && $('vSep').checked) },
      { selector: textBlockAp('details > summary'), titleKey: 'plLookBlockTitle', textKey: 'plLookBlockText', done: () => { const d = textBlockAp('details')(); return !!(d && d.open); } },
      { selector: () => { const c = textBlockAp('[data-apon="bgColor"]')(); return c && c.closest('label'); }, titleKey: 'plLookBlockBgTitle', textKey: 'plLookBlockBgText',
        done: () => { const c = textBlockAp('[data-apon="bgColor"]')(); return !!(c && c.checked); } },
      saveStep,
      previewStep,
      { titleKey: 'plLookDoneTitle', textKey: 'plLookDoneText', final: true },
    ];
    // 2e bulle (02/11) : « Ce qu’on va construire », le schéma du résultat final (layerpitch-lesson-previews.js), juste après l’accueil.
    const PV = window.LayerPitchLessonPreviews;
    if (PV) Object.keys(lessons).forEach(id => { if (PV.has(id)) lessons[id].splice(1, 0, PV.step(id)); });

    const G = window.LayerPitchGuide.create({
      tr,
      cardTop: step => visitTop(step),
      cardExtras: step => visitExtras(step) + (step.emptyTab ? `<p class="tour-empty-note">${tr('stPjEmptyNote')}</p>` : '') + (step.preview && PV ? PV.html(step.preview, tr) : '')
        + (step.emptyTab ? `<p><a class="tour-demo-link" href="./projet.html?demo&tab=${encodeURIComponent(step.emptyTab)}&lang=${encodeURIComponent(ctx.lang || 'fr')}" target="_blank" rel="noopener">${tr('stPjDemoLink')} ↗</a></p>` : ''),
      textVars: step => step.textVars || {},
      nextLesson: lessonId => {
        const i = LESSON_LIST.findIndex(l => l.id === lessonId), next = i >= 0 ? LESSON_LIST[i + 1] : null;
        return next ? { lesson: next, n: i + 1 + 1 } : null;
      },
      // Sur la page « Projets » (liste), seule « Créer un projet » se joue sur place ; les autres leçons se jouent DANS le projet :
      // on recharge la page avec ?lesson=<id>, qui commence par l'étape « Ouvre le projet » (leçon pj-open).
      startLesson: id => {
        if (/\/projets(?:\.html)?$/.test(location.pathname) && id !== 'pj-create') { location.href = './projets.html?tuto&lesson=' + encodeURIComponent(id) + '&lang=' + encodeURIComponent(ctx.lang || 'fr'); return; }
        start(id);
      },
      // Fin de la visite de la démo : le tutoriel complet (Projet d'exemple « Music City ») s'ouvre dans un nouvel onglet.
      choiceAction: action => {
        if (action === 'visitBack') { const c = visitCtx(); try { sessionStorage.removeItem('lp_visit_ctx'); } catch (e) { /* stockage indisponible */ } location.href = c.from ? './projet.html?id=' + encodeURIComponent(c.from) + '&lang=' + encodeURIComponent(ctx.lang || 'fr') : './projets.html?lang=' + encodeURIComponent(ctx.lang || 'fr'); return; }
        if (action === 'visitStay') return;
        if (action === 'tuto') window.open('./tutoriels.html?lang=' + encodeURIComponent(ctx.lang || 'fr'), '_blank', 'noopener'); },
      onLessonDone: id => { try { const d = JSON.parse(localStorage.getItem('layerpitch_lessons_done_v1') || '{}'); d[id] = true; localStorage.setItem('layerpitch_lessons_done_v1', JSON.stringify(d)); } catch (e) { /* stockage indisponible */ } },
    });
    // Visite du projet d'exemple « Music City » (14/11) : proposée en fin de la visite de la page Projets (projets.html). Onglet par onglet, sans
    // geste obligatoire ; mêmes bulles que les visites de section du Backstage (kind « tour »), elle finit sur « suivre le tutoriel ».
    const openTab = name => () => { const b = document.querySelector('.tab[data-tab="' + name + '"]'); if (b) b.click(); };
    const base = lessons['pj-tour'] = [
      { titleKey: ctx.demo ? 'stPjDemoTourTitle' : 'stPjTourTitle', textKey: ctx.demo ? 'stPjDemoTourText' : 'stPjTourText' },
      { selector: '.tabs', titleKey: 'stPjTabsTitle', textKey: 'stPjTabsText', enter: openTab('board') },
      { selector: '#panel', titleKey: 'stPjBoardTitle', textKey: 'stPjBoardText', enter: openTab('board') },
      { selector: '#chat', titleKey: 'stPjChatTitle', textKey: 'stPjChatText', enter: openTab('board') },
      { selector: '#panel', titleKey: 'stPjMapTitle', textKey: 'stPjMapText', enter: openTab('map') },
      { selector: '#panel', titleKey: 'stPjMusicTitle', textKey: 'stPjMusicText', enter: openTab('music') },
      { selector: '#panel', titleKey: 'stPjVideosTitle', textKey: 'stPjVideosText', enter: openTab('videos') },
      { selector: '#panel', titleKey: 'stPjShowcaseTitle', textKey: 'stPjShowcaseText', enter: openTab('showcase') },
      { selector: '#panel', titleKey: 'stPjMembersTitle', textKey: 'stPjMembersText', enter: openTab('members') },
      { titleKey: 'stEndTitle', textKey: ctx.demo ? 'stPjDemoEndText' : 'stPjEndText', enter: openTab('board'), choices: ctx.demo ? [{ labelKey: 'stPjDemoLearn', action: 'tuto' }] : [{ labelKey: 'stLearn', lesson: 'pj-chat' }],
        beta: !!ctx.demo, betaPsKey: 'stPjDemoBetaPs', betaLinkKey: 'stPjDemoBetaLink' },
    ];
    // Visite d'une COPIE de la démo dans le compte d'un testeur (19/11) : même parcours, mais la discussion et les sections sont repliées d'office
    // (toute la place au contenu) : la visite les ouvre le temps de leur bulle, puis les referme. Pas de « rien ne se modifie » (la copie est à lui),
    // pas de PS bêta (il est déjà testeur), et on lui montre le bouton « Supprimer la démo ».
    if (ctx.demoCopy) {
      const panels = (sec, chat) => () => { if (ctx.setPanels) ctx.setPanels(sec, chat); };
      lessons['pj-tour'] = [
        { titleKey: 'stPjCopyTourTitle', textKey: 'stPjCopyTourText' },
        { selector: '.tabs', titleKey: 'stPjTabsTitle', textKey: 'stPjTabsText', enter: () => { openTab('board')(); panels(false, false)(); } },
        { selector: '#panel', titleKey: 'stPjBoardTitle', textKey: 'stPjBoardText', enter: openTab('board') },
        { selector: '#secNav', titleKey: 'stPjCopySecTitle', textKey: 'stPjCopySecText', enter: () => { openTab('board')(); panels(true, false)(); } },
        { selector: '#chat', titleKey: 'stPjChatTitle', textKey: 'stPjCopyChatText', enter: () => { openTab('board')(); panels(false, true)(); } },
        { selector: '#panel', titleKey: 'stPjMapTitle', textKey: 'stPjMapText', enter: () => { panels(false, false)(); openTab('map')(); } },
        { selector: '#panel', titleKey: 'stPjMusicTitle', textKey: 'stPjMusicText', enter: openTab('music') },
        { selector: '#panel', titleKey: 'stPjVideosTitle', textKey: 'stPjVideosText', enter: openTab('videos') },
        { selector: '#panel', titleKey: 'stPjShowcaseTitle', textKey: 'stPjShowcaseText', enter: openTab('showcase') },
        { selector: '#panel', titleKey: 'stPjMembersTitle', textKey: 'stPjMembersText', enter: openTab('members') },
        { titleKey: 'stEndTitle', textKey: 'stPjCopyEndText', enter: () => { openTab('board')(); panels(false, false)(); }, choices: [{ labelKey: 'stPjDemoLearn', action: 'tuto' }] },
      ];
    }
    // Visite d'un VRAI Projet par une personne invitée (12/12) : mêmes bulles, sans « projet d'exemple ». On ne garde que les onglets que
    // cette personne voit vraiment (feux verts, vitrine réservée aux studios…), calculés au lancement ; fin sur la page des tutoriels.
    if (ctx.guest) {
      const TAB_STEP = { board: 'stPjBoardTitle', map: 'stPjMapTitle', music: 'stPjMusicTitle', videos: 'stPjVideosTitle', showcase: 'stPjShowcaseTitle', members: 'stPjMembersTitle' };
      const hasTab = name => !!document.querySelector('.tab[data-tab="' + name + '"]');
      // Onglet encore vide (12/12, reco validée par Jules-Antoine) : la bulle montre le schéma du projet de démo et un lien pour l'y voir.
      // ctx.emptyTabs() est calculé par projet.html juste avant la visite (moodboard, cartes, musique, vidéos, vitrines).
      const EMPTY_PREVIEW = { board: 'pj-moodboard', map: 'pj-map-music', music: 'pj-music' };
      lessons['pj-tour'] = () => {
        const empty = (ctx.emptyTabs && ctx.emptyTabs()) || {};
        return [
        { titleKey: 'stPjGuestTourTitle', textKey: 'stPjGuestTourText' },
        { selector: '.tabs', titleKey: 'stPjTabsTitle', textKey: 'stPjTabsText', enter: openTab('board') },
        ...base.filter(st => {
          const tab = Object.keys(TAB_STEP).find(k => TAB_STEP[k] === st.titleKey);
          if (st.titleKey === 'stPjChatTitle') return !!document.getElementById('chat');
          return tab && hasTab(tab);
        }).map(st => {
          const tab = Object.keys(TAB_STEP).find(k => TAB_STEP[k] === st.titleKey);
          return tab && empty[tab] ? Object.assign({}, st, { emptyTab: tab, preview: EMPTY_PREVIEW[tab] || null }) : st;
        }),
        { titleKey: 'stEndTitle', textKey: 'stPjGuestEndText', enter: openTab('board'), choices: [{ labelKey: 'stPjGuestLearn', action: 'tuto' }] },
        ];
      };
    }
    // ---- Visite guidée d'un invité (lot 9, 18/12) ----
    // Se joue dans le projet de démo « Dernier Étage » (bac à sable, projet.html?tuto&lesson=pj-visite-comp|pj-visite-studio), proposée
    // après « Rejoindre ». Deux parcours : un compositeur invité par un studio (6 étapes), un studio invité par un compositeur (5 étapes).
    // Chaque étape parle directement à la personne ; la frise (cardTop) n'affiche que SES étapes, dans son ordre. Le contexte (nom du Projet,
    // prénom, Projet d'origine) est posé par projet.html dans sessionStorage « lp_visit_ctx » avant l'ouverture du bac à sable.
    const VISIT_FRISE = { comp: ['viFrC1', 'viFrC2', 'viFrC3', 'viFrC4', 'viFrC5', 'viFrC6'], studio: ['viFrS1', 'viFrS2', 'viFrS3', 'viFrS4', 'viFrS5'] };
    // Contexte gardé dans l'onglet seulement (sessionStorage, R3 18/12) : le prénom de la personne ne reste pas dans le navigateur après la visite.
    const visitCtx = () => { try { return JSON.parse(sessionStorage.getItem('lp_visit_ctx') || '{}') || {}; } catch (e) { return {}; } };
    const markVisitDone = () => { try { const c = visitCtx(); const d = JSON.parse(localStorage.getItem('layerpitch_visite_done_v1') || '{}'); d[c.from || '_'] = true; localStorage.setItem('layerpitch_visite_done_v1', JSON.stringify(d)); } catch (e) { /* stockage indisponible */ } };
    function visitSteps(kind) {
      const c = visitCtx();
      const K = kind === 'comp' ? 'C' : 'S';
      const vars = { project: c.project || tr('viEndProjectFallback'), name: c.name ? ', ' + c.name : '' };
      const st = (i, o) => Object.assign({ visit: { kind, i }, textVars: vars }, o);
      const page = (i, tab, sel, key, o) => st(i, Object.assign({ selector: sel, titleKey: 'vi' + K + key + 'Title', textKey: 'vi' + K + key + 'Text', tryKey: 'vi' + K + key + 'Try', enter: openTab(tab) }, o || {}));
      const welcome = st(-1, { titleKey: 'viWelcomeTitle', textKey: 'vi' + K + 'WelcomeText', enter: openTab('board') });
      const end = st(VISIT_FRISE[kind].length, { titleKey: 'viEndTitle', textKey: 'vi' + K + 'EndText', enter: () => { openTab('board')(); markVisitDone(); },
        choices: [{ labelKey: 'viEndGo', labelVars: vars, action: 'visitBack' }, { labelKey: 'viEndStay', action: 'visitStay' }] });
      if (kind === 'comp') return [welcome,
        page(0, 'board', '#panel', 'Board'),
        page(1, 'board', '#chat', 'Notes'),
        page(2, 'map', '#panel', 'Map'),
        page(3, 'music', '#panel', 'Music', { tuto: true }),
        page(4, 'videos', '#panel', 'Video', { tuto: true }),
        page(5, 'showcase', '#panel', 'Vit'),
        end];
      return [welcome,
        page(0, 'board', '#panel', 'Board'),
        page(1, 'videos', '#panel', 'Video', { tuto: true }),
        page(2, 'music', '#panel', 'Music'),
        page(3, 'map', '#panel', 'Map'),
        page(4, 'showcase', '#panel', 'Vit'),
        end];
    }
    lessons['pj-visite-comp'] = () => visitSteps('comp');
    lessons['pj-visite-studio'] = () => visitSteps('studio');
    const visitTop = step => {
      if (!step.visit) return '';
      const labels = VISIT_FRISE[step.visit.kind], now = step.visit.i;
      return '<div class="tour-frise" role="list">' + labels.map((k, i) => `<span role="listitem" class="${i < now ? 'done' : i === now ? 'now' : ''}">${tr(k)}</span>`).join('') + '</div>';
    };
    const visitExtras = step => (step.tryKey ? `<div class="tour-try"><b>${tr('viTryLabel')}</b> ${tr(step.tryKey)}</div>` : '')
      + (step.tuto ? `<a class="tour-link" href="./tutoriels.html?lang=${encodeURIComponent(ctx.lang || 'fr')}" target="_blank" rel="noopener">${tr('viTutoLink')} ↗</a>` : '');
    // Compteur sur toute la leçon (12/12) : une leçon du projet passe par le Backstage, la liste des projets puis le projet.
    // ?lstep=<n> = étapes déjà vues sur les pages d'avant ; « Ouvre le projet » (pj-open) ajoute celles du projet qui suivent.
    const lstep = () => Math.max(0, Number(new URLSearchParams(location.search).get('lstep')) || 0);
    function start(id) {
      const steps = typeof lessons[id] === 'function' ? lessons[id]() : lessons[id];
      const meta = LESSON_LIST.find(l => l.id === id);
      if (!steps || (meta && meta.soon)) return false;
      const target = new URLSearchParams(location.search).get('lesson');
      if (id.indexOf('pj-visite-') === 0) { G.open('tour', steps, 'section:' + id, null); return true; } // visite guidée d'un invité (lot 9)
      const span = id === 'pj-tour' ? null : { before: lstep(), after: id === 'pj-open' ? countSteps(target) : 0 };
      G.open(id === 'pj-tour' ? 'tour' : 'lesson', steps, id === 'pj-tour' ? 'section:project-tour' : id, span);
      return true;
    }
    // Valeur de ?lstep à passer au projet quand on l'ouvre depuis la liste (pj-open).
    const nextLstep = () => lstep() + countSteps('pj-open');
    return { start, close: () => G.close(), list: LESSON_LIST, guide: G, tr, nextLstep, lessons };
  }

  // Nombre d'étapes affichées d'une leçon (sans les étapes sautées), sans rien ouvrir : sert au compteur « n / total »
  // des pages qui précèdent (Backstage, liste des projets). Les leçons sont construites une fois, hors page, puis gardées.
  let countCache = null;
  function countSteps(id) {
    try {
      if (!countCache) countCache = init({ lang: 'fr', S: {}, $: () => null }).lessons;
      const steps = countCache[id];
      if (!Array.isArray(steps)) return 0;
      return steps.filter(st => { try { return !(st.skip && st.skip({})); } catch (e) { return true; } }).length;
    } catch (e) { return 0; }
  }

  window.LayerPitchProjetLessons = { init, countSteps, LESSON_LIST, LESSON_LINKS, LESSON_IMAGES, MAP_AMBIANCE };
})();
