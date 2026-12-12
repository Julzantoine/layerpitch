/* ---------------- Visite guidée et leçons guidées du Backstage (08/10) ---------------- */
// Un seul moteur de bulles, deux usages : le tour du propriétaire (étapes manuelles : « Suivant ») et les leçons (étapes
// qui avancent toutes seules quand l'apprenant fait le geste demandé). Feu vert « in_app_tour » (visite) et « in_app_lessons » (leçons), admin seulement pour
// l'instant. Menu « Tutoriel » (leçons) dans la barre du haut, à côté de la cloche et du compte : feu vert séparé « in_app_lessons ».
const TOUR_DONE_STORAGE = 'layerpitch_tour_done_v1';
const LESSONS_DONE_STORAGE = 'layerpitch_lessons_done_v1';
// Étapes de l'Accueil (14/11) : `home: true` = zone de la page d'Accueil ; l'étape ouvre l'onglet Accueil avant de s'afficher, et n'existe que
// si l'Accueil est ouvert pour la personne (feu vert « home_dashboard », jamais en mode tutoriel). Ordre = celui du menu, de haut en bas.
const openHomeForTour = () => { if (typeof openTab === 'function') openTab('home'); };
const TOUR_STEPS = [
  // À quoi sert LayerPitch (12/12, texte de Jules-Antoine) : trois bulles avant le tour du Backstage lui-même.
  { titleKey: 'tourPitchLibraryTitle', textKey: 'tourPitchLibraryText', intro: true, enter: () => { if (homeOpen()) openHomeForTour(); } },
  { titleKey: 'tourPitchProjectTitle', textKey: 'tourPitchProjectText', intro: true },
  { titleKey: 'tourPitchOneTitle', textKey: 'tourPitchOneText', intro: true },
  { titleKey: 'tourWelcomeTitle', textKey: 'tourWelcomeText', enter: () => { if (homeOpen()) openHomeForTour(); } },
  { selector: '.nav-item[data-tab="home"]', titleKey: 'tourHomeTitle', textKey: 'tourHomeText', home: true, enter: openHomeForTour },
  { selector: '.home-question', titleKey: 'tourHomeQuestionTitle', textKey: 'tourHomeQuestionText', home: true, enter: openHomeForTour },
  { selector: '#homeMail', titleKey: 'tourHomeMailTitle', textKey: 'tourHomeMailText', home: true, enter: openHomeForTour },
  { selector: '.home-essentials', titleKey: 'tourHomeEssentialsTitle', textKey: 'tourHomeEssentialsText', home: true, enter: openHomeForTour },
  { selector: '.home-activity', titleKey: 'tourHomeActivityTitle', textKey: 'tourHomeActivityText', home: true, enter: openHomeForTour },
  { selector: '.home-quick', titleKey: 'tourHomeQuickTitle', textKey: 'tourHomeQuickText', home: true, enter: openHomeForTour },
  { selector: '.sidebar-adreel-group', titleKey: 'tourAdreelTitle', textKey: 'tourAdreelText' },
  { selector: '.nav-item[data-tab="content"]', titleKey: 'tourContentTitle', textKey: 'tourContentText' },
  { selector: '.nav-item[data-tab="appearance"]', titleKey: 'tourAppearanceTitle', textKey: 'tourAppearanceText' },
  { selector: '.nav-item[data-tab="library"]', titleKey: 'tourLibraryTitle', textKey: 'tourLibraryText' },
  { selector: '.nav-item[data-tab="sfxLibrary"]', titleKey: 'tourSfxTitle', textKey: 'tourSfxText' },
  { selector: '.nav-item[data-tab="videoLibrary"]', titleKey: 'tourVideoTitle', textKey: 'tourVideoText', hideIf: () => { const b = document.getElementById('navVideoLibraryBadge'); return !!b && !b.hidden; } },
  { selector: '.nav-item[data-tab="packs"]', titleKey: 'tourPacksTitle', textKey: 'tourPacksText' },
  { selector: '.nav-item[data-tab="albums"]', titleKey: 'tourAlbumsTitle', textKey: 'tourAlbumsText' },
  { selector: '.nav-item[data-tab="collections"]', titleKey: 'tourCollectionsTitle', textKey: 'tourCollectionsText' },
  { selector: '.nav-item[data-tab="socials"]', titleKey: 'tourSocialsTitle', textKey: 'tourSocialsText' },
  { selector: '.nav-item[data-tab="manageAdreels"]', titleKey: 'tourManageTitle', textKey: 'tourManageText' },
  { selector: '.nav-item[data-tab="analytics"]', titleKey: 'tourAnalyticsTitle', textKey: 'tourAnalyticsText' },
  { selector: '#btnPreview', titleKey: 'tourPreviewTitle', textKey: 'tourPreviewText' },
  { selector: '#btnPublish', titleKey: 'tourPublishTitle', textKey: 'tourPublishText' },
  { selector: '#btnTutorialMenu', titleKey: 'tourTutorialTitle', textKey: 'tourTutorialText' },
  { selector: '#btnAccountMenu', titleKey: 'tourAccountTitle', textKey: 'tourAccountText' },
];

// Morceau en cours d'édition dans la Bibliothèque musicale (celui sélectionné dans la liste).
// Pool « basse » du morceau de la leçon aléatoire (compresseur, 22/10) : son rang dans la section, et ses éléments dans l'éditeur.
// Pool de la basse : par son nom, ou par ses fichiers (« Jazz Lo BS_… ») s'il a été renommé.
function lessonPoolHasFilePrefix(p, prefix) { return (p.alternatives || []).some(a => ((a.pendingFile && a.pendingFile.name) || a.originalFileName || a.remoteFile || '').toLowerCase().startsWith(prefix)); }
function lessonBassPoolIndex() { const sec = lessonSection(); return sec ? (sec.pools || []).findIndex(p => /\bBS$/i.test((p.label || '').trim()) || lessonPoolHasFilePrefix(p, 'jazz lo bs')) : -1; }
function lessonBassFxToggle() { const i = lessonBassPoolIndex(); return i < 0 ? null : document.querySelector(`#libraryDetail [data-role="fxBlockToggle"][data-fx-key*='data-fx-target="pool"'][data-fx-key*='data-pi="${i}"']`); }
function lessonBassCompressorCheckbox() { const i = lessonBassPoolIndex(); return i < 0 ? null : document.querySelector(`#libraryDetail input[data-fx-effect="compressor"][data-fx-param="enabled"][data-fx-target="pool"][data-pi="${i}"]`); }
function lessonBassCompressor() { const sec = lessonSection(); const p = sec && sec.pools && sec.pools[lessonBassPoolIndex()]; return (p && p.fx && p.fx.compressor) || null; }
function lessonSection() { const t = lessonTrack(); return (t && t.sections && t.sections[0]) || null; }
function lessonPoolFiles(i) { const sec = lessonSection(); const p = sec && sec.pools && sec.pools[i]; return p ? (p.alternatives || []).filter(a => a.pendingFile || a.remoteFile).length : 0; }
// Point d'accès unique aux leçons : aujourd'hui le feu vert « in_app_lessons ». Une future version publique (mode démo,
// sans compte) n'aura qu'à répondre « oui » ici, sans toucher aux leçons.
function lessonsAccessOpen() { return flagOpen('in_app_lessons'); }
// Mode tutoriel (?tuto) en version publique : seules les leçons « publiques » sont jouables, les autres restent visibles
// avec la mention « le tuto complet nécessite un compte ». Un admin (tutoFullAccess) a tout.
// Thèmes de leçons ouverts à tous les bêta-testeurs (23/10) : les autres restent grisés (« bientôt »), jouables par les admins seulement.
// Pour débloquer un thème (par exemple « pitch », quand les leçons AdReel seront refaites) : l'ajouter à cette liste.
const LESSON_THEMES_OPEN = ['engine', 'pitch', 'preprod']; // 'preprod' (leçons Projet sur « Dernier Étage ») refermé le 19/11, rouvert au public le 11/12 à sa demande (Versioning vidéo et annotations restent admin : adminOnly ; vitrines grisées « Réservé aux studios » pour les compositeurs : studioOnly)
// `adminOnly` (sur une leçon) : réservée aux admins même dans un thème ouvert, le temps que sa fonction ait son feu vert (leçon « hybrid »).
// Leçons ouvertes une par une alors que leur thème reste fermé (03/12 : la balade dans la carte, liée depuis la page Tutoriels du site).
const LESSONS_OPEN_ALONE = ['pj-map-walk'];
function lessonOpenToMe(lesson) { return !lesson || (((LESSON_THEMES_OPEN.includes(lesson.theme) || LESSONS_OPEN_ALONE.includes(lesson.id)) && !lesson.adminOnly) || (isTutoMode() ? tutoFullAccess : currentUserIsAdmin)); }
// `studioOnly` (11/12) : leçon visible mais grisée « Réservé aux studios » pour un compte sans studio (vitrines de Projet). Un admin a tout.
function hasStudioAccount() { return !!(window.LayerPitchTuto && window.LayerPitchTuto.hasStudio && window.LayerPitchTuto.hasStudio()); }
function lessonStudioLocked(lesson) { return !!(lesson && lesson.studioOnly) && !hasStudioAccount() && !(isTutoMode() ? tutoFullAccess : currentUserIsAdmin); }
function lessonPlayable(lesson) { return lessonOpenToMe(lesson) && !lessonStudioLocked(lesson) && (!isTutoMode() || tutoFullAccess || lessonIsPublic(lesson)); }
// URL de chaque fichier d'exemple (nom de fichier -> URL), à renseigner quand les fichiers seront en ligne (stockage
// des médias, avec CORS ouvert à l'origine du Backstage). Tant qu'un nom manque, le bouton « Utiliser » n'apparaît pas.
const LESSON_SAMPLE_URLS = {
};
// Leçons « Jazz » (21/10) : morceaux de Jules-Antoine, 110 BPM. Chaque dossier du Bureau est déposé tel quel dans `tuto/`
// (media.layerpitch.com/tuto/<dossier>/<fichier>) : l'adresse est encodée, les espaces des noms n'y gênent pas. Le nom du fichier
// est celui que l'apprenant voit et que le moteur lit (tempo, mesures).
const LESSON_SAMPLE_FOLDERS = {
  // Leçon Sfx : trois bruits de glaçons et deux de verre qui se remplit (Jules-Antoine).
  'SFX': ['Glaçons 1.wav', 'Glaçons 2.wav', 'Glaçons 3.wav', 'Verre 1.wav', 'Verre 2.wav', 'Ambiance Bar.wav'],
  // Statique : une boucle de 8 mesures, sans intro (leçon d'entrée : le moteur place tout seul les repères).
  'Jazz Lo': ['Jazz Lo_No Intro_110bpm.wav'],
  // Embranchement vertical : deux boucles de 8 mesures précédées d'une intro d'une mesure (« _Intro1M_9M » : le moteur lit tout).
  'Jazz Hi-Lo Vert. Branch.': ['Jazz Lo_Intro1M_9M_110bpm.wav', 'Jazz Hi_Intro1M_9M_110bpm.wav'],
  // Couches additives : trois couches (cordes, batterie, clavier), même durée.
  'Jazz Hi Lay. Add.': ['Jazz Hi CB Only_2bts intro_8M_110bpm.wav', 'Jazz Hi Drum Only_2bts intro_8M_110bpm.wav', 'Jazz Hi KB Only_2bts intro_8M_110bpm.wav'],
  // Aléatoire : une intro de 2 temps et trois pools de variantes de 4 mesures (BS, DM, KB), déposés d'un coup sur la section.
  'Jazz Lo Vert. Rand.': ['Jazz Lo 2bts IntroONLY_110bpm.wav', 'Jazz Lo BS_Dirty South Blender_4M_110bpm.wav', 'Jazz Lo BS_Fog Machine_4M_110bpm.wav', 'Jazz Lo BS_Stories Told_4M_110bpm.wav', 'Jazz Lo BS_Straight Up_4M_110bpm.wav', 'Jazz Lo BS_Sweet Summer_4M_110bpm.wav', 'Jazz Lo BS_Walking Strong_4M_110bpm.wav', 'Jazz Lo DM_DirtRoad 1_4M_110bpm.wav', 'Jazz Lo DM_DirtRoad 2_4M_110bpm.wav', 'Jazz Lo DM_DirtRoad 3_4M_110bpm.wav', 'Jazz Lo KB_Carry On_4M_110bpm.wav', 'Jazz Lo KB_Fluid Chords_4M_110bpm.wav', 'Jazz Lo KB_Journey\'s End_4M_110bpm.wav', 'Jazz Lo KB_Perpetual Sunrise_4M_110bpm.wav', 'Jazz Lo KB_Simply Said_4M_110bpm.wav', 'Jazz Lo KB_The Feels_4M_110bpm.wav'],
  // Séquentiel (sections aléatoires) : intro de 2 temps, deux sections de 4 mesures (4 alternatives chacune, « Alt1.1 » à « Alt2.4 »), outro de 4 mesures.
  'Jazz Hi Seq. Rand.': ['Jazz Hi Intro 2bts.wav', 'Jazz Hi Alt1.1_4M_110bpm.wav', 'Jazz Hi Alt1.2_4M_110bpm.wav', 'Jazz Hi Alt1.3_4M_110bpm.wav', 'Jazz Hi Alt1.4_4M_110bpm.wav', 'Jazz Hi Alt2.1_4M_110bpm.wav', 'Jazz Hi Alt2.2_4M_110bpm.wav', 'Jazz Hi Alt2.3_4M_110bpm.wav', 'Jazz Hi Alt2.4_4M_110bpm.wav', 'Jazz Hi Outro_4M.wav'],
  // Séquentiel à embranchement : trois « villes » de 4 mesures, et une transition d'une mesure par ville d'arrivée.
  'Jazz Hi Seq. Branch.': ['Jazz Hi_Jazz City_4M_110bpm.wav', 'Jazz Hi Jazz City.2_4M_110bpm.wav', 'Jazz Hi_Rock City_4M_110bpm.wav', 'Jazz Hi_Disco City_4M_110bpm.wav', 'Jazz Hi_Synth city_4M_110bpm.wav',
    'Jazz Hi_Trans Rock City_1M.wav', 'Jazz Hi_Trans Jazz City_1M.wav', 'Jazz Hi_Trans Disco City_1M.wav', 'Jazz Hi_Trans Synth City_1M.wav'],
};
Object.keys(LESSON_SAMPLE_FOLDERS).forEach(dir => LESSON_SAMPLE_FOLDERS[dir].forEach(n => {
  LESSON_SAMPLE_URLS[n] = 'https://media.layerpitch.com/tuto/' + encodeURIComponent(dir) + '/' + encodeURIComponent(n);
}));
// Nom vu par l'apprenant -> fichier réel du dossier `tuto/` (le nom change, pas le fichier).
const LESSON_SAMPLE_ALIASES = {
  'Jazz 1 Lo_Intro1M_9M_110bpm.wav': ['Jazz Hi-Lo Vert. Branch.', 'Jazz Lo_Intro1M_9M_110bpm.wav'],
  'Jazz 2 Hi_Intro1M_9M_110bpm.wav': ['Jazz Hi-Lo Vert. Branch.', 'Jazz Hi_Intro1M_9M_110bpm.wav'],
  // Leçon « Remplacer un fichier » : la « v2 » retouchée de Jazz Hi (même fichier en réalité, faute d'une vraie seconde version).
  'Jazz Hi v2_Intro1M_9M_110bpm.wav': ['Jazz Hi-Lo Vert. Branch.', 'Jazz Hi_Intro1M_9M_110bpm.wav'],
  // Leçon séquentiel à embranchement (12/12) : les villes numérotées dans l'ordre du morceau (le dossier se range par nom ; « Disco » passerait
  // sinon avant « Jazz »). « Jazz City.2 » reste à ranger à la main avec « Jazz City » : c'est une étape de la leçon.
  '1 Jazz City_4M_110bpm.wav': ['Jazz Hi Seq. Branch.', 'Jazz Hi_Jazz City_4M_110bpm.wav'],
  '1 Jazz City.2_4M_110bpm.wav': ['Jazz Hi Seq. Branch.', 'Jazz Hi Jazz City.2_4M_110bpm.wav'],
  '2 Rock City_4M_110bpm.wav': ['Jazz Hi Seq. Branch.', 'Jazz Hi_Rock City_4M_110bpm.wav'],
  '3 Disco City_4M_110bpm.wav': ['Jazz Hi Seq. Branch.', 'Jazz Hi_Disco City_4M_110bpm.wav'],
  '4 Synth City_4M_110bpm.wav': ['Jazz Hi Seq. Branch.', 'Jazz Hi_Synth city_4M_110bpm.wav'],
};
Object.keys(LESSON_SAMPLE_ALIASES).forEach(n => { const [dir, real] = LESSON_SAMPLE_ALIASES[n]; LESSON_SAMPLE_URLS[n] = 'https://media.layerpitch.com/tuto/' + encodeURIComponent(dir) + '/' + encodeURIComponent(real); });
function lessonStepFileNames(step) {
  const names = LESSON_SAMPLE_NAMES[step.names || (guide && guide.lessonId)] || '';
  return names.split(',').map(x => x.trim()).filter(Boolean);
}
function lessonSampleReady(step) {
  const names = lessonStepFileNames(step);
  return !!step.useSample && names.length > 0 && names.every(n => LESSON_SAMPLE_URLS[n]);
}
// Dépose les fichiers d'exemple sur la zone en surbrillance, comme si l'apprenant les y avait glissés : un événement
// « drop » transportant de vrais objets File, traité par les mêmes gestionnaires que les dépôts réels.
// Indique dans la bulle que le chargement des fichiers d'exemple est en cours (ils sont lourds, la connexion peut être
// lente) : sans cela, rien ne bouge pendant le téléchargement.
function lessonShowLoading(done, total, pct) {
  if (!guide) return;
  const card = guide.root.querySelector('.tour-card');
  if (!card) return;
  let el = card.querySelector('.tour-loading');
  if (done == null) { if (el) el.remove(); const chip = card.querySelector('.tour-chip'); if (chip) chip.style.opacity = ''; return; }
  if (!el) {
    el = document.createElement('div');
    el.className = 'tour-waiting tour-loading';
    const actions = card.querySelector('.tour-actions');
    card.insertBefore(el, actions);
  }
  const chip = card.querySelector('.tour-chip'); if (chip) chip.style.opacity = '0.45';
  el.textContent = tr('lessonSampleLoading', { done, total, pct });
}
async function lessonUseSample(step) {
  if (window.LayerPitchTuto && guide) window.LayerPitchTuto.track('sample_use', { lesson: guide.lessonId, step: guide.index + 1, files: lessonStepFileNames(step).length });
  const target = guideStepTarget(step);
  if (!target) throw new Error('zone introuvable');
  if (!step.folder && (typeof DataTransfer === 'undefined' || typeof DragEvent === 'undefined')) throw new Error('dépôt non pris en charge par ce navigateur');
  if (guide && guide.sampleLoading) return; // un chargement est déjà en cours
  if (guide) guide.sampleLoading = true;
  const loaded = []; // fichiers téléchargés, dans l'ordre
  try {
    const names = lessonStepFileNames(step);
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      lessonShowLoading(i + 1, names.length, 0);
      // Connexion lente ou coupée (« Content-Length header of network response exceeds response Body » sous Firefox) :
      // on reprend le téléchargement là où il s'est arrêté (requête Range), jusqu'à 6 tentatives.
      const chunks = [];
      let got = 0, total = 0, mime = 'audio/wav';
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await fetch(LESSON_SAMPLE_URLS[name], got > 0 ? { headers: { Range: 'bytes=' + got + '-' } } : undefined);
          if (!res.ok) throw new Error(name + ' : ' + res.status);
          const hdr = n => (res.headers && res.headers.get ? res.headers.get(n) : null);
          if (got > 0 && res.status !== 206) { chunks.length = 0; got = 0; } // le serveur renvoie tout : on repart de zéro
          const cr = /\/(\d+)$/.exec(hdr('content-range') || '');
          total = cr ? Number(cr[1]) : (got === 0 ? Number(hdr('content-length')) || 0 : total);
          mime = hdr('content-type') || mime;
          if (res.body && res.body.getReader) {
            const reader = res.body.getReader();
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              chunks.push(value); got += value.length;
              lessonShowLoading(i + 1, names.length, total ? Math.min(100, Math.round(100 * got / total)) : 0);
            }
          } else {
            const b = await res.blob();
            chunks.push(b); got += b.size;
          }
          if (!total || got >= total) break;
          throw new Error('transfert incomplet');
        } catch (err) {
          if (attempt >= 5) throw err;
          await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
        }
      }
      const blob = new Blob(chunks, { type: mime });
      loaded.push(new File([blob], name, { type: blob.type || 'audio/wav' }));
    }
  } finally {
    if (guide) guide.sampleLoading = false;
    lessonShowLoading(null);
  }
  // Dossier d'exemple (12/12, toutes les leçons du moteur passent par l'import d'un dossier) : un navigateur ne sait pas fabriquer un
  // vrai dossier glissé ; on ouvre donc la même fenêtre d'import que pour un dossier déposé, avec le nom de dossier de la leçon.
  if (step.folder) { openFolderImportDialog({ name: step.folder, files: loaded.slice().sort(folderImportByName), ignored: [] }); return; }
  const dt = new DataTransfer();
  loaded.forEach(f => dt.items.add(f));
  const zone = target.querySelector('.file-ctrl') || target;
  const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
  if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length === dt.files.length) { zone.dispatchEvent(ev); return; }
  // Navigateur qui ne transmet pas le DataTransfer dans un DragEvent construit : repli par le sélecteur de fichier de la
  // zone (même gestionnaire « change » que si l'apprenant avait choisi le fichier à la main).
  const input = target.querySelector('input[type="file"]');
  if (!input) throw new Error('dépôt non pris en charge par ce navigateur');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
// Glisser-déposer simulé par la page (fiable sous tous les navigateurs) : une vignette suit la souris, la zone en
// surbrillance réagit au survol, et le relâchement sur la zone dépose les fichiers d'exemple (même chemin que le bouton).
function lessonPointInZone(step, x, y) {
  const el = guideStepTarget(step);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  const m = 6;
  return x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;
}
function lessonStartChipDrag(ev, step, chip) {
  if (ev.button !== undefined && ev.button !== 0) return;
  ev.preventDefault();
  const ghost = chip.cloneNode(true);
  ghost.classList.add('tour-chip-ghost');
  ghost.removeAttribute('data-tour');
  document.body.appendChild(ghost);
  const place = (x, y) => { ghost.style.left = (x + 12) + 'px'; ghost.style.top = (y + 12) + 'px'; };
  place(ev.clientX, ev.clientY);
  chip.classList.add('is-dragging');
  const spot = guide && guide.root.querySelector('.tour-spot');
  const target = guideStepTarget(step);
  const hot = on => { if (spot) spot.classList.toggle('tour-spot-hot', on); if (target) target.classList.toggle('drag-over', on); };
  const move = e => { place(e.clientX, e.clientY); hot(lessonPointInZone(step, e.clientX, e.clientY)); };
  const finish = e => {
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', finish, true);
    document.removeEventListener('pointercancel', finish, true);
    ghost.remove(); chip.classList.remove('is-dragging'); hot(false);
    if (e.type !== 'pointercancel' && lessonPointInZone(step, e.clientX, e.clientY)) {
      lessonUseSample(step).catch(err => window.LayerPitchNotify.error(tr('lessonSampleError', { error: err.message || String(err) })));
    }
  };
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', finish, true);
  document.addEventListener('pointercancel', finish, true);
}
// Point de la timeline (écran) où commence la mesure `bar` : même échelle que buildLoopTimelineEl (durée / temps).
function lessonArrowPoint(bar) {
  const t = lessonTrack();
  const ruler = document.querySelector('#libraryDetail .loop-timeline-ruler');
  if (!t || !ruler || !t.duration) return null;
  const bpm = t.bpm || 120, bpb = t.beatsPerBar || 4;
  const total = Math.max(1, Math.round(t.duration / (60 / bpm)));
  const beat = (bar - 1) * bpb;
  if (beat < 0 || beat > total) return null;
  const r = ruler.getBoundingClientRect();
  if (!r.width) return null;
  return { x: r.left + r.width * beat / total, y: r.top };
}
// Fenêtre de dépôt groupé de la section : la case « + piste vide » du pool dont le nom commence par `label`.
// Retour de Peter K (06/11) : renommer le pool « Jazz Lo KB » avant de cocher sa case bloquait l'étape. On reconnaît aussi le pool à ses fichiers, dont le nom ne change pas.
function lessonDialogPoolSilent(label) {
  const want = label.toLowerCase();
  const g = [...document.querySelectorAll('.vrs-batch-modal .vrs-batch-group')].find(x => {
    const i = x.querySelector('[data-vbd-group-label]');
    if (!i) return false;
    return i.value.trim().toLowerCase() === want || [...x.querySelectorAll('.vrs-batch-file span[title]')].some(f => f.title.toLowerCase().startsWith(want));
  });
  return g ? g.querySelector('[data-vbd-group-silent]') : null;
}
function lessonPoolHasSilence(label) {
  const sec = lessonSection(); const p = sec && (sec.pools || []).find(x => (x.label || '').trim().toLowerCase() === label.toLowerCase());
  return !!p && (p.alternatives || []).some(a => !(a.pendingFile || a.remoteFile));
}
function fxSliderExists() { const t = lessonTrack(); return !!t && (t.fxSliders || []).length >= 1; }
function lessonHasFile(x) { return !!(x && (x.pendingFile || x.remoteFile)); }
function lessonSelectTrackInfo() { const t = lessonTrack(); if (t && seqSelectedSlotIndex.get(t.id) !== 'trackinfo') { seqSelectedSlotIndex.set(t.id, 'trackinfo'); renderLibrary(); } }
// Leçon Sfx (22/10) : les deux Sfx de la bibliothèque (Glaçons, puis le verre) et leur espace, tels que Jules-Antoine les a réglés dans « Jazz Lo Static +SFX ».
function lessonSfx(i) { return (typeof sfxLibrary !== 'undefined' && sfxLibrary[i]) || null; }
function lessonSfxSpace(i) { const x = lessonSfx(i); return (x && x.spatial) || null; }
function lessonSfxEntryOpen(i, entry) { const x = lessonSfx(i); return !!x && sfxSelectedEntry.get(x.id) === entry; }
function lessonSfxBatchOpen() { return !!document.querySelector('.vrs-batch-modal [data-vbd="confirm"]'); }
function lessonSfxGroupName() { const el = document.querySelector('.vrs-batch-modal [data-vbd-group-label]'); return el ? el.value.trim().toLowerCase() : ''; }
// Leçon « Les événements d'effets » (22/10) : le morceau « Jazz Lo Static +FX » de Jules-Antoine, deux événements (un groupe dans un coin du bar, une radio).
function lessonTrigger(i) { const t = lessonTrack(); return (t && t.fxTriggers && t.fxTriggers[i]) || null; }
// Outils d'admin des leçons (22/10) : « Passer l'étape », « Aller à l'étape n », « Auto » (voir layerpitch-guide.js). Pour un admin réellement connecté
// (tutoriel fermé au public), ou, une fois le tutoriel ouvert au public, sur ce navigateur après avoir ouvert l'adresse avec `&admintools=1`
// (`&admintools=0` les retire). Ce n'est pas une barrière de sécurité : ces outils ne font que sauter des étapes d'une démonstration locale.
function lessonAdminTools() {
  if (!isTutoMode()) return false;
  let on = false;
  try {
    const q = new URLSearchParams(window.location.search).get('admintools');
    if (q === '1') localStorage.setItem('lp_tuto_admin', '1');
    if (q === '0') localStorage.removeItem('lp_tuto_admin');
    on = localStorage.getItem('lp_tuto_admin') === '1';
  } catch (e) { /* stockage indisponible */ }
  return !!tutoFullAccess || on;
}
// Gestes pour « Auto » : saisie dans un champ, choix dans une liste, clic sur un élément (pour les étapes dont la validation ne se devine pas).
function lessonAutoType(el, value) { if (!el) return; el.value = String(value); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
function lessonAutoClick(el) { if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }
function lessonFxToggle(i, effect) { return document.querySelector(`#libraryDetail input[data-fx-target="trigger"][data-tri="${i}"][data-fx-effect="${effect}"][data-fx-param="enabled"]`); }
function lessonFxBox(i, effect) { const c = lessonFxToggle(i, effect); return c ? c.closest('label').parentElement : null; } // l'effet en entier : case à cocher + réglages
function lessonFxValue(i, effect, param) { const t = lessonTrigger(i); return t && t.fx && t.fx[effect] ? t.fx[effect][param] : undefined; }
function lessonEventsSection() { const t = lessonTrack(); return t ? document.querySelector(`#libraryDetail details[data-fxt-section-key="${t.id}"] > summary`) : null; }
function lessonSlotFirstName(i) { const t = lessonTrack(); const sl = t && t.segmentSlots && t.segmentSlots[i]; const al = sl && (sl.alternatives || []).find(lessonHasFile); return al ? ((al.pendingFile && al.pendingFile.name) || al.remoteFile || '') : ''; }
function lessonSlotFileCount(i) { const t = lessonTrack(); const sl = t && t.segmentSlots && t.segmentSlots[i]; return sl ? (sl.alternatives || []).filter(lessonHasFile).length : 0; }
// Leçon séquentiel à embranchement : les trois villes qui reviennent à Rock City (emplacement 1), avec leur coupure personnalisée.
const LESSON_OTHER_CITIES = [{ si: 0, city: 'Jazz City', fade: 2 }, { si: 2, city: 'Disco City', fade: 0.6 }, { si: 3, city: 'Synth City', fade: 2 }];
function lessonOtherCitySteps(c) {
  const exit = () => { const sl = lessonSlot(c.si); return (sl && (sl.nextOptions || [])[0]) || null; };
  const card = '#libraryDetail .branch-option-card:nth-child(1) ';
  const v = { city: c.city, get fade() { return currentLang() === 'fr' ? String(c.fade).replace('.', ',') : String(c.fade); } };
  return [
    { selector: `#libraryDetail .seq-master-item[data-si="${c.si}"]`, titleKey: 'lbOcPickTitle', textKey: 'lbOcPickText', vars: v,
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === c.si; } },
    { selector: '#libraryDetail input[data-slot-field="hasBranches"]', titleKey: 'lbOcEnableTitle', textKey: 'lbOcEnableText', vars: v,
      done: () => !!exit() },
    { selector: card, titleKey: 'lbOcExitTitle', textKey: 'lbOcExitText', vars: v,
      done: () => { const o = exit(); const rock = lessonSlot(1); return !!(o && rock && o.targetId === rock.id && o.transition); } },
    { useSample: true, selector: card + '[data-role="transitionFileCtrl"]', titleKey: 'lbOcFileTitle', textKey: 'lbOcFileText', names: 'transRock', vars: v,
      done: () => { const o = exit(); return !!(o && o.transition && lessonHasFile(o.transition)); } },
    { selector: '#libraryDetail .branch-options-panel .row', titleKey: 'lbOcTimingTitle', textKey: 'lbOcTimingText', vars: v,
      done: () => { const sl = lessonSlot(c.si); return !!sl && sl.quantization === 'beat' && sl.cutStyle === 'custom' && Math.abs(Number(sl.customCutFadeSec) - c.fade) < 0.01; } },
  ];
}
function lessonSlot(i) { const t = lessonTrack(); return (t && t.segmentSlots && t.segmentSlots[i]) || null; }
function lessonLoopFileCount() { const t = lessonTrack(); return t ? (t.loops || []).filter(lessonHasFile).length : 0; }
function lessonFolderDialogOpen() { return !!document.querySelector('.vrs-batch-modal [data-fi="mode"]'); }
function lessonDialogText() { const m = document.querySelector('.vrs-batch-modal'); return m ? m.textContent : ''; }
function lessonTrack() { return (typeof library !== 'undefined' && library.find(t => t.id === manageLibrarySelectedId)) || null; }
// Fichiers d'exemple de chaque leçon : null tant qu'ils n'existent pas (la bulle dit alors « bientôt disponible »).
const LESSON_SAMPLE_FILES = { static: null, additive: null, random: null, sequential: null, branching: null, embranchement: null };
// Nom du fichier d'exemple cité dans la consigne de dépôt (il porte le tempo : ambiance_120bpm).
const LESSON_SAMPLE_NAMES = {
  static: 'Jazz Lo_No Intro_110bpm.wav',
  additive: 'Jazz Hi CB Only_2bts intro_8M_110bpm.wav, Jazz Hi Drum Only_2bts intro_8M_110bpm.wav, Jazz Hi KB Only_2bts intro_8M_110bpm.wav',
  randAll: 'Jazz Lo 2bts IntroONLY_110bpm.wav, Jazz Lo BS_Dirty South Blender_4M_110bpm.wav, Jazz Lo BS_Fog Machine_4M_110bpm.wav, Jazz Lo BS_Stories Told_4M_110bpm.wav, Jazz Lo BS_Straight Up_4M_110bpm.wav, Jazz Lo BS_Sweet Summer_4M_110bpm.wav, Jazz Lo BS_Walking Strong_4M_110bpm.wav, Jazz Lo DM_DirtRoad 1_4M_110bpm.wav, Jazz Lo DM_DirtRoad 2_4M_110bpm.wav, Jazz Lo DM_DirtRoad 3_4M_110bpm.wav, Jazz Lo KB_Carry On_4M_110bpm.wav, Jazz Lo KB_Fluid Chords_4M_110bpm.wav, Jazz Lo KB_Journey\'s End_4M_110bpm.wav, Jazz Lo KB_Perpetual Sunrise_4M_110bpm.wav, Jazz Lo KB_Simply Said_4M_110bpm.wav, Jazz Lo KB_The Feels_4M_110bpm.wav',
  seqIntro: 'Jazz Hi Intro 2bts.wav',
  seqAlt1: 'Jazz Hi Alt1.1_4M_110bpm.wav, Jazz Hi Alt1.2_4M_110bpm.wav, Jazz Hi Alt1.3_4M_110bpm.wav, Jazz Hi Alt1.4_4M_110bpm.wav',
  seqAlt2: 'Jazz Hi Alt2.1_4M_110bpm.wav, Jazz Hi Alt2.2_4M_110bpm.wav, Jazz Hi Alt2.3_4M_110bpm.wav, Jazz Hi Alt2.4_4M_110bpm.wav',
  seqAlt3: 'Jazz Hi Alt3_4M_110bpm.wav',
  seqAlt4: 'Jazz Hi Alt4_4M_110bpm.wav',
  seqOutro: 'Jazz Hi Outro_4M.wav',
  cityRock: 'Jazz Hi_Rock City_4M_110bpm.wav',
  sfxIce: 'Glaçons 1.wav, Glaçons 2.wav, Glaçons 3.wav',
  sfxGlass: 'Verre 1.wav, Verre 2.wav',
  sfxBar: 'Ambiance Bar.wav',
  cityDisco: 'Jazz Hi_Disco City_4M_110bpm.wav',
  cityJazz: 'Jazz Hi_Jazz City_4M_110bpm.wav, Jazz Hi Jazz City.2_4M_110bpm.wav',
  citySynth: 'Jazz Hi_Synth city_4M_110bpm.wav',
  transDisco: 'Jazz Hi_Trans Disco City_1M.wav',
  transRock: 'Jazz Hi_Trans Rock City_1M.wav',
  transJazz: 'Jazz Hi_Trans Jazz City_1M.wav',
  transSynth: 'Jazz Hi_Trans Synth City_1M.wav',
  // Noms affichés avec un numéro : le dépôt de plusieurs fichiers les trie par ordre alphabétique, et « Hi » passerait avant « Lo »
  // (boucle de référence inversée, retour d'un testeur 18/11). Les fichiers restent ceux du dossier (voir LESSON_SAMPLE_ALIASES).
  embrLoops: 'Jazz 1 Lo_Intro1M_9M_110bpm.wav, Jazz 2 Hi_Intro1M_9M_110bpm.wav',
  embrDetour: 'detour_120bpm_4M.wav',
  replaceV2: 'Jazz Hi v2_Intro1M_9M_110bpm.wav',
  // Dossiers déposés d'un coup (12/12) : séquentiel = intro + Alt1 + Alt2 + outro ; séquentiel à embranchement = les quatre villes (les transitions
  // se déposent à la main, sur chaque sortie).
  seqFolder: 'Jazz Hi Intro 2bts.wav, Jazz Hi Alt1.1_4M_110bpm.wav, Jazz Hi Alt1.2_4M_110bpm.wav, Jazz Hi Alt1.3_4M_110bpm.wav, Jazz Hi Alt1.4_4M_110bpm.wav, Jazz Hi Alt2.1_4M_110bpm.wav, Jazz Hi Alt2.2_4M_110bpm.wav, Jazz Hi Alt2.3_4M_110bpm.wav, Jazz Hi Alt2.4_4M_110bpm.wav, Jazz Hi Outro_4M.wav',
  cityFolder: '1 Jazz City_4M_110bpm.wav, 1 Jazz City.2_4M_110bpm.wav, 2 Rock City_4M_110bpm.wav, 3 Disco City_4M_110bpm.wav, 4 Synth City_4M_110bpm.wav',
};
// Leçon « Hybride à sections » : les 6 morceaux Jazz de la bibliothèque du faux serveur (identifiants de la base de Jules-Antoine, api/demo-client.js)
// et les noms des 7 sections de son morceau « A little walk in Music City », dans l'ordre où la leçon les crée.
const LH_TRACKS = { lo: 'bmvjfdonbsfnkd', seq: 'bmvidx6a4320my', add: 'bmvidtfhvfa5tt', embr: 'bmvidp6unbjfkq', hi: 'bmvilh6aprhhug', rand: 'bmvin15j2vxt4p' };
const LH_POINTS = { 0: [4, 12, 20], 2: [4, 20] };
const LH_NAMES = ['Meet me there', 'This way?', 'Or this one?', 'Would you like to walk a bit more?', 'This is so pretty over there', 'This place is so nice', 'I would like it never ends'];
function lhSec(i) { const t = lessonTrack(); return (t && t.mode === 'hybrid-sequential' && t.sections && t.sections[i]) || null; }
function lhBranch(i, bi) { const s = lhSec(i); return (s && s.branches && s.branches[bi]) || null; }
function lhSecIs(i, key) { const s = lhSec(i); return !!s && s.trackId === LH_TRACKS[key]; }
function lhSecNamed(i) { const s = lhSec(i); return !!s && (s.label || '').trim().toLowerCase() === LH_NAMES[i].toLowerCase(); }
function lhRow(i) { return document.querySelector(`#libraryDetail [data-role="hybridSections"] > .list-block:nth-child(${i + 1})`); }
function lhField(i, name) { const r = lhRow(i); return r ? r.querySelector(`[data-hybrid="${name}"]`) : null; }
// Leçon « 9 · Mode hybride à sections » (sans embranchement) : trois sections bout à bout, d'après « Music City_Hyb. Seq. » de Jules-Antoine (base : bmvzpsnbudo0k8).
// Chaque étape demande un geste (03/11) : les sections sont ajoutées dans l'ordre LHS_ORDER, puis « Monter » remet le séquentiel en tête (LHS_FINAL) ;
// la 2e section (« Le club », en couches) tourne 2 fois et passe à la suite sur des points de transition (ceux de Jules-Antoine sur ce morceau dans « A little walk »).
// Un séquentiel n'a pas de frise unique : il ne peut pas avoir de points, d'où le passage par la 2e section.
const LHS_ORDER = ['add', 'seq', 'lo'];
const LHS_FINAL = ['seq', 'add', 'lo'];
const LHS_NAME = 'Le club';
const LHS_POINTS = [4, 20];
function lhsOrderIs(keys, n) { const t = lessonTrack(); return !!t && t.mode === 'hybrid-sequential' && keys.slice(0, n).every((k, i) => t.sections && t.sections[i] && t.sections[i].trackId === LH_TRACKS[k]); }
function lhsOrderOk(n) { return lhsOrderIs(LHS_ORDER, n); }
function lhsAddSec() { const t = lessonTrack(); return (t && t.mode === 'hybrid-sequential' && (t.sections || []).find(s => s.trackId === LH_TRACKS.add)) || null; }
function lhsMapPreviewHtml() {
  const W = 94, H = 44, y = 10, gap = 22; // 3 cases + flèches, puis « Fin » dans les ~40 px restants
  const boxes = [['Jazz Hi Seq. Branch.', tr('lhMapSeqPlain')], [LHS_NAME, tr('lhMapAddPlain')], ['Jazz Lo Static +FX', tr('lhMapStatic')]];
  let svg = '';
  boxes.forEach(([n, sub], k) => {
    const x = 4 + k * (W + gap);
    svg += `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="5" fill="var(--bg-card, var(--bg))" stroke="var(--accent)"/>`
      + `<text x="${x + W / 2}" y="${y + 19}" text-anchor="middle" font-size="8.5" fill="var(--text)">${escapeHtml(n)}</text>`
      + `<text x="${x + W / 2}" y="${y + H - 8}" text-anchor="middle" font-size="7" fill="var(--text-dim)">${escapeHtml(sub)}</text>`;
    const x2 = x + W + gap;
    svg += `<path d="M${x + W} ${y + H / 2} L${x2 - 4} ${y + H / 2}" stroke="var(--border)" stroke-width="1.4" fill="none"/><path d="M${x2 - 8} ${y + H / 2 - 3} L${x2 - 3} ${y + H / 2} L${x2 - 8} ${y + H / 2 + 3}" stroke="var(--border)" stroke-width="1.4" fill="none"/>`;
  });
  const xe = 4 + 3 * (W + gap);
  svg += `<rect x="${xe - 4}" y="${y + 6}" width="${400 - xe}" height="${H - 12}" rx="5" fill="none" stroke="var(--border)"/><text x="${(xe - 4 + 400) / 2 - 2}" y="${y + H / 2 + 3}" text-anchor="middle" font-size="8" fill="var(--text-dim)">${escapeHtml(tr('lhsMapEnd'))}</text>`;
  return `<svg class="tour-map-preview" viewBox="0 0 400 64" role="img" aria-label="${escapeAttr(tr('lhsMapAria'))}">${svg}</svg>`;
}
// Aperçu de la carte finale (2e bulle de la leçon) : « A little walk in Music City » en arbre, de gauche à droite, comme la carte des chemins.
// Sections 1 à 7 puis la fin ; sous chaque nom, seulement le mode de lecture du morceau (demande de Jules-Antoine, 02/11).
function lhMapPreviewHtml() {
  const W = 96, H = 44, col = [4, 112, 220, 336], rowY = [8, 60, 112, 164];
  const node = (x, y, n, sub, w) => {
    const words = String(n).split(' '); const lines = [''];
    words.forEach(wd => { const cur = lines[lines.length - 1]; if ((cur + ' ' + wd).trim().length > 17 && cur) lines.push(wd); else lines[lines.length - 1] = (cur + ' ' + wd).trim(); });
    const txt = lines.slice(0, 2).map((l, k) => `<text x="${x + (w || W) / 2}" y="${y + 14 + k * 10}" text-anchor="middle" font-size="8.5" fill="var(--text)">${escapeHtml(l)}</text>`).join('');
    return `<rect x="${x}" y="${y}" width="${w || W}" height="${H}" rx="5" fill="var(--bg-card, var(--bg))" stroke="var(--accent)"/>${txt}`
      + (sub ? `<text x="${x + (w || W) / 2}" y="${y + H - 5}" text-anchor="middle" font-size="7" fill="var(--text-dim)">${escapeHtml(sub)}</text>` : '');
  };
  const line = (x1, y1, x2, y2) => `<path d="M${x1} ${y1} C${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}" fill="none" stroke="var(--border)" stroke-width="1.4"/>`;
  const mid = r => r + H / 2;
  const leaves = [[LH_NAMES[3], tr('lhMapEmbr')], [LH_NAMES[4], tr('lhMapStatic')], [LH_NAMES[5], tr('lhMapRandom')], [LH_NAMES[6], tr('lhMapStatic')]];
  const rootY = (rowY[1] + rowY[2]) / 2, aY = (rowY[0] + rowY[1]) / 2, bY = (rowY[2] + rowY[3]) / 2;
  let svg = line(col[0] + W, mid(rootY), col[1], mid(aY)) + line(col[0] + W, mid(rootY), col[1], mid(bY));
  [0, 1].forEach(k => { svg += line(col[1] + W, mid(aY), col[2], mid(rowY[k])); svg += line(col[1] + W, mid(bY), col[2], mid(rowY[k + 2])); });
  rowY.forEach(y => { svg += line(col[2] + W, mid(y), col[3], mid(rootY)); });
  svg += node(col[0], rootY, LH_NAMES[0], tr('lhMapRoot')) + node(col[1], aY, LH_NAMES[1], tr('lhMapSeq')) + node(col[1], bY, LH_NAMES[2], tr('lhMapAdd'));
  leaves.forEach(([n, sub], k) => { svg += node(col[2], rowY[k], n, sub); });
  svg += node(col[3], rootY, tr('hybridBranchEnd'), '', 60);
  return `<svg class="tour-map-preview" viewBox="0 0 400 216" role="img" aria-label="${escapeAttr(tr('lhMapAria'))}">${svg}</svg>`;
}
// Points de transition posés sur la frise d'une section : exactement ceux du morceau de Jules-Antoine (en temps, 0 = 1er temps de la mesure 1).
function lhPoints(i) { const r = lhRow(i); return r ? r.querySelector('[data-role="hybridPoints"]') : null; }
function lhPointsAre(i, beats) { const s = lhSec(i); return !!s && (s.transitionPoints || []).slice().sort((a, b) => a - b).join() === beats.join(); }
// Flèches au-dessus des cases de la frise où poser les points (début des mesures visées), comme la flèche « mesure 9 » de la leçon Statique.
function lhPointArrows(i, beats) {
  return (beats || LH_POINTS[i]).map(beat => ({ bar: beat / 4 + 1, label: '', point: () => {
    const p = lhPoints(i); const cell = p && p.querySelector(`[data-beat="${beat}"]`);
    if (!cell) return null;
    const r = cell.getBoundingClientRect();
    return r.width ? { x: r.left + r.width / 2, y: r.top - 2 } : null;
  } }));
}
function lhBranchSwitch(i, bi, mode) { const b = lhBranch(i, bi); return !!b && b.switchMode === mode; }
function lhBranchField(i, bi, name) { const r = lhRow(i); const card = r && r.querySelectorAll('[data-role="branchList"] > .list-block')[bi]; return card ? card.querySelector(`[data-branch="${name}"]`) : null; }
// Les branches restantes du morceau de Jules-Antoine, posées par la leçon une fois le tronc fait : 2 → 5, 3 → 6 et 7 ; 5, 6 et 7 → fin. Une seule fois.
function lhCompleteMap() {
  const t = lessonTrack();
  if (!t || t.mode !== 'hybrid-sequential' || (t.sections || []).length !== 4) return;
  const secs = t.sections;
  const section = (key, label) => { const s = { id: genId(), label, trackId: LH_TRACKS[key], maxLoops: null, switchMode: 'end', transitionPoints: [], fadeSec: 0.5, transition: null, branches: [], defaultNext: null, skipIntro: false, freeReturn: hybridFreeReturn(t) }; secs.push(s); return s; };
  const branch = (from, targetId) => { from.branches = from.branches || []; from.branches.push({ id: genId(), targetId, label: '', switchMode: 'end', transition: null }); };
  const s5 = section('hi', LH_NAMES[4]); branch(secs[1], s5.id); branch(s5, 'end');
  const s6 = section('rand', LH_NAMES[5]); branch(secs[2], s6.id); branch(s6, 'end');
  const s7 = section('hi', LH_NAMES[6]); branch(secs[2], s7.id); branch(s7, 'end');
  hasUnsavedEdits = true;
  renderLibrary();
}
// La boucle de détour de la leçon d'embranchement n'est montrée que lorsque son fichier d'exemple est en ligne.
function lessonDetourReady() { return lessonStepFileNames({ names: 'embrDetour' }).every(n => !!LESSON_SAMPLE_URLS[n]); }
// done(ctx) : true quand le geste est fait -> la leçon avance seule. clickDone : un clic sur la cible suffit.
// Sans done ni clickDone : étape manuelle (« Suivant »). enter(ctx) : photographie l'état à l'arrivée sur l'étape.
// Nettoyage commun à toutes les leçons (Backstage des compositeurs) : le morceau d'essai est supprimé, puis la
// suppression est sauvegardée (une suppression n'est définitive qu'une fois sauvegardée). « Garder ce morceau » existe.
// Absentes d'une éventuelle version publique sans compte : rien n'y est jamais enregistré.
// Après un dépôt de plusieurs fichiers dont les noms portent le tempo / la longueur (« _120bpm », « _64M »), le moteur
// ouvre une petite fenêtre de confirmation : la leçon la met en surbrillance et attend le clic sur « Appliquer ».
// Sans fenêtre (rien à proposer, ou fonction fermée) l'étape est sautée.
// ---- Début commun des leçons du moteur (12/12, décision de Jules-Antoine) : un morceau se crée TOUJOURS en déposant le dossier de ses fichiers.
// Même geste dans chaque leçon : déposer le dossier, lire la structure proposée, continuer, vérifier le rangement, créer le morceau.
// o : { folder, names, mode, preset (le nom du dossier dit le mode : étape de lecture) ou non (à choisir : étape imposée),
//       readKey (texte de l'étape « structure »), dialog: 'grid' | 'grouped' | null (statique : créé dès « Continuer »), dialogSteps: [...] }
function lessonFolderOf(st) { const x = st && st.steps && st.steps.find(y => y.folder); return x ? x.folder : ''; }
function lessonImportMode() { const m = document.querySelector('.vrs-batch-modal [data-fi="mode"]'); return m ? m.value : null; }
function lessonImportSteps(o) {
  const second = '.vrs-batch-modal [data-vbd-file], .vrs-batch-modal [data-rg]';
  const steps = [
    { useSample: true, folder: o.folder, names: o.names, selector: '#libraryFolderDrop', titleKey: 'lmDropTitle', textKey: 'lmDropText',
      enter: (c) => { c.baseLen = library.length; }, done: () => lessonFolderDialogOpen() },
    o.preset
      ? { selector: '.vrs-batch-modal [data-fi="mode"]', titleKey: 'lmReadTitle', textKey: o.readKey }
      : { selector: '.vrs-batch-modal [data-fi="mode"]', titleKey: 'lmChooseTitle', textKey: o.readKey, required: true, done: () => lessonImportMode() === o.mode },
    { selector: '.vrs-batch-modal [data-fi-btn="go"]', titleKey: 'lfGoTitle', textKey: o.dialog ? 'lfGoText' : 'lmGoStaticText',
      done: (c) => (o.dialog ? !!document.querySelector(second) : library.length > c.baseLen) },
    ...(o.dialogSteps || []),
  ];
  if (o.dialog) steps.push({ selector: o.dialog === 'grid' ? '.vrs-batch-modal [data-rg-btn="ok"]' : '.vrs-batch-modal [data-vbd="confirm"]', titleKey: 'lfCreateTitle', textKey: 'lfCreateText',
    // Le morceau existe : on avance, même si la fenêtre « tempo repéré » s'ouvre ensuite (HINTS_DIALOG_STEP la prend en charge).
    done: (c) => library.length > c.baseLen });
  return steps;
}
// Menu d'un fichier dans la fenêtre de rangement (son nom commence par `start`).
function lessonDialogFileSelect(start) {
  const row = [...document.querySelectorAll('.vrs-batch-modal .vrs-batch-file')].find(r => { const n = r.querySelector('span[title]'); return n && n.title.startsWith(start); });
  return row ? row.querySelector('select[data-vbd-file]') : null;
}
const lessonOpenItem = key => () => { const t = lessonTrack(); if (t && seqSelectedSlotIndex.get(t.id) !== key) { seqSelectedSlotIndex.set(t.id, key); renderLibrary(); } };
const HINTS_DIALOG_STEP = { selector: '.vrs-batch-overlay .vrs-batch-modal', titleKey: 'lsHintsTitle', textKey: 'lsHintsText',
  skip: () => !document.querySelector('.vrs-batch-overlay'),
  done: () => !document.querySelector('.vrs-batch-overlay'),
  onBack: () => { const o = document.querySelector('.vrs-batch-overlay'); if (o) o.remove(); } }; // « Précédent » ferme la fenêtre : elle ne reste pas devant l'étape revue
// Thèmes du menu « Tutoriel » : les leçons y sont regroupées. `public` (sur une leçon) = ouverte dans la version sans compte
// (mode démo) ; les autres y restent visibles avec la mention « nécessite un compte ». Un thème sans leçon s'affiche « bientôt ».
// Titre de la vidéo du bloc vidéo de la leçon AdReel (gameplay de « Music City », la même que celle de la leçon « Versioning »).
const LESSON_ADREEL_VIDEO = { title: 'Gameplay de Music City : de la rue au club de jazz' };
// Leçon Versioning : l'atelier (cadre) a fini sa partie (message « lessonDone », voir 41-envoi-r2-et-bibliotheque-video.js).
let atelierLessonFinished = false;
function onAtelierLessonDone() { atelierLessonFinished = true; }
// Première vidéo du premier bloc vidéo de l'AdReel en cours (celle que la leçon fait remplir).
function lessonAdreelVideo() { const b = blocks.find(x => x.type === 'video'); return b && b.videos && b.videos[0] || null; }
// Fichiers d'exemple de la leçon d'envoi de fichiers (25/10) : À DÉPOSER par Jules-Antoine dans media.layerpitch.com/tuto/ (images légères, JPG ~300 Ko ; la vidéo est la même que celle de la leçon Versioning).
// Texte de présentation du pack « 8 bits Comptines » de Jules-Antoine (leçon pack) : version dans la langue du Backstage.
const PACK_8BIT_TEXT = (typeof currentLang === 'function' && currentLang() === 'en')
  ? 'I’m the same age as Nintendo’s FamiCom… I’ve played on the NES, Master System, Mega Drive, Game Boy, Super Nintendo, Game Gear, GameCube, PlayStation, Xbox… So when I became a dad, just as fakebit was taking the world by storm, I almost had to revisit some nursery rhymes with a chiptune twist!'
  : 'J’ai le même âge que la FamiCon de Nintendo… J’ai joué à la Nes, à la mastersystem, à la mega drive, à la gameboy, la supernes, la game gear, la gamecube, la PlayStation, la Xbox… Alors quand je suis devenu papa, alors que le fakebit explosait à la face du monde, j’étais presque obligé de revisiter quelques comptines à la sauce chiptune !';
// Texte de présentation de l'album de la leçon « Vendre une OST interactive » (dans la langue du Backstage).
const ALBUM_TEXT = (typeof currentLang === 'function' && currentLang() === 'en')
  ? 'Discover the Music City OST, winner at the OST Awards! Listen to every track as if you were in the heart of the game, make your versions evolve, pick your settings, or hear a new random version each time!'
  : 'Retrouvez l’OST de Music City, primée aux OST Awards ! Écoutez tous les morceaux comme si vous étiez au cœur du jeu, faites évoluer vos versions, choisissez vos réglages ou écoutez une nouvelle version aléatoire à chaque fois !';
// Pochette d'exemple de l'album (image du dépôt, servie avec le site : pas besoin du stockage des médias).
const ALBUM_COVER = { name: 'music-city-cover.jpg', url: './images/tuto-music-city-cover.jpg' };
// Illustration d'exemple du pack (image réelle du pack « 8 bits Comptines », copiée dans le dépôt).
const PACK_ILLUSTRATION = { name: 'illustration-8-bits.png', url: './images/tuto-8bits-illustration.png' };
// Filigrane d'exemple du pack (même image que l'illustration dans le vrai pack « 8 bits Comptines »).
const PACK_WATERMARK = { name: 'filigrane-8-bits.png', url: './images/tuto-8bits-illustration.png' };
const UPLOAD_KIT = {
  // Images « Alone » (réduites) et petit film de présentation : fichiers du dépôt, servis avec le site (aucun dépôt dans le stockage des médias).
  url: name => ({ 'alone-ponton.jpg': './images/tuto-ponton.jpg', 'alone-brume.jpg': './images/tuto-brume.jpg', 'alone-rameur.jpg': './images/tuto-rameur.jpg', 'layerpitch-le-film.mp4': './images/tuto-film.mp4', [ALBUM_COVER.name]: ALBUM_COVER.url }[name] || ('https://media.layerpitch.com/tuto/' + encodeURIComponent(name))),
  photo: { name: 'alone-ponton.jpg' }, thumb: { name: 'alone-brume.jpg' }, cover: { name: 'alone-rameur.jpg' }, album: ALBUM_COVER,
  video: { name: 'layerpitch-le-film.mp4' },
};
const LESSON_THEMES = [
  { id: 'engine', titleKey: 'lessonThemeEngine' },
  { id: 'pitch', titleKey: 'lessonThemePitch' },
  { id: 'preprod', titleKey: 'lessonThemePreprod' },
  // « Prise en main » (12/12) : ce qui sert partout dans le Backstage, hors métier (raccourcis clavier ; d'autres astuces plus tard).
  { id: 'basics', titleKey: 'lessonThemeBasics' },
];
// Page où se joue une leçon : le Backstage lui-même, ou une autre page du mode tutoriel (liste des projets, espace Projet).
// `page: 'pack'` (05/11, leçon « Jouer en direct sur une vidéo ») : la page publique du pack d'exemple « Music City » (pack-lecons.js).
function lessonPageUrl(l) { if (l && l.steps) return window.location.pathname; if (l && l.page === 'pack') return 'pack.html?id=p-music-city'; return l && l.page === 'projet' ? 'projet.html' : (l && l.page === 'projets' ? 'projets.html' : window.location.pathname); }
// Adresse complète d'une leçon dans le mode tutoriel (la page de la leçon + ?tuto&lesson=…).
function lessonTutoUrl(l, id) { const base = lessonPageUrl(l); return base + (base.includes('?') ? '&' : '?') + 'tuto&lesson=' + encodeURIComponent(id) + '&lang=' + currentLang(); }
function lessonIsPublic(lesson) { return !!(lesson && lesson.public); }
// Départ des leçons « Préproduction » dans le Backstage (26/10) : on montre le lien « Projets » de la barre latérale, puis la leçon continue sur
// projets.html (qui mène au projet pour les leçons du projet) ; voir projet-lecons.js.
// Compteur sur toute la leçon (12/12) : les leçons « Préproduction » commencent ici puis continuent sur la liste des projets et dans le
// projet (projet-lecons.js). La bulle affiche le total de la leçon entière (« 1 / 11 ») ; ?lstep dit à la page suivante où on en est.
function preprodShownSteps() { const st = GUIDE.state(); return st ? st.steps.filter(x => !(x.skip && x.skip(st.ctx))).length : 2; }
function preprodRemainingSteps(id) {
  const P = window.LayerPitchProjetLessons;
  if (!P || !P.countSteps) return 0;
  return id === 'pj-create' ? P.countSteps('pj-create') : P.countSteps('pj-open') + P.countSteps(id);
}
function preprodEntrySteps(id, introTextKey) {
  return [
    { titleKey: 'plCreateIntroTitle', textKey: introTextKey },
    { selector: '#navLinkProjects', titleKey: 'plCreateNavTitle', textKey: 'plCreateNavText', clickDone: true,
      enter: () => { const a = document.getElementById('navLinkProjects'); if (a) a.setAttribute('href', 'projets.html?tuto&lesson=' + id + '&lstep=' + preprodShownSteps() + '&lang=' + currentLang()); } },
  ];
}
const LESSONS = [
  { id: 'static', theme: 'engine', public: true, titleKey: 'lessonStaticTitle', descKey: 'lessonStaticDesc', steps: [
    // Message d'accueil : premier écran de la leçon (étape manuelle, sans zone en surbrillance).
    { titleKey: 'lsWelcomeTitle', textKey: 'lsWelcomeText' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lsLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    // Dossier d'un seul fichier : LayerPitch PROPOSE « statique » (sans le choisir : le nom du dossier ne le dit pas) ; on accepte la proposition.
    ...lessonImportSteps({ folder: 'Jazz Lo', names: 'static', mode: 'static', preset: false, readKey: 'lsReadText', dialog: null }),
    { selector: '#libraryDetail input[data-field="loopable"]', titleKey: 'lsLoopTitle', textKey: 'lsLoopText',
      done: () => { const t = lessonTrack(); return !!t && !!t.loopable; } },
    // Le fichier d'exemple n'est pas préparé pour boucler seul : la leçon exige « Quantifié » (required : pas de « Passer
    // l'étape », elle n'avance que lorsque c'est fait). Le tempo et les points de boucle n'existent qu'en Quantifié.
    { selector: '#libraryDetail select[data-field="loopEngine"]', titleKey: 'lsEngineTitle', textKey: 'lsEngineText', required: true,
      done: () => { const t = lessonTrack(); return !!t && t.loopEngine === 'quantized'; } },
    { selector: '#libraryDetail input[data-field="bpm"]', titleKey: 'lsVerifyTitle', textKey: 'lsVerifyText' },
    // Flèche sur la barre de la 31e mesure : le morceau d'exemple fait 30 mesures (+ résonances), la sortie se place à la fin.
    { selector: '#libraryDetail [data-role="loopTimelineHost"]', titleKey: 'lsPointsTitle', textKey: 'lsPointsText', arrow: { bar: 9, labelKey: 'lsArrowOut' } },
    // Écoute imposée : pas de « Suivant ». L'étape n'avance que lorsqu'un rebouclage a réellement été entendu (la position de lecture
    // revient en arrière depuis la fin de la boucle), pas seulement après un clic sur « Prévisualiser ».
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'lsListenTitle', textKey: 'lsListenText', listenTarget: '#libraryDetail [data-role="previewHost"]', clickDone: true,
      enter: (c) => { c.prevPos = null; c.wrapped = false; },
      done: (c) => {
        if (c.wrapped) return true;
        const row = document.querySelector('#libraryDetail [data-role="previewHost"] .track-row-wrapper');
        const lp = row && row.lpControl && row.lpControl.loopPosition && row.lpControl.loopPosition();
        if (!lp) { c.prevPos = null; return false; }
        if (c.prevPos != null && c.prevPos >= lp.out - 2 && lp.pos < c.prevPos - 0.5) c.wrapped = true;
        c.prevPos = lp.pos;
        return c.wrapped;
      } },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'lsEndTitle', textKey: 'lsEndText', final: true },
  ] },
  { id: 'embranchement', theme: 'engine', public: true, titleKey: 'lessonEmbrTitle', descKey: 'lessonEmbrDesc', steps: [
    // Message d'accueil : premier écran de la leçon (étape manuelle, sans zone en surbrillance).
    { titleKey: 'leWelcomeTitle', textKey: 'leWelcomeText' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lsLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    ...lessonImportSteps({ folder: 'Jazz Hi-Lo embranchement', names: 'embrLoops', mode: 'embranchement-vertical', preset: true, readKey: 'leReadText', dialog: 'grid',
      dialogSteps: [{ selector: '.vrs-batch-modal .vrs-batch-body', titleKey: 'leGridTitle', textKey: 'leGridText' }] }),
    HINTS_DIALOG_STEP,
    { selector: '#libraryDetail [data-role="modeMaster"]', titleKey: 'leCheckTitle', textKey: 'leCheckText' },
    { selector: '#libraryDetail .seq-master-item[data-si="0"]', titleKey: 'leRefTitle', textKey: 'leRefText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 0; } },
    { selector: '#libraryDetail input[data-field="bpm"]', titleKey: 'leBpmTitle', textKey: 'leBpmText' },
    { selector: '#libraryDetail [data-role="embrLoopTimelineHost"]', titleKey: 'lePointsTitle', textKey: 'lePointsText', names: 'embrLoops' },
    { selector: '#libraryDetail .seq-master-item[data-si="1"]', titleKey: 'leSecondTitle', textKey: 'leSecondText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 1; } },
    { selector: '#libraryDetail input[data-embr-loop-field="label"]', titleKey: 'leLabelTitle', textKey: 'leLabelText' },
    { selector: '#libraryDetail select[data-embr-loop-field="switchQuantize"]', titleKey: 'leQuantTitle', textKey: 'leQuantText' },
    // Style de coupure « personnalisé » : le fondu se règle alors à la seconde près (0,5 s pour ces deux boucles).
    { selector: '#libraryDetail select[data-embr-loop-field="cutStyle"]', titleKey: 'leCutTitle', textKey: 'leCutText',
      done: () => { const t = lessonTrack(); const l = t && (t.loops || [])[1]; return !!l && l.cutStyle === 'custom'; } },
    { selector: '#libraryDetail input[data-embr-loop-field="customCutFadeSec"]', titleKey: 'leFadeTitle', textKey: 'leFadeText' },
    // Simple mention (rien à cocher) : volontairement sans zone en surbrillance, qui inciterait à cocher la case.
    { titleKey: 'leTransTitle', textKey: 'leTransText' },
    // Boucle de détour : un fichier à part, joué ponctuellement au clic (mesures et tempo propres).
    { selector: '#libraryDetail [data-action="add-embr-loop"]', titleKey: 'ldAddTitle', textKey: 'ldAddText', skip: () => !lessonDetourReady(),
      done: () => { const t = lessonTrack(); return !!t && (t.loops || []).length >= 3; } },
    { selector: '#libraryDetail .seq-master-item[data-si="2"]', titleKey: 'ldOpenTitle', textKey: 'ldOpenText', skip: () => !lessonDetourReady(),
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 2; } },
    { useSample: true, selector: '#libraryDetail [data-role="embrLoopFileCtrl"]', titleKey: 'ldFileTitle', textKey: 'ldFileText', names: 'embrDetour', skip: () => !lessonDetourReady(),
      done: () => { const t = lessonTrack(); return !!t && lessonHasFile((t.loops || [])[2]); } },
    { selector: '#libraryDetail input[data-embr-loop-field="isDetour"]', titleKey: 'ldFlagTitle', textKey: 'ldFlagText', skip: () => !lessonDetourReady(),
      done: () => { const t = lessonTrack(); const l = t && (t.loops || [])[2]; return !!l && !!l.isDetour; } },
    { selector: '#libraryDetail .row:has([data-embr-loop-field="bars"])', titleKey: 'ldSetTitle', textKey: 'ldSetText', skip: () => !lessonDetourReady() },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'leListenTitle', textKey: 'leListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'leEndTitle', textKey: 'leEndText', final: true },
  ] },
  // Leçon 3 (12/12) : remplacer le fichier d'une boucle sans perdre ses réglages. Une seule habitude dans toutes les leçons :
  // un fichier se dépose (dossier pour créer un morceau, fichier sur la place de l'ancien pour le remplacer). Le morceau à embranchement
  // de la leçon 2 est déjà dans la bibliothèque (api/demo-client.js).
  { id: 'replace', theme: 'engine', public: true, titleKey: 'lessonReplaceTitle', descKey: 'lessonReplaceDesc', steps: [
    { titleKey: 'lrepWelcomeTitle', textKey: 'lrepWelcomeText' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lsLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    { selector: '#libraryDetail .seq-master-item[data-si="1"]', titleKey: 'lrepOpenTitle', textKey: 'lrepOpenText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 1; } },
    { selector: '#libraryDetail .row:has([data-embr-loop-field="label"])', titleKey: 'lrepKeepTitle', textKey: 'lrepKeepText' },
    { useSample: true, selector: '#libraryDetail [data-role="embrLoopFileCtrl"]', titleKey: 'lrepDropTitle', textKey: 'lrepDropText', names: 'replaceV2',
      done: () => { const t = lessonTrack(); const l = t && (t.loops || [])[1]; return !!(l && l.pendingFile && /v2/.test(l.pendingFile.name)); } },
    { selector: '#libraryDetail input[data-embr-loop-field="label"]', titleKey: 'lrepCheckTitle', textKey: 'lrepCheckText' },
    { selector: '#libraryDetail [data-action="remove-embr-loop"][data-li="1"]', titleKey: 'lrepNoDeleteTitle', textKey: 'lrepNoDeleteText' },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'leListenTitle', textKey: 'lrepListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'lrepEndTitle', textKey: 'lrepEndText', final: true },
  ] },
  { id: 'additive', theme: 'engine', public: true, titleKey: 'lessonAdditiveTitle', descKey: 'lessonAdditiveDesc', steps: [
    // Message d'accueil : premier écran de la leçon (étape manuelle, sans zone en surbrillance).
    { titleKey: 'laWelcomeTitle', textKey: 'laWelcomeText' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lsLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    ...lessonImportSteps({ folder: 'Jazz Hi couches', names: 'additive', mode: 'vertical', preset: true, readKey: 'laReadText', dialog: 'grid',
      dialogSteps: [{ selector: '.vrs-batch-modal .vrs-batch-body', titleKey: 'laGridTitle', textKey: 'laGridText' }] }),
    HINTS_DIALOG_STEP,
    { selector: '#libraryDetail [data-role="modeMaster"]', titleKey: 'laCheckTitle', textKey: 'laCheckText' },
    // Si la confirmation « tempo et mesures repérés » a déjà passé le moteur en « Quantifié », la leçon le dit (étape de
    // lecture) au lieu de demander un geste déjà fait.
    { selector: '#libraryDetail select[data-field="loopEngine"]', titleKey: 'laEngineTitle', textKey: 'laEngineText', required: true,
      skip: () => { const t = lessonTrack(); return !!t && t.loopEngine === 'quantized'; },
      enter: (c) => { c.engineManual = true; },
      done: () => { const t = lessonTrack(); return !!t && t.loopEngine === 'quantized'; } },
    { selector: '#libraryDetail select[data-field="loopEngine"]', titleKey: 'laEngineAutoTitle', textKey: 'laEngineAutoText',
      skip: (c) => !!c.engineManual },
    { selector: '#libraryDetail [data-role="loopTimelineHost"]', titleKey: 'laPointsTitle', textKey: 'laPointsText', arrow: [{ bar: 1.5, labelKey: 'laArrowIn' }, { bar: 9.5, labelKey: 'laArrowOut' }] },
    // Le pilotage des couches se règle AVANT l'écoute : boutons nommés (par défaut), ou curseur à seuils (RTPC).
    // Le champ « Label » n'existe que lorsqu'une couche est ouverte : on demande d'abord de cliquer dessus.
    { selector: '#libraryDetail .seq-master-item[data-si="0"]', titleKey: 'laSelectTitle', textKey: 'laSelectText',
      skip: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 0; },
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 0; } },
    { selector: '#libraryDetail input[data-field="label"]', titleKey: 'laButtonsTitle', textKey: 'laButtonsText' },
    // Curseur qui remplace les boutons : pas à pas (feu vert « rtpc », admin seulement pour l'instant). 
    // « Infos du morceau » s'ouvre toute seule : la zone des curseurs y est entourée tout de suite (pas de choix à faire,
    // c'est le but de la leçon).
    { selector: '#libraryDetail [data-role="fxSlidersHost"]', titleKey: 'laSl0Title', textKey: 'laSl0Text', group: 'sliders',
      skip: () => !fxOpen('rtpc'),
      enter: () => { const t = lessonTrack(); if (t && seqSelectedSlotIndex.get(t.id) !== 'trackinfo') { seqSelectedSlotIndex.set(t.id, 'trackinfo'); renderLibrary(); } } },
    { selector: '#libraryDetail [data-action="add-fx-slider"]', titleKey: 'laSl2Title', textKey: 'laSl2Text', group: 'sliders',
      skip: () => !fxOpen('rtpc'),
      done: () => { const t = lessonTrack(); return !!t && (t.fxSliders || []).length >= 1; } },
    { selector: '#libraryDetail [data-field="fxSlider"][data-fxs-prop="label"]', titleKey: 'laSl3Title', textKey: 'laSl3Text', group: 'sliders',
      skip: () => !fxOpen('rtpc') || !fxSliderExists() },
    { selector: '#libraryDetail [data-field="fxSlider"][data-fxs-prop="visible"]', titleKey: 'laSl4Title', textKey: 'laSl4Text', group: 'sliders',
      skip: () => !fxOpen('rtpc') || !fxSliderExists(),
      done: () => { const t = lessonTrack(); const sl = t && (t.fxSliders || [])[0]; return !!sl && !!sl.visible; } },
    { selector: '#libraryDetail [data-field="fxSlider"][data-fxs-prop="intensity"]', titleKey: 'laSl5Title', textKey: 'laSl5Text', group: 'sliders',
      skip: () => !fxOpen('rtpc') || !fxSliderExists(),
      done: () => { const t = lessonTrack(); const sl = t && (t.fxSliders || [])[0]; return !!sl && !!sl.intensity; } },
    { selector: '#libraryDetail [data-field="fxSliderIntensityBound"]', titleKey: 'laSl6Title', textKey: 'laSl6Text', group: 'sliders',
      skip: () => !fxOpen('rtpc') || !fxSliderExists() },
    { selector: '#libraryDetail [data-field="fxSlider"][data-fxs-prop="defaultValue"]', titleKey: 'laSl7Title', textKey: 'laSl7Text', group: 'sliders',
      skip: () => !fxOpen('rtpc') || !fxSliderExists(),
      done: () => { const t = lessonTrack(); const sl = t && (t.fxSliders || [])[0]; return !!sl && Number(sl.defaultValue) === 0; } },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'laListenTitle', textKey: 'laListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { selector: '#libraryDetail [data-role="previewHost"]', titleKey: 'laIntensityTitle', textKey: 'laIntensityText' },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'laEndTitle', textKey: 'laEndText', final: true },
  ] },
  { id: 'random', theme: 'engine', public: true, titleKey: 'lessonRandomTitle', descKey: 'lessonRandomDesc', steps: [
    // Message d'accueil : premier écran de la leçon (étape manuelle, sans zone en surbrillance).
    { titleKey: 'lrWelcomeTitle', textKey: 'lrWelcomeText' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lsLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    ...lessonImportSteps({ folder: 'Jazz Lo couches aléatoires', names: 'randAll', mode: 'vertical-random', preset: true, readKey: 'lrModeText', dialog: 'grouped',
      dialogSteps: [
        { selector: '.vrs-batch-modal .vrs-batch-body', titleKey: 'lrReadTitle', textKey: 'lrReadText' },
        { selector: () => lessonDialogPoolSilent('Jazz Lo KB'), titleKey: 'lrSilentTitle', textKey: 'lrSilentText',
          done: () => { const c = lessonDialogPoolSilent('Jazz Lo KB'); return !!c && c.checked; } },
      ] }),
    // Le morceau vient d'être créé par l'import : son écran s'ouvre sur « Infos du morceau », on affiche la section pour voir ses pools.
    { selector: '#libraryDetail [data-role="vrsPools"]', titleKey: 'lrCheckTitle', textKey: 'lrCheckText',
      enter: () => { const t = lessonTrack(); if (t && (t.sections || []).length && seqSelectedSlotIndex.get(t.id) !== 0) { seqSelectedSlotIndex.set(t.id, 0); renderLibrary(); } } },
    { selector: '#libraryDetail input[data-section-field="bpm"]', titleKey: 'lrBpmTitle', textKey: 'lrBpmText' },
    { selector: '#libraryDetail [data-role="loopTimelineHost"]', titleKey: 'lrPointsTitle', textKey: 'lrPointsText' },
    { selector: '#libraryDetail .seq-master-item[data-seq-key="vrsIntro"]', titleKey: 'lrIntroOpenTitle', textKey: 'lrIntroOpenText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 'vrsIntro'; } },
    // L'intro (2 temps, moins d'une mesure) est rangée toute seule, mais sa durée se règle à la main : 1 mesure de 2 temps.
    { selector: '#libraryDetail [data-role="introTimingRows"]', titleKey: 'lrIntroSetTitle', textKey: 'lrIntroSetText',
      done: () => { const t = lessonTrack(); return !!t && !!t.intro && Number(t.intro.bars) === 1 && Number(t.intro.beatsPerBar) === 2; } },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'lrListenTitle', textKey: 'lrListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    // Compresseur sur la basse (22/10) : réglages de Jules-Antoine (seuil -30 dB, ratio 4, gain +2 dB). Ignoré tant que les effets par voix sont fermés.
    { selector: () => lessonBassFxToggle(), titleKey: 'lrCompOpenTitle', textKey: 'lrCompOpenText', skip: () => !fxOpen('fx_per_voice') || lessonBassPoolIndex() < 0,
      // On quitte l'écran de l'intro : les effets des pools se trouvent dans l'écran de la section.
      enter: () => { const t = lessonTrack(); if (t && (t.sections || []).length && seqSelectedSlotIndex.get(t.id) !== 0) { seqSelectedSlotIndex.set(t.id, 0); renderLibrary(); } },
      done: () => { const b = lessonBassFxToggle(); return !!b && expandedAltPoolKeys.has(b.dataset.fxKey); } },
    { selector: () => lessonBassCompressorCheckbox(), titleKey: 'lrCompOnTitle', textKey: 'lrCompOnText', skip: () => !fxOpen('fx_per_voice') || lessonBassPoolIndex() < 0,
      done: () => !!lessonBassCompressor() },
    { selector: () => { const c = lessonBassCompressorCheckbox(); return c ? c.closest('label').parentElement : null; }, titleKey: 'lrCompSetTitle', textKey: 'lrCompSetText', skip: () => !fxOpen('fx_per_voice') || lessonBassPoolIndex() < 0,
      done: () => { const c = lessonBassCompressor(); return !!c && c.threshold === -30 && c.ratio === 4 && c.makeup === 2; } },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'lrEndTitle', textKey: 'lrEndText', final: true },
  ] },
  { id: 'sequential', theme: 'engine', public: true, titleKey: 'lessonSequentialTitle', descKey: 'lessonSequentialDesc', steps: [
    // Message d'accueil : premier écran de la leçon (étape manuelle, sans zone en surbrillance).
    { titleKey: 'lqWelcomeTitle', textKey: 'lqWelcomeText' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lsLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    // Le dossier « Jazz Hi Seq. Rand. » garde un nom FLOU (12/12, voulu par Jules-Antoine) : LayerPitch ne présélectionne rien et sa suggestion
    // (« randomisé », à cause des familles Alt1.1, Alt1.2…) est fausse : c'est la leçon qui montre quoi faire dans ce cas.
    ...lessonImportSteps({ folder: 'Jazz Hi Seq. Rand.', names: 'seqFolder', mode: 'sequential', preset: false, readKey: 'lqReadText', dialog: 'grouped',
      dialogSteps: [{ selector: '.vrs-batch-modal .vrs-batch-body', titleKey: 'lqGroupsTitle', textKey: 'lqGroupsText' }] }),
    // L'intro de l'exemple dure 2 temps (moins d'une mesure) et son nom ne porte aucun tempo : réglage manuel (BPM = 110, mesures = 1, temps par mesure = 2).
    { selector: '#libraryDetail .row:has([data-field="introBars"])', titleKey: 'lqIntroSetTitle', textKey: 'lqIntroSetText', enter: lessonOpenItem('seqIntro'),
      done: () => { const t = lessonTrack(); return !!t && !!t.intro && Number(t.intro.bars) === 1 && Number(t.intro.beatsPerBar) === 2 && Number(t.intro.bpm) === 110; } },
    { selector: '#libraryDetail [data-role="slotSettings"]', titleKey: 'lqSlotCheckTitle', textKey: 'lqSlotCheckText', enter: lessonOpenItem(0) },
    // Dupliquer une section (22/10) : structure AABA = A, copie de A, B, copie de A (morceau « Jazz Hi Seq. Rand. » de Jules-Antoine). Le bouton
    // « Dupliquer cette section » (ou Alt + glisser, feu vert alt_drag_delete) crée une copie indépendante, juste après l'original.
    { selector: '#libraryDetail [data-action="duplicate-segment-slot"]', titleKey: 'lqDupTitle', textKey: 'lqDupText',
      enter: () => { const t = lessonTrack(); if (t && seqSelectedSlotIndex.get(t.id) !== 0) { seqSelectedSlotIndex.set(t.id, 0); renderLibrary(); } },
      done: () => { const t = lessonTrack(); return !!t && (t.segmentSlots || []).length >= 3; } },
    // La 2e copie de A va APRÈS B : Alt + glisser la section A sous B (ou « Dupliquer » puis glisser la copie par n'importe où sur sa ligne).
    { selector: '#libraryDetail [data-role="segmentSlotsMaster"]', titleKey: 'lqDup2Title', textKey: 'lqDup2Text',
      done: () => { const t = lessonTrack(); const n = t && (t.segmentSlots || []).length; return n >= 4 && lessonSlotFileCount(n - 1) >= 4 && lessonSlotFirstName(n - 1) === lessonSlotFirstName(0) && lessonSlotFirstName(n - 2) !== lessonSlotFirstName(0); } },
    { selector: '#libraryDetail [data-role="segmentSlotsMaster"]', titleKey: 'lqCheckTitle', textKey: 'lqCheckText' },
    { selector: '#libraryDetail .seq-master-item[data-seq-key="trackinfo"]', titleKey: 'lqInfoTitle', textKey: 'lqInfoText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 'trackinfo'; } },
    // Tempo du morceau : réglé par l'import (case « 110 BPM » de la fenêtre de rangement). Vérification ; si la case a été décochée, on tape 110.
    { selector: '#libraryDetail input[data-field="bpm"]', titleKey: 'lqBpmTitle', textKey: 'lqBpmImportText', enter: lessonSelectTrackInfo },
    // Case « ordre aléatoire » : simplement présentée (étape manuelle, rien à cocher) — le morceau garde l'ordre A, A, B, A.
    { selector: '#libraryDetail input[data-field="seqSlotOrder"]', titleKey: 'lqRandomTitle', textKey: 'lqRandomText', enter: lessonSelectTrackInfo },
    { selector: '#libraryDetail select[data-field="maxChainLoops"]', titleKey: 'lqCyclesTitle', textKey: 'lqCyclesText', enter: lessonSelectTrackInfo },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'lqListenTitle', textKey: 'lqListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'lqEndTitle', textKey: 'lqEndText', final: true },
  ] },
  { id: 'branching', theme: 'engine', public: true, titleKey: 'lessonBranchingTitle', descKey: 'lessonBranchingDesc', steps: [
    // Message d'accueil : premier écran de la leçon (étape manuelle, sans zone en surbrillance).
    { titleKey: 'lbWelcomeTitle', textKey: 'lbWelcomeText' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lsLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    // Structure du morceau « Jazz Hi Seq. Branch. » (22/10) : quatre villes, Rock City au centre (emplacement 2) ; elle mène aux trois autres,
    // qui n'ont chacune qu'une sortie, vers Rock City. Emplacements : 0 Jazz City, 1 Rock City, 2 Disco City, 3 Synth City.
    // 12/12 : le dossier ne contient que les villes (numérotées : leur ordre) ; les transitions se déposent ensuite sur chaque sortie.
    ...lessonImportSteps({ folder: 'Jazz Hi villes séquentiel', names: 'cityFolder', mode: 'sequential', preset: true, readKey: 'lbReadText', dialog: 'grouped',
      dialogSteps: [
        { selector: '.vrs-batch-modal .vrs-batch-body', titleKey: 'lbGroupsTitle', textKey: 'lbGroupsText' },
        { selector: () => lessonDialogFileSelect('1 Jazz City.2'), titleKey: 'lbMoveTitle', textKey: 'lbMoveText', required: true,
          done: () => { const a = lessonDialogFileSelect('1 Jazz City.2'), b = lessonDialogFileSelect('1 Jazz City_'); return !!a && !!b && a.value === b.value; } },
      ] }),
    { selector: '#libraryDetail .seq-master-item[data-si="1"]', titleKey: 'lbPickTitle', textKey: 'lbPickText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 1; } },
    { selector: '#libraryDetail input[data-slot-field="hasBranches"]', titleKey: 'lbEnableTitle', textKey: 'lbEnableText',
      done: () => { const sl = lessonSlot(1); return !!sl && (sl.nextOptions || []).length >= 1; } },
    { selector: '#libraryDetail .branch-option-card:nth-child(1) [data-branch-field="targetId"]', titleKey: 'lbTarget1Title', textKey: 'lbTarget1Text' },
    { selector: '#libraryDetail .branch-option-card:nth-child(1) [data-branch-field="hasTransition"]', titleKey: 'lbTransTitle', textKey: 'lbTransText',
      done: () => { const sl = lessonSlot(1); const o = sl && (sl.nextOptions || [])[0]; return !!(o && o.transition); } },
    { useSample: true, selector: '#libraryDetail .branch-option-card:nth-child(1) [data-role="transitionFileCtrl"]', titleKey: 'lbTransFile1Title', textKey: 'lbTransFile1Text', names: 'transDisco',
      done: () => { const sl = lessonSlot(1); const o = sl && (sl.nextOptions || [])[0]; return !!(o && o.transition && lessonHasFile(o.transition)); } },
    { selector: '#libraryDetail [data-action="add-branch-option"]', titleKey: 'lbAddTitle', textKey: 'lbAddText',
      done: () => { const sl = lessonSlot(1); return !!sl && (sl.nextOptions || []).length >= 2; } },
    { selector: '#libraryDetail .branch-option-card:nth-child(2) [data-branch-field="targetId"]', titleKey: 'lbTarget2Title', textKey: 'lbTarget2Text',
      done: () => { const sl = lessonSlot(1); const jazz = lessonSlot(0); return !!(sl && jazz && sl.nextOptions && sl.nextOptions[1] && sl.nextOptions[1].targetId === jazz.id); } },
    { selector: '#libraryDetail .branch-option-card:nth-child(2) [data-branch-field="hasTransition"]', titleKey: 'lbTrans2Title', textKey: 'lbTrans2Text',
      done: () => { const sl = lessonSlot(1); const o = sl && (sl.nextOptions || [])[1]; return !!(o && o.transition); } },
    { useSample: true, selector: '#libraryDetail .branch-option-card:nth-child(2) [data-role="transitionFileCtrl"]', titleKey: 'lbTransFile2Title', textKey: 'lbTransFile2Text', names: 'transJazz',
      done: () => { const sl = lessonSlot(1); const o = sl && (sl.nextOptions || [])[1]; return !!(o && o.transition && lessonHasFile(o.transition)); } },
    { selector: '#libraryDetail [data-action="add-branch-option"]', titleKey: 'lbAdd3Title', textKey: 'lbAdd3Text',
      done: () => { const sl = lessonSlot(1); return !!sl && (sl.nextOptions || []).length >= 3; } },
    { selector: '#libraryDetail .branch-option-card:nth-child(3) [data-branch-field="targetId"]', titleKey: 'lbTarget3Title', textKey: 'lbTarget3Text',
      done: () => { const sl = lessonSlot(1); const synth = lessonSlot(3); return !!(sl && synth && sl.nextOptions && sl.nextOptions[2] && sl.nextOptions[2].targetId === synth.id); } },
    { selector: '#libraryDetail .branch-option-card:nth-child(3) [data-branch-field="hasTransition"]', titleKey: 'lbTrans3Title', textKey: 'lbTrans3Text',
      done: () => { const sl = lessonSlot(1); const o = sl && (sl.nextOptions || [])[2]; return !!(o && o.transition); } },
    { useSample: true, selector: '#libraryDetail .branch-option-card:nth-child(3) [data-role="transitionFileCtrl"]', titleKey: 'lbTransFile3Title', textKey: 'lbTransFile3Text', names: 'transSynth',
      done: () => { const sl = lessonSlot(1); const o = sl && (sl.nextOptions || [])[2]; return !!(o && o.transition && lessonHasFile(o.transition)); } },
    { selector: '#libraryDetail .branch-option-card:nth-child(1) [data-branch-field="label"]', titleKey: 'lbLabelsTitle', textKey: 'lbLabelsText' },
    // Déclenchement et coupure de Rock City : on garde les valeurs par défaut (prochaine mesure, fondu court), simplement présentées.
    { selector: '#libraryDetail select[data-slot-field="quantization"]', titleKey: 'lbTriggerTitle', textKey: 'lbTriggerText' },
    { selector: '#libraryDetail select[data-slot-field="cutStyle"]', titleKey: 'lbCutTitle', textKey: 'lbCutText' },
    { selector: '#libraryDetail [data-role="segmentSlotsMaster"]', titleKey: 'lbOthersTitle', textKey: 'lbOthersText' },
    // Retour de Peter K (06/11) : les trois autres villes tenaient en une seule étape, sans le fichier « Trans Rock City » à glisser.
    // Une ville à la fois : l'ouvrir, activer l'embranchement, viser Rock City avec transition, déposer le fichier, régler déclenchement et coupure.
    ...LESSON_OTHER_CITIES.flatMap(lessonOtherCitySteps),
    { selector: '#libraryDetail .seq-master-item[data-seq-key="trackinfo"]', titleKey: 'lqInfoTitle', textKey: 'lqInfoText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 'trackinfo'; } },
    { selector: '#libraryDetail input[data-field="bpm"]', titleKey: 'lqBpmTitle', textKey: 'lqBpmImportText', enter: lessonSelectTrackInfo },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'lbListenTitle', textKey: 'lbListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'lbEndTitle', textKey: 'lbEndText', final: true },
  ] },
  // Leçon « Les Sfx » (22/10) : reproduit le morceau « Jazz Lo Static +SFX » de Jules-Antoine. Le morceau « Jazz Lo Static » est préchargé dans le compte
  // fictif (api/demo-client.js, leçon `sfx`) ; on crée deux Sfx (glaçons : 3 variations, espace en pas à pas, 6 points ; verre : 2 variations, 5 points, rendu
  // binaural), on les ajoute au morceau et on les déclenche à l'écoute.
  { id: 'sfx', theme: 'engine', public: true, reload: true, titleKey: 'lessonSfxTitle', descKey: 'lessonSfxDesc', steps: [
    { titleKey: 'lxWelcomeTitle', textKey: 'lxWelcomeText' },
    { selector: '.nav-item[data-tab="sfxLibrary"]', titleKey: 'lxNavTitle', textKey: 'lxNavText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="sfxLibrary"]'); return !!(p && p.classList.contains('active')); } },
    { useSample: true, selector: '#sfxLibraryDrop', titleKey: 'lxDrop1Title', textKey: 'lxDrop1Text', names: 'sfxIce',
      enter: (c) => { c.baseLen = sfxLibrary.length; }, done: () => lessonSfxBatchOpen() },
    { selector: '.vrs-batch-modal [data-vbd-group-label]', titleKey: 'lxName1Title', textKey: 'lxName1Text' },
    { selector: '.vrs-batch-modal [data-vbd="confirm"]', titleKey: 'lxConfirmTitle', textKey: 'lxConfirmText',
      done: (c) => sfxLibrary.length > c.baseLen && !document.querySelector('.vrs-batch-modal') },
    { selector: '#sfxLibraryDetail [data-role="sfxVariationsDrop"]', titleKey: 'lxVarTitle', textKey: 'lxVarText' },
    { selector: '#sfxLibraryDetail [data-action="select-sfx-entry"][data-entry="behavior"]', titleKey: 'lxBehTitle', textKey: 'lxBehText',
      done: () => lessonSfxEntryOpen(0, 'behavior') },
    { selector: '#sfxLibraryDetail select[data-sfx-field="rrMode"]', titleKey: 'lxRrTitle', textKey: 'lxRrText' },
    { selector: '#sfxLibraryDetail [data-action="select-sfx-entry"][data-entry="space"]', titleKey: 'lxSpaceTitle', textKey: 'lxSpaceText',
      done: () => lessonSfxEntryOpen(0, 'space') },
    { selector: '#sfxLibraryDetail input[data-sfx-space="enabled"]', titleKey: 'lxEnableTitle', textKey: 'lxEnableText',
      done: () => { const sp = lessonSfxSpace(0); return !!sp && !!sp.enabled; } },
    { selector: '#sfxLibraryDetail select[data-sfx-space="room"]', titleKey: 'lxRoomTitle', textKey: 'lxRoomText' },
    { selector: '#sfxLibraryDetail select[data-sfx-space="pathMode"]', titleKey: 'lxModeTitle', textKey: 'lxModeText',
      done: () => { const sp = lessonSfxSpace(0); return !!sp && !!sp.path && sp.path.mode === 'steps'; } },
    { selector: '#sfxLibraryDetail [data-role="spaceMatrix"]', titleKey: 'lxPointsTitle', textKey: 'lxPointsText',
      done: () => { const sp = lessonSfxSpace(0); return !!sp && !!sp.path && sp.path.mode === 'steps' && (sp.path.points || []).length >= 6; } },
    { selector: '#sfxLibraryDetail [data-role="spaceTest"]', titleKey: 'lxTest1Title', textKey: 'lxTest1Text', listen: true },
    { useSample: true, selector: '#sfxLibraryDrop', titleKey: 'lxDrop2Title', textKey: 'lxDrop2Text', names: 'sfxGlass',
      enter: (c) => { c.baseLen = sfxLibrary.length; }, done: () => lessonSfxBatchOpen() },
    { selector: '.vrs-batch-modal [data-vbd-group-label]', titleKey: 'lxName2Title', textKey: 'lxName2Text' },
    { selector: '.vrs-batch-modal [data-vbd="confirm"]', titleKey: 'lxConfirmTitle', textKey: 'lxConfirmText',
      done: (c) => sfxLibrary.length > c.baseLen && !document.querySelector('.vrs-batch-modal') },
    { selector: '#sfxLibraryDetail [data-action="select-sfx-entry"][data-entry="space"]', titleKey: 'lxSpace2Title', textKey: 'lxSpace2Text',
      done: () => lessonSfxEntryOpen(1, 'space') },
    { selector: '#sfxLibraryDetail input[data-sfx-space="enabled"]', titleKey: 'lxEnableTitle', textKey: 'lxEnableText',
      done: () => { const sp = lessonSfxSpace(1); return !!sp && !!sp.enabled; } },
    { selector: '#sfxLibraryDetail select[data-sfx-space="pathMode"]', titleKey: 'lxMode2Title', textKey: 'lxMode2Text',
      done: () => { const sp = lessonSfxSpace(1); return !!sp && !!sp.path && sp.path.mode === 'steps'; } },
    { selector: '#sfxLibraryDetail [data-role="spaceMatrix"]', titleKey: 'lxPoints2Title', textKey: 'lxPoints2Text',
      done: () => { const sp = lessonSfxSpace(1); return !!sp && !!sp.path && sp.path.mode === 'steps' && (sp.path.points || []).length >= 5; } },
    { selector: '#sfxLibraryDetail input[data-sfx-space="binaural"]', titleKey: 'lxBinauralTitle', textKey: 'lxBinauralText',
      done: () => { const sp = lessonSfxSpace(1); return !!sp && !!sp.binaural; } },
    { selector: '#sfxLibraryDetail [data-role="spaceTest"]', titleKey: 'lxTest2Title', textKey: 'lxTest2Text', listen: true },
    // Troisième Sfx (22/10) : l'ambiance du bar, UN seul fichier (créé aussitôt, sans fenêtre de rangement), en « Glissement » sur 20 s.
    { useSample: true, selector: '#sfxLibraryDrop', titleKey: 'lxDrop3Title', textKey: 'lxDrop3Text', names: 'sfxBar',
      enter: (c) => { c.baseLen = sfxLibrary.length; }, done: (c) => sfxLibrary.length > c.baseLen },
    { selector: '#sfxLibraryDetail [data-sfx-field="title"]', titleKey: 'lxName3Title', textKey: 'lxName3Text' },
    { selector: '#sfxLibraryDetail [data-action="select-sfx-entry"][data-entry="space"]', titleKey: 'lxSpace3Title', textKey: 'lxSpace3Text',
      done: () => lessonSfxEntryOpen(2, 'space') },
    { selector: '#sfxLibraryDetail input[data-sfx-space="enabled"]', titleKey: 'lxEnableTitle', textKey: 'lxEnableText',
      done: () => { const sp = lessonSfxSpace(2); return !!sp && !!sp.enabled; } },
    { selector: '#sfxLibraryDetail select[data-sfx-space="pathMode"]', titleKey: 'lxMode3Title', textKey: 'lxMode3Text',
      done: () => { const sp = lessonSfxSpace(2); return !!sp && !!sp.path && sp.path.mode === 'glide'; } },
    { selector: '#sfxLibraryDetail [data-role="spaceMatrix"]', titleKey: 'lxPoints3Title', textKey: 'lxPoints3Text',
      done: () => { const sp = lessonSfxSpace(2); return !!sp && !!sp.path && sp.path.mode === 'glide' && (sp.path.points || []).length >= 6; } },
    { selector: '#sfxLibraryDetail input[data-sfx-space="pathDuration"]', titleKey: 'lxDurationTitle', textKey: 'lxDurationText',
      done: () => { const sp = lessonSfxSpace(2); return !!sp && !!sp.path && sp.path.durationSec === 20; } },
    { selector: '#sfxLibraryDetail input[data-sfx-space="binaural"]', titleKey: 'lxBinauralTitle', textKey: 'lxBinaural3Text',
      done: () => { const sp = lessonSfxSpace(2); return !!sp && !!sp.binaural; } },
    { selector: '#sfxLibraryDetail [data-role="spaceTest"]', titleKey: 'lxTest3Title', textKey: 'lxTest3Text', listen: true },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lxLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    { selector: '#libraryMaster .seq-master-item', titleKey: 'lxPickTitle', textKey: 'lxPickText',
      done: () => !!lessonTrack() && !!document.querySelector('#libraryDetail .seq-master-item[data-seq-key="sfx"]') },
    { selector: '#libraryDetail .seq-master-item[data-seq-key="sfx"]', titleKey: 'lxExtraTitle', textKey: 'lxExtraText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 'sfx'; } },
    { selector: '#libraryDetail [data-role="trackSfxSelector"] input[data-sel-action="add"]', titleKey: 'lxAdd1Title', textKey: 'lxAdd1Text',
      done: () => { const t = lessonTrack(); const a = lessonSfx(0); return !!t && !!a && (t.sfxIds || []).includes(a.id); } },
    { selector: '#libraryDetail [data-role="trackSfxSelector"] input[data-sel-action="add"]', titleKey: 'lxAdd2Title', textKey: 'lxAdd2Text',
      done: () => { const t = lessonTrack(); const b = lessonSfx(1); return !!t && !!b && (t.sfxIds || []).includes(b.id); } },
    { selector: '#libraryDetail [data-role="trackSfxSelector"] input[data-sel-action="add"]', titleKey: 'lxAdd3Title', textKey: 'lxAdd3Text',
      done: () => { const t = lessonTrack(); const c = lessonSfx(2); return !!t && !!c && (t.sfxIds || []).includes(c.id); } },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'lxListenTitle', textKey: 'lxListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { titleKey: 'lxEndTitle', textKey: 'lxEndText', final: true },
  ] },
  // Leçon « Les événements d'effets » (22/10) : reproduit les deux événements du morceau « Jazz Lo Static +FX » de Jules-Antoine, posés sur « Toutes les voix » :
  // « un groupe qui joue dans un coin » (volume -8 dB, pan 0,6, low cut 80 Hz, high cut 5 000 Hz, reverb 1,3 s / 0,3) et « une radio » (volume -18 dB,
  // low cut 500 Hz, high cut 1 500 Hz). Le morceau « Jazz Lo Static » est préchargé dans le compte fictif (api/demo-client.js, leçon `events`).
  { id: 'events', theme: 'engine', public: true, reload: true, titleKey: 'lessonEventsTitle', descKey: 'lessonEventsDesc', steps: [
    { titleKey: 'lvxWelcomeTitle', textKey: 'lvxWelcomeText' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lxLibTitle', textKey: 'lsLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    { selector: '#libraryMaster .seq-master-item', titleKey: 'lxPickTitle', textKey: 'lxPickText',
      done: () => !!lessonTrack() && !!document.querySelector('#libraryDetail .seq-master-item[data-seq-key="trackinfo"]') },
    { selector: '#libraryDetail .seq-master-item[data-seq-key="trackinfo"]', titleKey: 'lvxInfoTitle', textKey: 'lvxInfoText',
      done: () => { const t = lessonTrack(); return !!t && seqSelectedSlotIndex.get(t.id) === 'trackinfo'; } },
    { selector: () => lessonEventsSection(), titleKey: 'lvxSectionTitle', textKey: 'lvxSectionText', enter: lessonSelectTrackInfo,
      done: () => { const t = lessonTrack(); return !!t && fxTriggersSectionOpen.has(String(t.id)); } },
    { selector: '#libraryDetail [data-action="add-fx-trigger"]', titleKey: 'lvxAddTitle', textKey: 'lvxAddText',
      done: () => { const t = lessonTrack(); return !!t && (t.fxTriggers || []).length >= 1; } },
    { selector: '#libraryDetail [data-fxt-prop="label"][data-tri="0"]', titleKey: 'lvxName1Title', textKey: 'lvxName1Text' },
    { selector: '#libraryDetail [data-tri="0"][data-fxtg-owner="trigger"]', titleKey: 'lvxTargetTitle', textKey: 'lvxTargetText' },
    { selector: () => lessonFxBox(0, 'volume'), titleKey: 'lvxVolTitle', textKey: 'lvxVolText',
      done: () => lessonFxValue(0, 'volume', 'db') === -8 },
    { selector: () => lessonFxBox(0, 'pan'), titleKey: 'lvxPanTitle', textKey: 'lvxPanText',
      done: () => { const v = lessonFxValue(0, 'pan', 'value'); return Number.isFinite(v) && v >= 0.4 && v <= 0.9; } },
    { selector: () => lessonFxBox(0, 'lowcut'), titleKey: 'lvxLowTitle', textKey: 'lvxLowText',
      done: () => lessonFxValue(0, 'lowcut', 'frequency') === 80 },
    { selector: () => lessonFxBox(0, 'highcut'), titleKey: 'lvxHighTitle', textKey: 'lvxHighText',
      done: () => lessonFxValue(0, 'highcut', 'frequency') === 5000 },
    { selector: () => lessonFxBox(0, 'reverb'), titleKey: 'lvxReverbTitle', textKey: 'lvxReverbText',
      done: () => lessonFxValue(0, 'reverb', 'decay') === 1.3 && lessonFxValue(0, 'reverb', 'wet') === 0.3 },
    { selector: '#libraryDetail [data-fxt-prop="visible"][data-tri="0"]', titleKey: 'lvxVisibleTitle', textKey: 'lvxVisibleText' },
    { selector: '#libraryDetail [data-action="add-fx-trigger"]', titleKey: 'lvxAdd2Title', textKey: 'lvxAdd2Text',
      done: () => { const t = lessonTrack(); return !!t && (t.fxTriggers || []).length >= 2; } },
    { selector: '#libraryDetail [data-fxt-prop="label"][data-tri="1"]', titleKey: 'lvxName2Title', textKey: 'lvxName2Text' },
    { selector: () => lessonFxBox(1, 'volume'), titleKey: 'lvxVol2Title', textKey: 'lvxVol2Text',
      done: () => lessonFxValue(1, 'volume', 'db') === -18 },
    { selector: () => lessonFxBox(1, 'lowcut'), titleKey: 'lvxLow2Title', textKey: 'lvxLow2Text',
      done: () => lessonFxValue(1, 'lowcut', 'frequency') === 500 },
    { selector: () => lessonFxBox(1, 'highcut'), titleKey: 'lvxHigh2Title', textKey: 'lvxHigh2Text',
      done: () => lessonFxValue(1, 'highcut', 'frequency') === 1500 },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'lvxListenTitle', textKey: 'lvxListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { titleKey: 'lvxEndTitle', textKey: 'lvxEndText', final: true },
  ] },
  // Leçon « 9 · Mode hybride à sections » (02/11 soir, ?tuto&lesson=hybrid-seq) : des sections bout à bout, SANS embranchement (celles-ci viennent à la
  // leçon 10). Refait « Music City_Hyb. Seq. » de Jules-Antoine avec les morceaux Jazz du faux serveur (mêmes que la leçon 10) ; les réglages qu'il a laissés
  // par défaut sont présentés sans être changés.
  { id: 'hybrid-seq', theme: 'engine', public: true, reload: true, titleKey: 'lessonHybridSeqTitle', descKey: 'lessonHybridSeqDesc', steps: [
    { titleKey: 'lhsWelcomeTitle', textKey: 'lhsWelcomeText' },
    { titleKey: 'lhsMapTitle', textKey: 'lhsMapText', preview: 'hybridSeqMap' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lhLibTitle', textKey: 'lhLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    { selector: '#btnAddLibraryTrack', titleKey: 'lsAddTitle', textKey: 'lsAddText',
      enter: (c) => { c.baseLen = library.length; }, done: (c) => library.length > c.baseLen },
    { selector: '#libraryDetail select[data-field="mode"]', titleKey: 'lhModeTitle', textKey: 'lhModeText',
      done: () => { const t = lessonTrack(); return !!t && t.mode === 'hybrid-sequential'; } },
    { selector: '#libraryDetail [data-role="hybridAdd"]', titleKey: 'lhsAddTitle', textKey: 'lhsAddText', done: () => !!lhSec(0) },
    { selector: () => lhField(0, 'track'), titleKey: 'lhsTrack1Title', textKey: 'lhsTrack1Text', done: () => lhsOrderOk(1) },
    { selector: () => lhField(0, 'label'), titleKey: 'lhsNameTitle', textKey: 'lhsNameText',
      done: () => { const s = lhSec(0); return !!s && (s.label || '').trim().toLowerCase() === LHS_NAME.toLowerCase(); }, drops: [{ kind: 'text', label: LHS_NAME, value: LHS_NAME }] },
    { selector: () => lhField(0, 'loops'), titleKey: 'lhsLoopsTitle', textKey: 'lhsLoopsText', done: () => { const s = lhSec(0); return !!s && s.maxLoops === 2; } },
    { selector: '#libraryDetail [data-role="hybridAdd"]', titleKey: 'lhsAdd2Title', textKey: 'lhsAdd2Text', done: () => !!lhSec(1) },
    { selector: () => lhField(1, 'track'), titleKey: 'lhsTrack2Title', textKey: 'lhsTrack2Text', done: () => lhsOrderOk(2) },
    { selector: () => lhRow(0) && lhRow(0).querySelector('[data-role="hybridTransFile"]'), titleKey: 'lhsTransTitle', textKey: 'lhsTransText' },
    { selector: '#libraryDetail [data-role="hybridAdd"]', titleKey: 'lhsAdd3Title', textKey: 'lhsAdd3Text', done: () => !!lhSec(2) },
    { selector: () => lhField(2, 'track'), titleKey: 'lhsTrack3Title', textKey: 'lhsTrack3Text', done: () => lhsOrderOk(3) },
    { selector: () => lhField(1, 'up'), titleKey: 'lhsOrderTitle', textKey: 'lhsOrderText', done: () => lhsOrderIs(LHS_FINAL, 3) },
    { selector: () => lhField(1, 'switch'), titleKey: 'lhsSwitchTitle', textKey: 'lhsSwitchText',
      done: () => { const s = lhsAddSec(); return !!s && s.switchMode === 'point'; } },
    { selector: () => lhPoints(1), titleKey: 'lhsPointsTitle', textKey: 'lhsPointsText', arrow: lhPointArrows(1, LHS_POINTS), done: () => lhPointsAre(1, LHS_POINTS) },
    // Case « sauter l'intro » (cochée par défaut hors 1re section, réglage du lecteur fait dans une autre session) : présentée, pas imposée.
    { selector: () => { const r = lhRow(1); return (r && r.querySelector('.hybrid-skip-intro')) || lhField(1, 'track'); }, titleKey: 'lhsSkipTitle', textKey: 'lhsSkipText' },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'lhsListenTitle', textKey: 'lhsListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'lhsEndTitle', textKey: 'lhsEndText', final: true },
  ] },
  // Leçon « 10 · Mode hybride à embranchement » (02/11, d'abord « Hybride à sections », ?tuto&lesson=hybrid, rechargement obligatoire d'où `reload`) : on refait « A little walk in Music City » de Jules-Antoine,
  // un arbre de 7 sections qui puisent dans les 6 morceaux Jazz déjà présents dans la bibliothèque du faux serveur (api/demo-client.js). L'apprenant pose à la main
  // le tronc (1 → 2 | 3, puis 2 → 4 → fin) avec les moments de passage et les points de transition ; la leçon complète ensuite les branches restantes, identiques (voir lhCompleteMap). Ouverte à tous le 02/11
  // (le faux serveur ouvre `hybrid_sequential` pour la leçon, même si le feu vert reste fermé dans les vrais comptes).
  { id: 'hybrid', theme: 'engine', public: true, reload: true, titleKey: 'lessonHybridTitle', descKey: 'lessonHybridDesc', steps: [
    { titleKey: 'lhWelcomeTitle', textKey: 'lhWelcomeText' },
    { titleKey: 'lhMapTitle', textKey: 'lhMapText', preview: 'hybridMap' },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lhLibTitle', textKey: 'lhLibText',
      done: () => { const p = document.querySelector('.backstage-panel[data-panel="library"]'); return !!(p && p.classList.contains('active')); } },
    { selector: '#btnAddLibraryTrack', titleKey: 'lsAddTitle', textKey: 'lsAddText',
      enter: (c) => { c.baseLen = library.length; }, done: (c) => library.length > c.baseLen },
    { selector: '#libraryDetail select[data-field="mode"]', titleKey: 'lhModeTitle', textKey: 'lhModeText',
      done: () => { const t = lessonTrack(); return !!t && t.mode === 'hybrid-sequential'; } },
    { selector: '#libraryDetail [data-role="hybridAdd"]', titleKey: 'lhAddTitle', textKey: 'lhAddText',
      done: () => !!lhSec(0) },
    { selector: () => lhField(0, 'track'), titleKey: 'lhTrack1Title', textKey: 'lhTrack1Text', done: () => lhSecIs(0, 'lo') },
    { selector: () => lhField(0, 'label'), titleKey: 'lhName1Title', textKey: 'lhName1Text', done: () => lhSecNamed(0),
      drops: [{ kind: 'text', label: LH_NAMES[0], value: LH_NAMES[0] }] },
    { selector: () => lhField(0, 'loops'), titleKey: 'lhLoopsTitle', textKey: 'lhLoopsText' },
    // Réglages de « A little walk in Music City » (02/11) : section 1 au prochain point (mesures 2, 4 et 6), ses deux chemins aussi ;
    // section 2 à la prochaine mesure ; section 3 au prochain point (mesures 2 et 6), ses chemins en fin de section.
    { selector: () => lhField(0, 'switch'), titleKey: 'lhSwitchTitle', textKey: 'lhSwitchText', done: () => { const s = lhSec(0); return !!s && s.switchMode === 'point'; } },
    { selector: () => lhPoints(0), titleKey: 'lhPointsTitle', textKey: 'lhPointsText', arrow: lhPointArrows(0), done: () => lhPointsAre(0, LH_POINTS[0]) },
    { selector: () => lhField(0, 'fade'), titleKey: 'lhFadeTitle', textKey: 'lhFadeText' },
    // Seule section du morceau : le premier embranchement crée tout seul la section où il mène (18i-sequentiel-hybride.js).
    { selector: () => lhField(0, 'addBranch'), titleKey: 'lhBranch1Title', textKey: 'lhBranch1Text',
      done: () => { const b = lhBranch(0, 0); return !!b && !!lhSec(1) && b.targetId === lhSec(1).id; } },
    { selector: () => lhField(0, 'addBranch'), titleKey: 'lhBranch2Title', textKey: 'lhBranch2Text',
      done: () => !!lhBranch(0, 1) },
    { selector: () => lhBranchField(0, 1, 'target'), titleKey: 'lhNewTitle', textKey: 'lhNewText',
      done: () => { const b = lhBranch(0, 1); return !!b && !!lhSec(2) && b.targetId === lhSec(2).id; } },
    { selector: () => lhBranchField(0, 0, 'switch'), titleKey: 'lhBranchSw1Title', textKey: 'lhBranchSw1Text', done: () => lhBranchSwitch(0, 0, 'point') },
    { selector: () => lhBranchField(0, 1, 'switch'), titleKey: 'lhBranchSw2Title', textKey: 'lhBranchSw2Text', done: () => lhBranchSwitch(0, 1, 'point') },
    { selector: () => lhBranchField(0, 0, 'label'), titleKey: 'lhLabelTitle', textKey: 'lhLabelText' },
    { selector: () => lhField(0, 'defaultNext'), titleKey: 'lhDefaultTitle', textKey: 'lhDefaultText' },
    { selector: () => lhField(1, 'track'), titleKey: 'lhTrack2Title', textKey: 'lhTrack2Text', done: () => lhSecIs(1, 'seq') },
    { selector: () => lhField(1, 'label'), titleKey: 'lhName2Title', textKey: 'lhName2Text', done: () => lhSecNamed(1),
      drops: [{ kind: 'text', label: LH_NAMES[1], value: LH_NAMES[1] }] },
    { selector: () => lhField(1, 'switch'), titleKey: 'lhSwitch2Title', textKey: 'lhSwitch2Text', done: () => { const s = lhSec(1); return !!s && s.switchMode === 'bar'; } },
    { selector: () => lhField(2, 'track'), titleKey: 'lhTrack3Title', textKey: 'lhTrack3Text', done: () => lhSecIs(2, 'add') },
    { selector: () => lhField(2, 'label'), titleKey: 'lhName3Title', textKey: 'lhName3Text', done: () => lhSecNamed(2),
      drops: [{ kind: 'text', label: LH_NAMES[2], value: LH_NAMES[2] }] },
    { selector: () => lhField(2, 'switch'), titleKey: 'lhSwitch3Title', textKey: 'lhSwitch3Text', done: () => { const s = lhSec(2); return !!s && s.switchMode === 'point'; } },
    { selector: () => lhPoints(2), titleKey: 'lhPoints3Title', textKey: 'lhPoints3Text', arrow: lhPointArrows(2), done: () => lhPointsAre(2, LH_POINTS[2]) },
    // 2e étage : la section 2 mène à une nouvelle section (la 4e), qui mène à la fin du morceau.
    { selector: () => lhField(1, 'addBranch'), titleKey: 'lhBranch3Title', textKey: 'lhBranch3Text',
      done: () => !!lhBranch(1, 0) },
    { selector: () => lhBranchField(1, 0, 'target'), titleKey: 'lhNew2Title', textKey: 'lhNew2Text',
      done: () => { const b = lhBranch(1, 0); return !!b && !!lhSec(3) && b.targetId === lhSec(3).id; } },
    { selector: () => lhField(3, 'track'), titleKey: 'lhTrack4Title', textKey: 'lhTrack4Text', done: () => lhSecIs(3, 'embr') },
    { selector: () => lhField(3, 'label'), titleKey: 'lhName4Title', textKey: 'lhName4Text', done: () => lhSecNamed(3),
      drops: [{ kind: 'text', label: LH_NAMES[3], value: LH_NAMES[3] }] },
    { selector: () => lhField(3, 'addBranch'), titleKey: 'lhEnd1Title', textKey: 'lhEnd1Text',
      done: () => !!lhBranch(3, 0) },
    { selector: () => lhBranchField(3, 0, 'target'), titleKey: 'lhEnd2Title', textKey: 'lhEnd2Text',
      done: () => { const b = lhBranch(3, 0); return !!b && b.targetId === 'end'; } },
    { selector: '#libraryDetail [data-role="hybridSections"]', titleKey: 'lhRestTitle', textKey: 'lhRestText', enter: lhCompleteMap },
    // Retour libre (02/11) : sans cette case, une fois un embranchement passé, on ne peut plus revenir en arrière (aucun chemin n'y ramène).
    { selector: '#libraryDetail [data-hybrid="freeReturn"]', titleKey: 'lhFreeTitle', textKey: 'lhFreeText',
      done: () => { const t = lessonTrack(); return !!t && (t.sections || []).length > 0 && t.sections.every(s => s.freeReturn); } },
    { selector: '#libraryDetail [data-action="preview-track"]', titleKey: 'lhListenTitle', textKey: 'lhListenText', listen: true, listenTarget: '#libraryDetail [data-role="previewHost"]' },
    { selector: '#btnPublish', titleKey: 'lsSaveTitle', textKey: 'lsSaveText', clickDone: true },
    { titleKey: 'lhEndTitle', textKey: 'lhEndText', final: true },
  ] },
  // Leçon « C'est quoi un AdReel ? » (23/10) : visite d'un Main AdReel DÉJÀ REMPLI (api/demo-client.js, ?tuto&lesson=adreel-intro). Aucun geste d'écriture : on lit, on déplie, on prévisualise.
  // L'annuaire des compositeurs n'existe PAS encore : le texte final le présente comme « à venir ».
  { id: 'adreel-intro', theme: 'pitch', public: true, reload: true, titleKey: 'liTitle', descKey: 'liDesc', steps: [
    { titleKey: 'liWelcomeTitle', textKey: 'liWelcomeText' },
    { selector: '#adReelSelectButton, #adReelSelect', titleKey: 'liMainTitle', textKey: 'liMainText' },
    { selector: '#btnAddAdReel', titleKey: 'liNewTitle', textKey: 'liNewText' },
    { selector: '#btnToggleCollapseAllBlocks', titleKey: 'liOpenTitle', textKey: 'liOpenText', done: () => !!document.querySelector('.block-editor-body:not(.collapsed)') },
    { selector: '.block-editor-card[data-type="header"]', titleKey: 'liHeaderTitle', textKey: 'liHeaderText' },
    { selector: '.block-editor-card[data-type="bio"]', titleKey: 'liBioTitle', textKey: 'liBioText' },
    { selector: '.block-editor-card[data-type="tracks"]', titleKey: 'liTracksTitle', textKey: 'liTracksText' },
    { selector: '.block-editor-card[data-type="video"]', titleKey: 'liVideoTitle', textKey: 'liVideoText' },
    { selector: '.block-editor-card[data-type="text"]', titleKey: 'liTextTitle', textKey: 'liTextText' },
    { selector: '.block-editor-card[data-type="testimonials"]', titleKey: 'liTestiTitle', textKey: 'liTestiText' },
    { selector: '.block-editor-card[data-type="contact"]', titleKey: 'liContactTitle', textKey: 'liContactText' },
    { selector: '#btnAddPhoto', titleKey: 'liMoreTitle', textKey: 'liMoreText' },
    { selector: '#btnAddMapBlock', titleKey: 'liMapTitle', textKey: 'liMapText', skip: () => !flagOpen('adreel_map') },
    // Réordonner est plus simple blocs repliés ; l'étape attend que l'ordre ait vraiment changé avant d'afficher « Suivant ».
    { selector: '#btnToggleCollapseAllBlocks', titleKey: 'liCollapseTitle', textKey: 'liCollapseText', done: () => allBlocksCollapsed() },
    { selector: '.block-editor-card[data-type="tracks"] .block-drag-handle', titleKey: 'liOrderTitle', textKey: 'liOrderText',
      enter: ctx => { ctx.blocksOrder0 = blocks.map(b => b.id).join(); }, done: ctx => !!ctx.blocksOrder0 && blocks.map(b => b.id).join() !== ctx.blocksOrder0 },
    { selector: '.nav-item[data-tab="appearance"]', titleKey: 'liAppearanceTitle', textKey: 'liAppearanceText', done: () => !!document.querySelector('.nav-item[data-tab="appearance"].active') },
    { selector: () => document.getElementById('themeProQuickStartGallery') || document.getElementById('appThemeFreeGallery'), titleKey: 'liThemeTitle', textKey: 'liThemeText' },
    { selector: '.nav-item[data-tab="content"]', titleKey: 'liBackTitle', textKey: 'liBackText', done: () => !!document.querySelector('.nav-item[data-tab="content"].active') },
    { selector: '#btnPublish', titleKey: 'liLinkTitle', textKey: 'liLinkText' },
    { selector: '#btnPreview', titleKey: 'liPreviewTitle', textKey: 'liPreviewText', clickDone: true },
    { selector: '.nav-item[data-tab="manageAdreels"]', titleKey: 'liManageTabTitle', textKey: 'liManageTabText', done: () => !!document.querySelector('.backstage-panel[data-panel="manageAdreels"].active') },
    { selector: '#manageAdreelsMaster', titleKey: 'liManageListTitle', textKey: 'liManageListText' },
    { selector: '#manageAdreelsDetail', titleKey: 'liManageActionsTitle', textKey: 'liManageActionsText' },
    // Le fond de la bulle est l'annuaire public (iframe) ; la dernière étape, « Mon compte », ouvre le compte fictif de Daniel (même onglet) où une courte bulle montre la case à cocher puis renvoie vers la leçon suivante.
    { titleKey: 'liDirectoryTitle', textKey: 'liDirectoryText', enter: () => showDirectoryBackdrop(), onBack: () => hideDirectoryBackdrop() },
    { selector: '#navLinkAccount', titleKey: 'liAccountTitle', textKey: 'liAccountText', final: true, enter: () => hideDirectoryBackdrop() },
  ] },
  // Leçon « Créer un AdReel » (20/10) : se joue dans le Backstage du mode tutoriel, bibliothèque d'exemple préchargée (api/demo-client.js,
  // ?tuto&lesson=adreel : rechargement obligatoire d'où `reload`). Fil rouge (22/10) : au retour de la WorldGameCon, le compositeur envoie à Joshua, créateur du jeu « Music City », un AdReel custom (quatre villes, un fil rouge musical).
  // L'aperçu de fin ouvre l'AdReel REMPLI (bouton Prévisualiser : aperçu local, sans serveur).
  { id: 'adreel', theme: 'pitch', public: true, reload: true, titleKey: 'laTitle', descKey: 'laDesc', steps: [
    { titleKey: 'adWelcomeTitle', textKey: 'adWelcomeText' },
    { selector: '#btnAddAdReel', titleKey: 'laNewTitle', textKey: 'laNewText', clickDone: true },
    { selector: '#newAdReelLabel', titleKey: 'laNameTitle', textKey: 'laNameText', done: () => { const i = document.getElementById('newAdReelLabel'); return !!i && i.value.trim().length > 2; },
      drops: [{ kind: 'text', label: 'Music City : pitch musical', value: 'Music City : pitch musical' }] },
    // 23/10 : le nouvel AdReel REPREND l'en-tête et la bio du Main AdReel (modale de création, source + cases à cocher), puis on y écrit un texte et on y met de la musique.
    { selector: '#newAdReelSource', titleKey: 'laSourceTitle', textKey: 'laSourceText', done: () => { const e = document.getElementById('newAdReelSource'); return !!e && e.value === 'main'; } },
    { selector: () => document.getElementById('importHeader'), titleKey: 'laImportHeaderTitle', textKey: 'laImportHeaderText', done: () => { const e = document.getElementById('importHeader'); return !!e && e.checked; } },
    { selector: () => document.getElementById('importBio'), titleKey: 'laImportBioTitle', textKey: 'laImportBioText', done: () => { const e = document.getElementById('importBio'); return !!e && e.checked; } },
    { selector: '#newAdReelOk', titleKey: 'laCreateTitle', textKey: 'laCreateText', done: () => currentAdReelId !== 'main' && adReels.length >= 2 },
    { selector: '#btnToggleCollapseAllBlocks', titleKey: 'laOpenTitle', textKey: 'laOpenText', done: () => !!document.querySelector('.block-editor-body:not(.collapsed)') },
    { selector: '.block-editor-card[data-type="header"]', titleKey: 'laReusedTitle', textKey: 'laReusedText' },
    { selector: '#btnAddText', titleKey: 'laAddTextTitle', textKey: 'laAddTextText', clickDone: true, done: () => blocks.some(b => b.type === 'text') },
    { selector: '.block-editor-card[data-type="text"] [data-role="title"]', titleKey: 'laTextTitleTitle', textKey: 'laTextTitleText', done: () => blocks.some(b => b.type === 'text' && (b.title || '').trim().length > 2),
      drops: [{ kind: 'text', label: 'Direction sonore', value: 'Direction sonore' }] },
    { selector: '.block-editor-card[data-type="text"] [data-role="content"]', titleKey: 'laTextBodyTitle', textKey: 'laTextBodyText', done: () => blocks.some(b => b.type === 'text' && (b.content || '').trim().length > 5),
      drops: [{ kind: 'text', label: 'Un fil rouge entre toutes les villes : le même tempo (110 BPM), et une ambiance différente à chaque ville.', value: 'Un fil rouge entre toutes les villes : le même tempo (110 BPM), et une ambiance différente à chaque ville.' }] },
    { selector: '.block-editor-card[data-type="tracks"] input[data-sel-action="add"]', titleKey: 'laTrack1Title', textKey: 'laTrack1Text', done: () => trackIds.length >= 1 },
    { selector: '.block-editor-card[data-type="tracks"] input[data-sel-action="add"]', titleKey: 'laTrack2Title', textKey: 'laTrack2Text', done: () => trackIds.length >= 2 },
    // Mise en page : explication, sans geste obligatoire (le glisser-déposer des blocs marche à la souris, pas toujours au doigt).
    // Réordonner est plus simple blocs repliés ; l'étape attend que l'ordre ait vraiment changé avant d'afficher « Suivant ».
    { selector: '#btnToggleCollapseAllBlocks', titleKey: 'liCollapseTitle', textKey: 'liCollapseText', done: () => allBlocksCollapsed() },
    { selector: '.block-editor-card[data-type="tracks"] .block-drag-handle', titleKey: 'laReorderTitle', textKey: 'laReorderText',
      enter: ctx => { ctx.blocksOrder0 = blocks.map(b => b.id).join(); }, done: ctx => !!ctx.blocksOrder0 && blocks.map(b => b.id).join() !== ctx.blocksOrder0 },
    // Bloc vidéo : la vidéo de gameplay de la leçon « Versioning » (lien à fournir : LESSON_ADREEL_VIDEO ; l'étape du lien est sautée tant qu'il manque).
    // Aperçu de l'AdReel rempli : nouvelle fenêtre, aperçu local (rien n'est publié).
    { selector: '#btnPublish', titleKey: 'laSendTitle', textKey: 'laSendText', clickDone: true },
    { selector: '#btnPreview', titleKey: 'laPreviewTitle', textKey: 'laPreviewText', clickDone: true },
    { titleKey: 'adEndTitle', textKey: 'adEndText', final: true },
  ] },
  // Leçon « Apparence » (26/10, ?tuto&lesson=appearance) : on part de l'AdReel de Joshua tel que la mise en situation le laisse (apparence neutre) et on le rend beau étape par étape :
  // thème, couleurs, police, image de fond, séparateurs, polices perso (expliquées), réglage d'un bloc, forme d'onde et carte des chemins ; l'aperçu de la page publique est le dernier geste.
  // Le partage et l'accès (indexation, adresse, mot de passe) feront une leçon « Diffuser son AdReel » à part.
  { id: 'appearance', theme: 'pitch', public: true, reload: true, startAdReel: 'music-city', titleKey: 'aprTitle', descKey: 'aprDesc', steps: [
    { titleKey: 'aprWelcomeTitle', textKey: 'aprWelcomeText' },
    { selector: '.nav-item[data-tab="appearance"]', titleKey: 'aprTabTitle', textKey: 'aprTabText', done: () => !!document.querySelector('.nav-item[data-tab="appearance"].active') },
    { selector: '#themeProQuickStartGallery', titleKey: 'aprThemeTitle', textKey: 'aprThemeText', done: () => (profile.theme && (profile.theme.bgColor || '').toLowerCase() === '#1b1035') },
    { selector: '#appThemeTitleColor', titleKey: 'aprTitleColorTitle', textKey: 'aprTitleColorText', done: () => (profile.theme && (profile.theme.titleColor || '').toLowerCase() === '#00ccff'),
      drops: [{ kind: 'text', label: 'Cyan (#00CCFF)', value: '#00ccff' }] },
    { selector: '#appThemePlayButtonColor', titleKey: 'aprColorsTitle', textKey: 'aprColorsText', done: () => !!profile.theme && (profile.theme.playButtonColor || '').toLowerCase() === '#ffd400',
      drops: [{ kind: 'text', label: 'Jaune (#FFD400)', value: '#ffd400' }] },
    { selector: '#appThemeFont', titleKey: 'aprFontTitle', textKey: 'aprFontText', done: () => !!profile.theme && profile.theme.font === 'google:Playfair Display' },
    { selector: '#btnAddCustomFont', titleKey: 'aprCustomFontTitle', textKey: 'aprCustomFontText' },
    { selector: '#appThemeBgImageCtrl .file-ctrl', titleKey: 'aprBgImageTitle', textKey: 'aprBgImageText', done: () => !!themeBgImagePendingFile,
      drops: [{ kind: 'file', label: ALBUM_COVER.name, url: ALBUM_COVER.url, name: ALBUM_COVER.name }] },
    { selector: '#appThemeBgImageOpacity', titleKey: 'aprOpacityTitle', textKey: 'aprOpacityText', done: () => !!profile.theme && Number(profile.theme.bgImageOpacity) >= 0.4 && Number(profile.theme.bgImageOpacity) <= 0.6 },
    { selector: '#appSeparatorThickness', titleKey: 'aprSepTitle', textKey: 'aprSepText', enter: ctx => { ctx.sepThickness0 = Number(document.getElementById('appSeparatorThickness').value); },
      done: ctx => ctx.sepThickness0 != null && Number(document.getElementById('appSeparatorThickness').value) !== ctx.sepThickness0,
      drops: [{ kind: 'text', label: '3', value: '3' }] },
    { selector: '#waveformStylePicker', titleKey: 'aprWaveTitle', textKey: 'aprWaveText', clickDone: true },
    { selector: '#seqMapThemeSelect', titleKey: 'aprMapTitle', textKey: 'aprMapText', enter: ctx => { ctx.mapTheme0 = document.getElementById('seqMapThemeSelect').value; }, done: ctx => ctx.mapTheme0 != null && document.getElementById('seqMapThemeSelect').value !== ctx.mapTheme0 },
    // Premier aperçu : avec l'image de fond, les textes se lisent mal -> on revient les mettre en blanc, puis on revisualise.
    { selector: '#btnPreview', titleKey: 'aprPreviewTitle', textKey: 'aprPreviewText', clickDone: true },
    { titleKey: 'aprReviewTitle', textKey: 'aprReviewText' },
    { selector: '#appThemeContentColor', titleKey: 'aprWhiteTitle', textKey: 'aprWhiteText', done: () => !!profile.theme && (profile.theme.contentColor || '').toLowerCase() === '#ffffff',
      drops: [{ kind: 'text', label: 'Blanc (#FFFFFF)', value: '#ffffff' }] },
    { selector: '#appThemeSectionLabelColor', titleKey: 'aprLabelsTitle', textKey: 'aprLabelsText', done: () => !!profile.theme && (profile.theme.sectionLabelColor || '').toLowerCase() === '#ffffff',
      drops: [{ kind: 'text', label: 'Blanc (#FFFFFF)', value: '#ffffff' }] },
    { selector: '.nav-item[data-tab="content"]', titleKey: 'aprBackTitle', textKey: 'aprBackText', done: () => !!document.querySelector('.nav-item[data-tab="content"].active') },
    { selector: '.block-editor-card[data-type="text"] .block-editor-head [data-action="toggle-collapse"]', titleKey: 'aprBlockOpenTitle', textKey: 'aprBlockOpenText',
      done: () => !!document.querySelector('.block-editor-card[data-type="text"] .block-editor-body:not(.collapsed)') },
    { selector: '.block-editor-card[data-type="text"] [data-role="appearanceToggleHead"]', titleKey: 'aprBlockTitle', textKey: 'aprBlockText', clickDone: true },
    { selector: '.block-editor-card[data-type="text"] [data-role="elAppearanceToggleHead"]', titleKey: 'aprElementTitle', textKey: 'aprElementText', clickDone: true,
      skip: () => !document.querySelector('.block-editor-card[data-type="text"] [data-role="elAppearanceToggleHead"]') },
    { selector: '#btnPreview', titleKey: 'aprPreview2Title', textKey: 'aprPreview2Text', clickDone: true },
    { titleKey: 'aprEndTitle', textKey: 'aprEndText', final: true },
  ] },
  // Leçon « Diffuser son AdReel » (26/10, ?tuto&lesson=share) : langue de la page, indexation par Google, adresse personnalisée, accès privé (mot de passe). Elle suit « Apparence » et reprend l'AdReel de Joshua :
  // on l'envoie à une seule personne, donc on le rend privé. Rien n'est enregistré (les réglages d'adresse et d'accès sont immédiats dans un vrai compte, ici on ne clique pas sur « Enregistrer »).
  { id: 'share', theme: 'pitch', public: true, reload: true, startAdReel: 'music-city', titleKey: 'shrTitle', descKey: 'shrDesc', steps: [
    { titleKey: 'shrWelcomeTitle', textKey: 'shrWelcomeText' },
    { selector: '.nav-item[data-tab="appearance"]', titleKey: 'shrTabTitle', textKey: 'shrTabText', done: () => !!document.querySelector('.nav-item[data-tab="appearance"].active') },
    { selector: '#appLang', titleKey: 'shrLangTitle', textKey: 'shrLangText' },
    { selector: '#appAllowIndexing', titleKey: 'shrIndexTitle', textKey: 'shrIndexText', done: () => !document.getElementById('appAllowIndexing').checked },
    { selector: '#appSlug', titleKey: 'shrSlugTitle', textKey: 'shrSlugText', done: () => (document.getElementById('appSlug').value || '').trim().length > 2,
      drops: [{ kind: 'text', label: 'music-city-joshua', value: 'music-city-joshua' }] },
    { selector: '#appAccessMode', titleKey: 'shrAccessTitle', textKey: 'shrAccessText', done: () => document.getElementById('appAccessMode').value === 'password' },
    { selector: '#appAccessPassword', titleKey: 'shrPasswordTitle', textKey: 'shrPasswordText', done: () => (document.getElementById('appAccessPassword').value || '').trim().length >= 4,
      drops: [{ kind: 'text', label: 'musiccity2026', value: 'musiccity2026' }] },
    { selector: '#btnSaveAccessPassword', titleKey: 'shrSaveTitle', textKey: 'shrSaveText', clickDone: true },
    { selector: '#adReelLinkButtons', titleKey: 'shrLinkTitle', textKey: 'shrLinkText', skip: () => { const e = document.getElementById('adReelLinkButtons'); return !e || e.hidden; } },
    // 08/12 : ce que montre le lien quand on le colle (bloc invisible), puis le lien propre à un destinataire.
    { selector: '.nav-item[data-tab="content"]', titleKey: 'shrBackTitle', textKey: 'shrBackText', done: () => !!document.querySelector('.nav-item[data-tab="content"].active') },
    { selector: '#btnAddLinkPreviewBlock', titleKey: 'shrCardAddTitle', textKey: 'shrCardAddText', clickDone: true, done: () => blocks.some(b => b.type === 'linkpreview'), skip: () => !flagOpen('adreel_link_preview_block') },
    { selector: '.block-editor-card[data-type="linkpreview"] .block-editor-head [data-action="toggle-collapse"]', titleKey: 'shrCardOpenTitle', textKey: 'shrCardOpenText',
      done: () => !!document.querySelector('.block-editor-card[data-type="linkpreview"] .block-editor-body:not(.collapsed)'),
      skip: () => !flagOpen('adreel_link_preview_block') || !!document.querySelector('.block-editor-card[data-type="linkpreview"] .block-editor-body:not(.collapsed)') },
    { selector: '.block-editor-card[data-type="linkpreview"] [data-role="lpTitle"]', titleKey: 'shrCardTitleTitle', textKey: 'shrCardTitleText',
      done: () => blocks.some(b => b.type === 'linkpreview' && (b.title || '').trim().length > 2), skip: () => !flagOpen('adreel_link_preview_block'),
      drops: [{ kind: 'text', label: 'Music City : la musique pensée pour Joshua', value: 'Music City : la musique pensée pour Joshua' }] },
    { selector: '.block-editor-card[data-type="linkpreview"] [data-role="lpMock"]', titleKey: 'shrCardLookTitle', textKey: 'shrCardLookText', skip: () => !flagOpen('adreel_link_preview_block') },
    { selector: '#btnSendAdReel', titleKey: 'shrSendTitle', textKey: 'shrSendText', clickDone: true, done: () => !document.getElementById('sendModalOverlay').hidden, skip: () => !newNav || !flagOpen('sends_tracking') },
    { selector: '#sendStudio', titleKey: 'shrSendWhoTitle', textKey: 'shrSendWhoText', done: () => document.getElementById('sendStudio').value.trim().length > 2, skip: () => !newNav || !flagOpen('sends_tracking'),
      drops: [{ kind: 'text', label: 'Studio de Joshua', value: 'Studio de Joshua' }] },
    { selector: '#sendOk', titleKey: 'shrSendOkTitle', textKey: 'shrSendOkText', skip: () => !newNav || !flagOpen('sends_tracking') },
    { selector: '#sendCancel', titleKey: 'shrSendCloseTitle', textKey: 'shrSendCloseText', clickDone: true, done: () => document.getElementById('sendModalOverlay').hidden, skip: () => !newNav || !flagOpen('sends_tracking') },
    { titleKey: 'shrEndTitle', textKey: 'shrEndText', final: true },
  ] },
  // Leçon « Vérifier le tracking » (25/10, ?tuto&lesson=tracking, rechargement obligatoire d'où `reload`) : tableau de bord Analytics (palier Pro) déjà garni par le faux serveur (api/demo-client.js, analyticsDemo).
  { id: 'tracking', theme: 'pitch', public: true, reload: true, titleKey: 'ltTitle', descKey: 'ltDesc', steps: [
    { titleKey: 'ltWelcomeTitle', textKey: 'ltWelcomeText' },
    { selector: '.nav-item[data-tab="analytics"]', titleKey: 'ltNavTitle', textKey: 'ltNavText', done: () => !!document.querySelector('.backstage-panel[data-panel="analytics"].active') },
    { selector: '#analyticsPresets', titleKey: 'ltPeriodTitle', textKey: 'ltPeriodText' },
    { selector: '#analyticsOverview .an-kpis', titleKey: 'ltKpiTitle', textKey: 'ltKpiText' },
    { selector: '#analyticsOverview .an-charts', titleKey: 'ltChartTitle', textKey: 'ltChartText' },
    { selector: '#analyticsOverview .an-table', titleKey: 'ltTableTitle', textKey: 'ltTableText' },
    { selector: '#analyticsOverview .an-row[data-id="music-city"]', titleKey: 'ltOpenTitle', textKey: 'ltOpenText', done: () => !!analyticsSelected && analyticsSelected.id === 'music-city' },
    { selector: '#analyticsEntityDetail .an-devices', titleKey: 'ltDeviceTitle', textKey: 'ltDeviceText' },
    { selector: '#analyticsEntityDetail .an-table', titleKey: 'ltTracksTitle', textKey: 'ltTracksText' },
    { selector: '#analyticsEntityDetail .an-ix', titleKey: 'ltIxTitle', textKey: 'ltIxText' },
    // 08/12 : le suivi destinataire par destinataire (envois inventés par le faux serveur).
    { selector: '.nav-item[data-tab="sends"]', titleKey: 'ltSendsNavTitle', textKey: 'ltSendsNavText', done: () => !!document.querySelector('.backstage-panel[data-panel="sends"].active'), skip: () => !flagOpen('sends_tracking') },
    { selector: '#sendsRemind', titleKey: 'ltRemindTitle', textKey: 'ltRemindText', skip: () => !flagOpen('sends_tracking') },
    { selector: '#sendsList [data-send-toggle="demo-send-1"]', titleKey: 'ltSendOpenTitle', textKey: 'ltSendOpenText', done: () => !!document.querySelector('#sendsList .sends-row.is-open'), skip: () => !flagOpen('sends_tracking') },
    { selector: '#sendsList .sends-row.is-open', titleKey: 'ltSendDetailTitle', textKey: 'ltSendDetailText', skip: () => !flagOpen('sends_tracking') },
    { titleKey: 'ltEndTitle', textKey: 'ltEndText', final: true },
  ] },
  // Leçon « Faire un pack » (25/10, ?tuto&lesson=pack, rechargement obligatoire d'où `reload`) : bibliothèque d'exemple (les quatre villes), aucun pack au départ.
  // Contenu → Présentation → Apparence (galerie de thèmes, police) → Diffusion (prix) → aperçu de la page publique, dernier geste. La vente en ligne est fermée pendant la bêta : expliquée, pas jouée.
  { id: 'pack', theme: 'pitch', public: true, reload: true, titleKey: 'lpTitle', descKey: 'lpDesc', steps: [
    { titleKey: 'lpWelcomeTitle', textKey: 'lpWelcomeText' },
    { selector: '.nav-item[data-tab="packs"]', titleKey: 'lpNavTitle', textKey: 'lpNavText', done: () => !!document.querySelector('.backstage-panel[data-panel="packs"].active') },
    { selector: '#btnAddPack', titleKey: 'lpAddTitle', textKey: 'lpAddText', clickDone: true, done: () => packs.length >= 1 },
    { selector: '#packsContainer [data-role="trackSelector"] input[data-sel-action="add"]', titleKey: 'lpTrack1Title', textKey: 'lpTrack1Text', done: () => packs.length > 0 && packs[0].trackIds.length >= 1 },
    { selector: '#packsContainer [data-role="trackSelector"] input[data-sel-action="add"]', titleKey: 'lpTrack2Title', textKey: 'lpTrack2Text', done: () => packs.length > 0 && packs[0].trackIds.length >= 2 },
    { selector: '#packsContainer [data-action="select-pack-entry"][data-entry="presentation"]', titleKey: 'lpPresTitle', textKey: 'lpPresText', done: () => packs.length > 0 && packSelectedEntry.get(packs[0].id) === 'presentation' },
    { selector: '#packsContainer input[data-pack-field="title"][data-pi="0"]:not(.seq-header-title)', titleKey: 'lpNameTitle', textKey: 'lpNameText', done: () => packs.length > 0 && (packs[0].title || '').trim().length > 2 && packs[0].title !== tr('defaultPackTitle'),
      drops: [{ kind: 'text', label: '8 bits Comptines', value: '8 bits Comptines' }] },
    { selector: '#packsContainer textarea[data-pack-field="presentationFr"]', titleKey: 'lpTextTitle', textKey: 'lpTextText', done: () => packs.length > 0 && (packs[0].presentationFr || '').trim().length > 5,
      drops: [{ kind: 'text', label: PACK_8BIT_TEXT, value: PACK_8BIT_TEXT }] },
    { selector: '#packsContainer [data-action="select-pack-entry"][data-entry="appearance"]', titleKey: 'lpAppearTitle', textKey: 'lpAppearText', done: () => packs.length > 0 && packSelectedEntry.get(packs[0].id) === 'appearance' },
    { selector: () => document.querySelector('#packsContainer .theme-preset-card[data-preset-id="default"]') || document.querySelector('#packsContainer .theme-preset-card'), titleKey: 'lpThemeTitle', textKey: 'lpThemeText', clickDone: true },
    { selector: '#packsContainer select[data-pack-field="font"]', titleKey: 'lpFontTitle', textKey: 'lpFontText', skip: () => !document.querySelector('#packsContainer select[data-pack-field="font"]') },
    { selector: '#packsContainer [data-pack-field="bgColor"]', titleKey: 'lpColorsTitle', textKey: 'lpColorsText', skip: () => !document.querySelector('#packsContainer [data-pack-field="bgColor"]') },
    { selector: '#packsContainer [data-role="illustrationCtrl"] .file-ctrl', titleKey: 'lpImageTitle', textKey: 'lpImageText', done: () => packs.length > 0 && !!packs[0].pendingIllustration,
      drops: [{ kind: 'file', label: PACK_ILLUSTRATION.name, url: PACK_ILLUSTRATION.url, name: PACK_ILLUSTRATION.name }] },
    { selector: '#packsContainer [data-role="watermarkCtrl"] .file-ctrl', titleKey: 'lpWatermarkTitle', textKey: 'lpWatermarkText', done: () => packs.length > 0 && !!packs[0].pendingWatermark,
      drops: [{ kind: 'file', label: PACK_WATERMARK.name, url: PACK_WATERMARK.url, name: PACK_WATERMARK.name }] },
    { selector: '#packsContainer [data-action="select-pack-entry"][data-entry="distribution"]', titleKey: 'lpDistTitle', textKey: 'lpDistText', done: () => packs.length > 0 && packSelectedEntry.get(packs[0].id) === 'distribution' },
    { selector: '#packsContainer select[data-pack-field="priceEurCents"]', titleKey: 'lpPriceTitle', textKey: 'lpPriceText', done: () => packs.length > 0 && packs[0].priceEurCents !== 1000 },
    { selector: '#packsContainer input[data-pack-field="buyable"]', titleKey: 'lpSellTitle', textKey: 'lpSellText' },
    { selector: '#packsContainer input[data-pack-field="videoTestModeEnabled"]', titleKey: 'lpGameplayTitle', textKey: 'lpGameplayText', done: () => packs.length > 0 && !!packs[0].videoTestModeEnabled },
    { selector: '#packsContainer [data-action="preview-pack"]', titleKey: 'lpPreviewTitle', textKey: 'lpPreviewText', clickDone: true },
    { titleKey: 'lpEndTitle', textKey: 'lpEndText', final: true },
  ] },
  // Leçon « Jouer en direct sur une vidéo » (05/11, idée de Jules-Antoine : la leçon Versioning de l'atelier se fait désormais à la souris, le jeu en
  // direct a sa propre leçon). Elle se joue sur la page PUBLIQUE du pack « Music City » (pack.html?id=p-music-city&tuto&lesson=live-play,
  // pack-lecons.js) : « Tester en jeu », la vidéo muette, la rue puis le club, couche par couche, les glaçons. Réservée aux admins jusqu'à son
  // feu vert (ici `adminOnly`, et ADMIN_ONLY_LESSONS de layerpitch-tuto.js pour la page du pack). Titre « 6 bis » : renuméroter à l'ouverture.
  { id: 'live-play', theme: 'pitch', public: true, adminOnly: true, page: 'pack', titleKey: 'lpvTitle', descKey: 'lpvDesc' },
  // Leçon « Intégrer un lecteur sur un site web » (25/10, ?tuto&lesson=embed, rechargement obligatoire d'où `reload`) : le code d'intégration d'un pack (même principe pour une collection et
  // la liste de morceaux d'un AdReel), puis l'autorisation donnée aux visiteurs (Réseaux sociaux). Adresse d'exemple en mode tutoriel (30-packs.js).
  { id: 'embed', theme: 'pitch', public: true, reload: true, titleKey: 'leTitle', descKey: 'leDesc', steps: [
    { titleKey: 'embWelcomeTitle', textKey: 'embWelcomeText' },
    { selector: '.nav-item[data-tab="packs"]', titleKey: 'lePacksTabTitle', textKey: 'lePacksTabText', done: () => !!document.querySelector('.backstage-panel[data-panel="packs"].active') },
    { selector: '#btnAddPack', titleKey: 'leAddPackTitle', textKey: 'leAddPackText', clickDone: true, done: () => packs.length >= 1 },
    { selector: '#packsContainer [data-action="select-pack-entry"][data-entry="distribution"]', titleKey: 'leDistTitle', textKey: 'leDistText', done: () => packs.length > 0 && packSelectedEntry.get(packs[0].id) === 'distribution' },
    { selector: '#packsContainer [data-action="embed-pack"]', titleKey: 'leEmbedBtnTitle', textKey: 'leEmbedBtnText', clickDone: true, done: () => document.getElementById('embedModalOverlay').style.display === 'flex' },
    { selector: '#embedCodeArea', titleKey: 'leCodeTitle', textKey: 'leCodeText' },
    { selector: '#embedCopyBtn', titleKey: 'leCopyTitle', textKey: 'leCopyText', clickDone: true },
    { selector: '#embedCloseBtn', titleKey: 'leCloseTitle', textKey: 'leCloseText', clickDone: true, done: () => document.getElementById('embedModalOverlay').style.display !== 'flex' },
    { selector: '.nav-item[data-tab="socials"]', titleKey: 'leSocialsTabTitle', textKey: 'leSocialsTabText', done: () => !!document.querySelector('.backstage-panel[data-panel="socials"].active') },
    { selector: '#embedAllowedBox', titleKey: 'leAllowTitle', textKey: 'leAllowText', done: () => !!document.querySelector('#embedAllowedList input:checked') },
    { titleKey: 'embEndTitle', textKey: 'embEndText', final: true },
  ] },
  // Leçon « Créer un album » (25/10, ?tuto&lesson=album, rechargement obligatoire d'où `reload`) : album d'OST adaptative avec les quatre villes de « Music City ».
  // L'onglet Albums est normalement réservé aux comptes qui ont le droit sell_albums : le faux serveur l'accorde pour cette leçon (api/demo-client.js).
  // Version officielle (refaite le 26/10) : fabriquée avec « Générer automatiquement », puis retouchée sur la timeline (layerpitch-album-timeline.js) :
  // écouter depuis un point, glisser une bascule, la modifier, Alt+clic, menu de commandes, régénérer en gardant ses retouches, valider.
  // Le faux serveur garde la version validée le temps de la page (api/demo-client.js). La mise en vente est expliquée (achat factice pendant la bêta).
  { id: 'album', theme: 'pitch', public: true, reload: true, titleKey: 'albTitle', descKey: 'albDesc', steps: [
    { titleKey: 'albWelcomeTitle', textKey: 'albWelcomeText' },
    { selector: '.nav-item[data-tab="albums"]', titleKey: 'albNavTitle', textKey: 'albNavText', done: () => !!document.querySelector('.backstage-panel[data-panel="albums"].active') },
    { selector: '#btnAddAlbum', titleKey: 'albAddTitle', textKey: 'albAddText', clickDone: true, done: () => albumsState.albums.length >= 1 },
    { selector: '#albumsContainer [data-ae-field="title"]', titleKey: 'albNameTitle', textKey: 'albNameText', done: () => albumsState.albums.length > 0 && (albumsState.albums[0].title || '').trim().length > 2,
      drops: [{ kind: 'text', label: 'Music City OST - Interactive Edition', value: 'Music City OST - Interactive Edition' }] },
    { selector: '#albumsContainer [data-ae-field="presentationFr"]', titleKey: 'albTextTitle', textKey: 'albTextText', done: () => albumsState.albums.length > 0 && (albumsState.albums[0].presentationFr || '').trim().length > 5,
      drops: [{ kind: 'text', label: ALBUM_TEXT, value: ALBUM_TEXT }] },
    { selector: '#albumsContainer [data-ae-cover-ctrl] .file-ctrl', titleKey: 'albCoverTitle', textKey: 'albCoverText', done: () => albumsState.albums.length > 0 && !!albumsState.albums[0].pendingCover,
      drops: [{ kind: 'file', label: ALBUM_COVER.name, url: ALBUM_COVER.url, name: ALBUM_COVER.name }] },
    { selector: '#albumsContainer [data-ae-field="priceInput"]', titleKey: 'albPriceTitle', textKey: 'albPriceText', done: () => albumsState.albums.length > 0 && (albumsState.albums[0].priceInput || '').trim().length > 0,
      drops: [{ kind: 'text', label: '5', value: '5' }] },
    { selector: '#albumsContainer select[data-ae-addtrack]', titleKey: 'albTracksTitle', textKey: 'albTracksText', done: () => albumsState.albums.length > 0 && albumsState.albums[0].trackIds.length >= 4 },
    { selector: '#albumsContainer [data-ae-trk] .lpae-grip', titleKey: 'albOrderTitle', textKey: 'albOrderText',
      enter: ctx => { ctx.albumOrder0 = albumsState.albums.length ? albumsState.albums[0].trackIds.join() : ''; }, done: ctx => !!ctx.albumOrder0 && albumsState.albums.length > 0 && albumsState.albums[0].trackIds.join() !== ctx.albumOrder0 },
    { selector: '#albumsContainer [data-ae-listen="selected"]', titleKey: 'albListenTitle', textKey: 'albListenText', done: () => albumsState.albums.length > 0 && albumsState.albums[0].listenMode === 'selected' },
    { selector: '#albumsContainer [data-ae-free]', titleKey: 'albListenOneTitle', textKey: 'albListenOneText', done: () => albumsState.albums.length > 0 && albumsState.albums[0].freeTrackIds.length >= 1 },
    { selector: '#albumsContainer [data-ae-save]', titleKey: 'albSaveTitle', textKey: 'albSaveText', clickDone: true, done: () => albumsState.albums.length > 0 && albumsState.albums[0].saved },
    // Sans la version automatique (feu vert pas encore donné : tout le monde sauf un admin) : l'explication seule, comme avant le 26/10.
    { selector: '#albumsContainer [data-ae-record]', titleKey: 'albOfficialTitle', textKey: 'albOfficialManualText', skip: () => albumAutoTakeOpen() },
    { selector: '#albumsContainer [data-ae-record]', titleKey: 'albOfficialTitle', textKey: 'albOfficialText', skip: () => !albumAutoTakeOpen() },
    { selector: '#albumsContainer [data-ae-auto]', skip: () => !albumAutoTakeOpen(), titleKey: 'albAutoOpenTitle', textKey: 'albAutoOpenText', clickDone: true, done: () => !!document.querySelector('#albumsContainer [data-role="autoGen"]') },
    { selector: '#albumsContainer [data-role="autoDuration"]', skip: () => !albumAutoTakeOpen(), titleKey: 'albAutoSettingsTitle', textKey: 'albAutoSettingsText' },
    { selector: '#albumsContainer [data-role="autoGen"]', skip: () => !albumAutoTakeOpen(), titleKey: 'albAutoGenTitle', textKey: 'albAutoGenText', done: () => !!document.querySelector('#albumsContainer .lpvt [data-tl="area"]') },
    { selector: '#albumsContainer .lpvt-area', skip: () => !albumAutoTakeOpen(), titleKey: 'albTimelineTitle', textKey: 'albTimelineText', done: () => !!document.querySelector('#albumsContainer .lpvt[data-seeked]') },
    { selector: () => document.querySelector('#albumsContainer .lpvt-chip.sw:not(.fixed)'), skip: () => !albumAutoTakeOpen(), titleKey: 'albDragTitle', textKey: 'albDragText', done: () => !!document.querySelector('#albumsContainer .lpvt[data-edited]') },
    { selector: () => document.querySelector('#albumsContainer .lpvt-chip.sw:not(.fixed)'), skip: () => !albumAutoTakeOpen(), titleKey: 'albMarkerTitle', textKey: 'albMarkerText', done: () => !!document.querySelector('#albumsContainer [data-tl="editor"]') },
    { selector: '#albumsContainer .lpvt-area', skip: () => !albumAutoTakeOpen(), titleKey: 'albMultiTitle', textKey: 'albMultiText', done: () => { const t = document.querySelector('#albumsContainer .lpvt'); return !!t && Number(t.dataset.selected) >= 2; } },
    { selector: '#albumsContainer [data-tl="cmd"]', skip: () => !albumAutoTakeOpen(), titleKey: 'albCmdTitle', textKey: 'albCmdText', done: () => { const t = document.querySelector('#albumsContainer .lpvt'); return !!t && t.dataset.lastCmd === 'every'; } },
    { selector: '#albumsContainer [data-role="autoGen"]', skip: () => !albumAutoTakeOpen(), titleKey: 'albRegenTitle', textKey: 'albRegenText', done: () => !!document.querySelector('#albumsContainer [data-ask]') },
    { selector: '#albumsContainer [data-role="autoAsk"]', skip: () => !albumAutoTakeOpen(), titleKey: 'albAskTitle', textKey: 'albAskText', done: () => !document.querySelector('#albumsContainer [data-ask]') },
    { selector: '#albumsContainer [data-role="autoSave"]', skip: () => !albumAutoTakeOpen(), titleKey: 'albAutoSaveTitle', textKey: 'albAutoSaveText', clickDone: true },
    { selector: '#albumsContainer [data-ae-rights-decl]', titleKey: 'albRightsTitle', textKey: 'albRightsText' },
    { selector: '#albumsContainer [data-ae-buyable]', titleKey: 'albSellTitle', textKey: 'albSellText' },
    { titleKey: 'albEndTitle', textKey: 'albEndText', final: true },
  ] },
  // Leçon « Envoyer des images et des vidéos » (25/10, ?tuto&lesson=upload, rechargement obligatoire d'où `reload`) : l'apprenant glisse des fichiers d'exemple sur les zones d'envoi
  // (image d'un bloc Photo, vignette d'un bloc Vidéo, bibliothèque vidéo hébergée, illustration d'un pack, pochette d'un album). Envoi SIMULÉ dans le compte fictif : rien n'est enregistré.
  // « bientôt » tant que les fichiers d'exemple (UPLOAD_KIT) ne sont pas déposés par Jules-Antoine dans media.layerpitch.com/tuto/ (même dossier que les vidéos de la leçon Versioning).
  { id: 'upload', theme: 'pitch', public: true, reload: true, titleKey: 'luTitle', descKey: 'luDesc', steps: [
    { titleKey: 'luWelcomeTitle', textKey: 'luWelcomeText' },
    { selector: '#btnAddPhoto', titleKey: 'luPhotoBlockTitle', textKey: 'luPhotoBlockText', clickDone: true, done: () => blocks.some(b => b.type === 'photo') },
    { selector: '.block-editor-card[data-type="photo"] [data-role="addBtn"]', titleKey: 'luAddImageTitle', textKey: 'luAddImageText', clickDone: true, done: () => blocks.some(b => b.type === 'photo' && b.images.length >= 1) },
    { selector: '.block-editor-card[data-type="photo"] [data-role="list"] .file-ctrl', titleKey: 'luDropImageTitle', textKey: 'luDropImageText', done: () => blocks.some(b => b.type === 'photo' && b.images.some(i => !!i.pendingFile)),
      drops: [{ kind: 'file', label: UPLOAD_KIT.photo.name, url: UPLOAD_KIT.url(UPLOAD_KIT.photo.name), name: UPLOAD_KIT.photo.name }] },
    { selector: '#btnAddVideoBlock', titleKey: 'luVideoBlockTitle', textKey: 'luVideoBlockText', clickDone: true, done: () => blocks.some(b => b.type === 'video') },
    { selector: '.block-editor-card[data-type="video"] [data-role="addBtn"]', titleKey: 'luAddVideoTitle', textKey: 'luAddVideoText', clickDone: true, done: () => blocks.some(b => b.type === 'video' && b.videos.length >= 1) },
    { selector: '.block-editor-card[data-type="video"] [data-role="thumbCtrl"] .file-ctrl', titleKey: 'luThumbTitle', textKey: 'luThumbText', done: () => blocks.some(b => b.type === 'video' && b.videos.some(v => !!v.pendingThumbnail)),
      drops: [{ kind: 'file', label: UPLOAD_KIT.thumb.name, url: UPLOAD_KIT.url(UPLOAD_KIT.thumb.name), name: UPLOAD_KIT.thumb.name }] },
    { selector: '.nav-item[data-tab="videoLibrary"]', titleKey: 'luLibTabTitle', textKey: 'luLibTabText', done: () => !!document.querySelector('.backstage-panel[data-panel="videoLibrary"].active') },
    { selector: '#videoLibraryDropzone', titleKey: 'luLibDropTitle', textKey: 'luLibDropText', done: () => !!document.querySelector('#videoLibraryList .video-library-item'),
      drops: [{ kind: 'file', label: UPLOAD_KIT.video.name, url: UPLOAD_KIT.url(UPLOAD_KIT.video.name), name: UPLOAD_KIT.video.name }] },
    { selector: '.nav-item[data-tab="content"]', titleKey: 'luBackTitle', textKey: 'luBackText', done: () => !!document.querySelector('.nav-item[data-tab="content"].active') },
    { selector: '.block-editor-card[data-type="video"] [data-role="sourceRadio"][value="library"]', titleKey: 'luPickSourceTitle', textKey: 'luPickSourceText', done: () => blocks.some(b => b.type === 'video' && b.videos.some(v => v.source === 'library')) },
    { selector: '.block-editor-card[data-type="video"] [data-role="librarySelect"]', titleKey: 'luPickVideoTitle', textKey: 'luPickVideoText', done: () => blocks.some(b => b.type === 'video' && b.videos.some(v => !!v.libraryVideoId)) },
    { selector: '.nav-item[data-tab="packs"]', titleKey: 'luPacksTabTitle', textKey: 'luPacksTabText', done: () => !!document.querySelector('.backstage-panel[data-panel="packs"].active') },
    { selector: '#btnAddPack', titleKey: 'luAddPackTitle', textKey: 'luAddPackText', clickDone: true, done: () => packs.length >= 1 },
    { selector: '#packsContainer [data-action="select-pack-entry"][data-entry="appearance"]', titleKey: 'luPackAppearTitle', textKey: 'luPackAppearText', done: () => packs.length > 0 && packSelectedEntry.get(packs[0].id) === 'appearance' },
    { selector: '#packsContainer [data-role="illustrationCtrl"] .file-ctrl', titleKey: 'luPackImageTitle', textKey: 'luPackImageText', done: () => packs.length > 0 && !!packs[0].pendingIllustration,
      drops: [{ kind: 'file', label: UPLOAD_KIT.cover.name, url: UPLOAD_KIT.url(UPLOAD_KIT.cover.name), name: UPLOAD_KIT.cover.name }] },
    { selector: '.nav-item[data-tab="albums"]', titleKey: 'luAlbumsTabTitle', textKey: 'luAlbumsTabText', done: () => !!document.querySelector('.backstage-panel[data-panel="albums"].active') },
    { selector: '#btnAddAlbum', titleKey: 'luAddAlbumTitle', textKey: 'luAddAlbumText', clickDone: true, done: () => albumsState.albums.length >= 1 },
    { selector: '#albumsContainer [data-ae-cover-ctrl] .file-ctrl', titleKey: 'luAlbumCoverTitle', textKey: 'luAlbumCoverText', done: () => albumsState.albums.length > 0 && !!albumsState.albums[0].pendingCover,
      drops: [{ kind: 'file', label: UPLOAD_KIT.album.name, url: UPLOAD_KIT.url(UPLOAD_KIT.album.name), name: UPLOAD_KIT.album.name }] },
    { titleKey: 'luEndTitle', textKey: 'luEndText', final: true },
  ] },
  // Leçons « Préproduction » (20/10) : elles se jouent sur la page du Projet (projet.html?tuto, voir projet-lecons.js), dans un
  // Projet fictif ; `page` renvoie vers cette page au clic.
  { id: 'pj-create', theme: 'preprod', public: true, page: 'projets', titleKey: 'plCreateTitle', descKey: 'plCreateDesc', steps: preprodEntrySteps('pj-create', 'plCreateIntroText') },
  { id: 'pj-chat', theme: 'preprod', public: true, page: 'projet', titleKey: 'plChatTitle', descKey: 'plChatDesc', steps: preprodEntrySteps('pj-chat', 'plEntryIntroText') },
  { id: 'pj-moodboard', theme: 'preprod', public: true, page: 'projet', titleKey: 'plBoardTitle', descKey: 'plBoardDesc', steps: preprodEntrySteps('pj-moodboard', 'plEntryIntroText') },
  { id: 'pj-music', theme: 'preprod', public: true, page: 'projet', titleKey: 'plMusicTitle', descKey: 'plMusicDesc', steps: preprodEntrySteps('pj-music', 'plEntryIntroText') },
  { id: 'pj-map-build', theme: 'preprod', public: true, page: 'projet', titleKey: 'plMapBuildTitle', descKey: 'plMapBuildDesc', steps: preprodEntrySteps('pj-map-build', 'plEntryIntroText') },
  // « Musique » et « balade » : la carte « Music City » de Jules-Antoine (WALK_MAP dans api/demo-projects.js), ouvertes le 02/11.
  { id: 'pj-map-music', theme: 'preprod', public: true, page: 'projet', titleKey: 'plMapMusicTitle', descKey: 'plMapMusicDesc', steps: preprodEntrySteps('pj-map-music', 'plEntryIntroText') },
  { id: 'pj-map-walk', theme: 'preprod', public: true, page: 'projet', titleKey: 'plMapWalkTitle', descKey: 'plMapWalkDesc', steps: preprodEntrySteps('pj-map-walk', 'plEntryIntroText') },
  // La vidéo en dernier (02/11) : Versioning puis Annoter, après la carte de niveau.
  // Leçon « Versioning vidéo » (21/10, refaite le même jour : elle se joue dans le Backstage, pas sur la page du pack). Parcours choisi par
  // Jules-Antoine : onglet Vidéo → Atelier ; DANS l'atelier (cadre, atelier-lecons.js) : choisir le pack, la vidéo muette de « Music City »
  // (la rue de Jazz City, puis le club), poser la musique 1 dans la frise, enregistrer le montage, version musique 2, écoute en direct. La partie
  // « bloc vidéo d'un AdReel » est devenue sa propre leçon le 05/11 (versioning-adreel, juste après). Suite : annoter le montage (espace Projet).
  // Ouverte le 04/11 : la vidéo muette (music-city-gameplay-muette.mp4, KIT d'atelier-lecons.js) est en ligne.
  { id: 'versioning', theme: 'preprod', public: true, adminOnly: true, reload: true, titleKey: 'lvTitle', descKey: 'lvDesc', steps: [
    { titleKey: 'lvWelcomeTitle', textKey: 'lvWelcomeText' },
    { selector: '.nav-item[data-tab="videoLibrary"]', titleKey: 'lvVideoTabTitle', textKey: 'lvVideoTabText',
      done: () => !!document.querySelector('.backstage-panel[data-panel="videoLibrary"].active') },
    { selector: '#videoAtelierSoloItem', enter: () => showVideoAtelierEntry(), titleKey: 'lvAtelierTabTitle', textKey: 'lvAtelierTabText',
      done: () => !!document.querySelector('#panelVideoLibrary .video-subpanel[data-video-subpanel="capture"].active') },
    // La suite se passe DANS l'atelier (ses propres bulles) ; cette étape avance seule quand l'atelier a fini sa partie.
    // 05/11 : l'atelier en plein écran avant de commencer (dans le cadre, il était trop petit et les cibles sortaient de l'écran).
    { selector: '#videoAtelierFullBtn', titleKey: 'lvFullTitle', textKey: 'lvFullText', done: () => document.body.classList.contains('video-atelier-full') },
    { selector: '#videoAtelierFrame', titleKey: 'lvInAtelierTitle', textKey: 'lvInAtelierText', done: () => atelierLessonFinished },
    { titleKey: 'lvEndTitle', textKey: 'lvEndText', final: true },
  ] },
  // Leçon « Montrer les versions dans un AdReel » (05/11, détachée de « Versioning vidéo » à la demande de Jules-Antoine) : le bloc vidéo d'un AdReel,
  // la vidéo du montage d'exemple « Music City » (déjà prêt, deux musiques, préparé par le faux serveur), la version montrée d'abord, le menu des
  // versions, « Créer une version vidéo ». Se suit sans avoir fait la leçon précédente.
  { id: 'versioning-adreel', theme: 'preprod', public: true, adminOnly: true, reload: true, titleKey: 'lvaTitle', descKey: 'lvaDesc', steps: [
    { titleKey: 'lvaWelcomeTitle', textKey: 'lvaWelcomeText' },
    { selector: '.nav-item[data-tab="content"]', titleKey: 'lvAdreelTitle', textKey: 'lvAdreelText', done: () => !!document.querySelector('.nav-item[data-tab="content"].active') },
    { selector: '#btnAddVideoBlock', titleKey: 'laAddVideoTitle', textKey: 'laAddVideoText', clickDone: true, done: () => blocks.some(b => b.type === 'video') },
    { selector: '.block-editor-card[data-type="video"] [data-role="addBtn"]', titleKey: 'laVideoItemTitle', textKey: 'laVideoItemText', clickDone: true, done: () => blocks.some(b => b.type === 'video' && (b.videos || []).length >= 1) },
    { selector: '.block-editor-card[data-type="video"] [data-role="sourceRadio"][value="montage"]', titleKey: 'lvBlockSourceTitle', textKey: 'lvBlockSourceText',
      done: () => !!document.querySelector('.block-editor-card[data-type="video"] [data-role="sourceRadio"][value="montage"]:checked') },
    { selector: '.block-editor-card[data-type="video"] [data-role="montageSelect"]', titleKey: 'lvBlockPickTitle', textKey: 'lvBlockPickText',
      done: () => !!(lessonAdreelVideo() && lessonAdreelVideo().montageId) },
    { selector: '.block-editor-card[data-type="video"] [data-role="versionSelect"]', titleKey: 'lvBlockVersionTitle', textKey: 'lvBlockVersionText' },
    { selector: '.block-editor-card[data-type="video"] [data-role="versionShown"]', titleKey: 'lvBlockMenuTitle', textKey: 'lvBlockMenuText' },
    // Explication seulement : dans un vrai compte, ce bouton rouvre l'atelier sur ce montage.
    { selector: '.block-editor-card[data-type="video"] [data-role="versionNew"]', titleKey: 'lvBlockNewTitle', textKey: 'lvBlockNewText' },
    { titleKey: 'lvaEndTitle', textKey: 'lvaEndText', final: true },
  ] },
  // Leçon « Jouer des pas sur un montage » (14/11, ?tuto&lesson=versioning-pas) : le montage de Joris (leçon Versioning) est DÉJÀ PRÊT ; passe additive en direct (« Stone Walk » à la souris,
  // au moins 10 pas), puis version qui ajoute le pack « Footsteps » et passe les pas en « Concrete Walk ». Même parcours que Versioning jusqu'à l'atelier (atelier-lecons.js fait le reste).
  { id: 'versioning-pas', theme: 'preprod', public: true, adminOnly: true, reload: true, titleKey: 'lvpTitle', descKey: 'lvpDesc', steps: [
    { titleKey: 'lvpWelcomeTitle', textKey: 'lvpWelcomeText' },
    { selector: '.nav-item[data-tab="videoLibrary"]', titleKey: 'lvVideoTabTitle', textKey: 'lvVideoTabText',
      done: () => !!document.querySelector('.backstage-panel[data-panel="videoLibrary"].active') },
    { selector: '#videoAtelierSoloItem', enter: () => showVideoAtelierEntry(), titleKey: 'lvAtelierTabTitle', textKey: 'lvAtelierTabText',
      done: () => !!document.querySelector('#panelVideoLibrary .video-subpanel[data-video-subpanel="capture"].active') },
    { selector: '#videoAtelierFullBtn', titleKey: 'lvFullTitle', textKey: 'lvFullText', done: () => document.body.classList.contains('video-atelier-full') },
    { selector: '#videoAtelierFrame', titleKey: 'lvpInAtelierTitle', textKey: 'lvpInAtelierText', done: () => atelierLessonFinished },
    { titleKey: 'lvpEndTitle', textKey: 'lvpEndText', final: true },
  ] },
  // « Annoter » (05/11) : ouverte avec les deux exports de « Music City » (music-city-gameplay-musique1/2.mp4, rendus depuis le montage de la leçon Versioning).
  { id: 'pj-annotate', theme: 'preprod', public: true, adminOnly: true, page: 'projet', titleKey: 'plAnnTitle', descKey: 'plAnnDesc', steps: preprodEntrySteps('pj-annotate', 'plEntryIntroText') },
  // Vitrine (02/11), tout à la fin : la construire, puis son apparence (projet-lecons.js). Ouvertes à tous le 19/11 (accord de Protocol Interactive
  // reçu pour les images de « Something Is Wrong » : media.layerpitch.com/tuto/, captures PNG).
  { id: 'pj-vitrine', theme: 'preprod', public: true, studioOnly: true, page: 'projet', titleKey: 'plVitTitle', descKey: 'plVitDesc', steps: preprodEntrySteps('pj-vitrine', 'plEntryIntroText') },
  { id: 'pj-vitrine-look', theme: 'preprod', public: true, studioOnly: true, page: 'projet', titleKey: 'plLookTitle', descKey: 'plLookDesc', steps: preprodEntrySteps('pj-vitrine-look', 'plEntryIntroText') },
  // Leçon « Raccourcis clavier » (12/12, refaite sur le Backstage actuel d'après la branche du 27/10 ; ?tuto&lesson=shortcuts, rechargement d'où `reload`).
  // Admin seulement (adminOnly ici ET ADMIN_ONLY_LESSONS dans layerpitch-tuto.js). Faux serveur : morceaux Jazz + Main AdReel, feux verts quick_search et
  // alt_drag_delete. Chaque étape attend le geste au CLAVIER (un clic sur le bouton ne compte pas) ; une étape dont le feu vert est fermé est sautée.
  { id: 'shortcuts', theme: 'basics', public: true, adminOnly: true, reload: true, titleKey: 'lkTitle', descKey: 'lkDesc', steps: [
    { titleKey: 'lkWelcomeTitle', textKey: 'lkWelcomeText' },
    { titleKey: 'lkSearchTitle', textKey: 'lkSearchText', done: () => lessonShortcutsUsed.search && !!document.querySelector('.backstage-panel[data-panel="library"].active'), skip: () => !flagOpen('quick_search') },
    { selector: '.nav-item[data-tab="library"]', titleKey: 'lsLibTitle', textKey: 'lsLibText', done: () => !!document.querySelector('.backstage-panel[data-panel="library"].active'), skip: () => flagOpen('quick_search') },
    { selector: '#libraryMaster', titleKey: 'lkCopyTitle', textKey: 'lkCopyText', done: () => library.length > lessonShortcutsBase, skip: () => !flagOpen('alt_drag_delete') },
    { selector: '#btnPublish', titleKey: 'lkSaveTitle', textKey: 'lkSaveText', done: () => lessonShortcutsUsed.save },
    { selector: '.nav-item[data-tab="content"]', titleKey: 'lkContentTitle', textKey: 'lkContentText', done: () => !!document.querySelector('.backstage-panel[data-panel="content"].active') },
    { selector: '.block-editor-card[data-type="text"] [data-action="remove-block"]', titleKey: 'lkUndoTitle', textKey: 'lkUndoText', done: () => lessonShortcutsUsed.undo, skip: () => !flagOpen('alt_drag_delete') },
    { selector: '.block-editor-card[data-type="text"] .block-editor-head [data-action="toggle-collapse"]', titleKey: 'lkBlockTitle', textKey: 'lkBlockText',
      done: () => !!document.querySelector('.block-editor-card[data-type="text"] .block-editor-body:not(.collapsed)') },
    { selector: lessonShortcutsLinkField, titleKey: 'lkLinkTitle', textKey: 'lkLinkText', done: () => { const f = lessonShortcutsLinkField(); return !!f && /\]\([^)\s]+\)/.test(f.value || ''); } },
    { titleKey: 'lkEndTitle', textKey: 'lkEndText', final: true },
  ] },
];
// Leçon « Raccourcis clavier » : gestes faits au CLAVIER pendant la leçon (pas les clics sur les boutons), et nombre de morceaux au départ
// (une copie par Option/Alt + glisser en ajoute un). Écoute en phase de capture, avant les raccourcis eux-mêmes. Cmd/Ctrl+Z ne compte que si
// une annulation est vraiment en attente (undoPending, 25a-annuler-derniere-action.js) : la bulle « Annuler » ne reste que 10 secondes.
const lessonShortcutsUsed = { search: false, save: false, undo: false };
let lessonShortcutsBase = Infinity;
document.addEventListener('keydown', e => {
  if (!guide || guide.lessonId !== 'shortcuts' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
  const k = (e.key || '').toLowerCase();
  if (k === 'p') lessonShortcutsUsed.search = true;
  if (k === 's') lessonShortcutsUsed.save = true;
  if (k === 'z' && typeof undoPending !== 'undefined' && undoPending && !(e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'))) lessonShortcutsUsed.undo = true;
}, true);
// Champ de texte de la leçon (Cmd/Ctrl+K) : le texte du bloc « Ma façon de travailler » du Main AdReel (faux serveur), une fois le bloc déplié.
function lessonShortcutsLinkField() {
  const f = document.querySelector('.backstage-panel[data-panel="content"].active .block-editor-card[data-type="text"] textarea[data-role="content"]');
  return f && f.offsetParent ? f : null;
}
// Touches affichées dans les bulles : Cmd / Option sur Mac, Ctrl / Alt ailleurs.
const LESSON_IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
// 2e bulle de chaque leçon (02/11) : « Ce qu’on va construire », le schéma du résultat final (layerpitch-lesson-previews.js), juste après l’accueil.
// Les leçons « Préproduction » l’ont sur la page du Projet (projet-lecons.js) ; la leçon hybride a déjà sa carte (lhMapPreviewHtml).
LESSONS.forEach(l => { if (l.steps && !l.page && window.LayerPitchLessonPreviews && window.LayerPitchLessonPreviews.has(l.id)) l.steps.splice(1, 0, window.LayerPitchLessonPreviews.step(l.id)); });

// Le moteur de bulles (affichage, avancement des étapes, clavier, déplacement) est partagé avec les autres pages :
// layerpitch-guide.js. Ici ne reste que ce qui est propre au Backstage : les textes, les leçons, les vignettes de fichiers
// d'exemple, la flèche de la timeline et la mémorisation de ce qui a été fait.
function tourTargetVisible(el) { return window.LayerPitchGuide.targetVisible(el); }
function tourMarkDone() { try { localStorage.setItem(TOUR_DONE_STORAGE, '1'); } catch (e) { /* stockage indisponible */ } if (typeof homeTourDone === 'function') homeTourDone(); /* sur le compte aussi (Accueil, 48-accueil.js) */ }
function tourAlreadyDone() { try { return localStorage.getItem(TOUR_DONE_STORAGE) === '1'; } catch (e) { return false; } }
function lessonsDone() { try { return JSON.parse(localStorage.getItem(LESSONS_DONE_STORAGE) || '{}') || {}; } catch (e) { return {}; } }
// Leçons à faire (23/10) : celles ouvertes à tous, disponibles, pas encore terminées dans ce navigateur. Tant qu'il en reste, la pastille
// de l'icône « Tutoriel » ne disparaît pas ; chacune a aussi sa propre pastille dans le menu.
function lessonAvailable(l) { return lessonOpenToMe(l) && !(l.studioOnly && !hasStudioAccount()) && LESSON_THEMES_OPEN.includes(l.theme) && !l.soon && !l.adminOnly && !(l.needs && !flagOpen(l.needs)); } // pastilles : leçons ouvertes à tous seulement
function lessonsToDo() { const done = lessonsDone(); return LESSONS.filter(l => lessonAvailable(l) && !done[l.id]); }
function syncTutorialBadge() {
  const badge = document.getElementById('tutorialMenuBadge');
  if (!badge) return;
  const n = lessonsToDo().length;
  badge.hidden = n === 0;
  badge.textContent = String(n);
  badge.title = tr('tutorialToDoBadge');
}
function lessonMarkDone(id) { try { const d = lessonsDone(); d[id] = true; localStorage.setItem(LESSONS_DONE_STORAGE, JSON.stringify(d)); } catch (e) { /* stockage indisponible */ } }


// Leçon qui suit la leçon en cours dans le menu (ou null) : proposée sur la bulle finale.
function nextLessonOf(lessonId) {
  const i = LESSONS.findIndex(l => l.id === lessonId);
  // Une leçon réservée aux admins (pas encore ouverte) est sautée pour les autres : la bulle finale propose celle d'après (05/11).
  let j = i + 1;
  while (i >= 0 && LESSONS[j] && LESSONS[j].adminOnly && !lessonOpenToMe(LESSONS[j])) j++;
  const next = i >= 0 ? LESSONS[j] : null;
  // Les leçons à rechargement (compte fictif propre) sont proposées aussi : startLesson recharge la page sur la bonne leçon. Le numéro affiché est celui du titre (« 3 · … »).
  // Leçon sur une autre page (`page`, sans étapes ici) : startLesson y mène.
  if (!(next && (next.steps || next.page) && next.theme === LESSONS[i].theme && !next.soon && lessonOpenToMe(next) && lessonPlayable(next) && (!next.needs || flagOpen(next.needs)))) return null;
  const num = /^(\d+(?: bis)?)\s·/.exec(tr(next.titleKey));
  return { lesson: next, n: num ? num[1] : j + 1 };
}
const GUIDE = window.LayerPitchGuide.create({
  tr: guideTr, // textes « …Nav » avec la nouvelle barre (51-visites-nouvelle-barre.js)
  nextLesson: nextLessonOf,
  startLesson: id => startLesson(id),
  // Choix de fin de visite : dans le vrai compte, la leçon s'ouvre dans une nouvelle fenêtre (compte fictif), comme depuis le menu « Tutoriel ».
  startChoice: id => { const l = LESSONS.find(x => x.id === id); if (!isTutoMode() && l && !l.soon) window.open(lessonTutoUrl(l, id), '_blank', 'noopener'); else startLesson(id); },
  onLessonDone: lessonMarkDone,
  onTourDone: () => { if (!sectionTourOpen) tourMarkDone(); }, // une mini-visite de section (43a-visites-de-section.js) ne vaut pas « visite générale faite »
  choiceAction: action => { if (action.startsWith('example:')) sectionTourRunExample(action.slice(8)); else if (action.startsWith('invited-')) invitedChoice(action); },
  onClose: () => { sectionTourOpen = false; hideDirectoryBackdrop(); profileQuizClosed(); renderTutorialMenu(); invitedAfterClose(); },
  onOpen: () => { const helpTip = document.getElementById('helpTooltip'); if (helpTip) helpTip.classList.remove('visible'); },
  // Vignettes d'exemple : lot à télécharger, bouton « Utiliser » (étapes useSample dont les URL sont connues), et « bientôt
  // disponible » seulement sur les étapes qui annoncent un lot (sampleKey).
  cardExtras(step) {
    if (step.profileQuiz) return profileQuizHtml(); // questions de profil (46-questions-de-profil.js)
    if (step.preview === 'hybridMap') return lhMapPreviewHtml();
    if (step.preview === 'hybridSeqMap') return lhsMapPreviewHtml();
    if (step.preview && window.LayerPitchLessonPreviews) return window.LayerPitchLessonPreviews.html(step.preview, tr);
    const sample = step.sampleKey ? LESSON_SAMPLE_FILES[step.sampleKey] : undefined;
    const canUse = lessonSampleReady(step);
    const many = lessonStepFileNames(step).length > 1;
    return (sample ? `<a class="tour-sample" href="${escapeAttr(sample)}" download>${escapeHtml(tr('lessonSampleDownload'))}</a>` : '')
      + (canUse && step.downloadSample ? `<a class="tour-sample" href="#" data-tour="download">${escapeHtml(tr('lessonSampleDownload'))}</a>` : '')
      + (canUse ? `<div class="tour-chip" data-tour="chip" role="button" tabindex="0" aria-label="${escapeAttr(tr('lessonChipHint'))}"><span class="tour-chip-note">${step.folder ? '📁' : '♪'}</span><span class="tour-chip-name">${escapeHtml(step.folder ? tr('lessonChipFolder', { folder: step.folder, n: lessonStepFileNames(step).length }) : (many ? tr('lessonChipMany', { n: lessonStepFileNames(step).length }) : lessonStepFileNames(step)[0]))}</span></div><div class="tour-sample-hint">${escapeHtml(tr(step.folder ? 'lessonChipFolderHint' : 'lessonChipHint'))}</div>` : '')
      + (step.sampleKey && !sample && !canUse ? `<div class="tour-sample tour-sample-soon">${escapeHtml(tr('lessonSampleSoon'))}</div>` : '');
  },
  wireCard(card, step) {
    if (step.profileQuiz) { wireProfileQuiz(card); return; }
    // Lien « Télécharger le fichier d'exemple » : pour la façon « bouton » (choisir le fichier sur son ordinateur). Le fichier vient d'un
    // autre domaine : on le charge puis on le propose en téléchargement, l'attribut `download` seul serait ignoré.
    const dl = card.querySelector('[data-tour="download"]');
    if (dl) dl.addEventListener('click', async ev => {
      ev.preventDefault();
      const name = lessonStepFileNames(step)[0];
      try {
        const res = await fetch(LESSON_SAMPLE_URLS[name]);
        if (!res.ok) throw new Error(name + ' : ' + res.status);
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } catch (err) { window.LayerPitchNotify.error(tr('lessonSampleError', { error: err.message || String(err) })); }
    });
    const chip = card.querySelector('[data-tour="chip"]');
    if (chip) chip.addEventListener('pointerdown', ev => lessonStartChipDrag(ev, step, chip));
    // Accès clavier : Entrée ou Espace sur la vignette dépose le fichier d'exemple (sans glisser à la souris).
    if (chip) chip.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      lessonUseSample(step).catch(err => window.LayerPitchNotify.error(tr('lessonSampleError', { error: err.message || String(err) })));
    });
  },
  textVars: (step, st) => Object.assign({ file: LESSON_SAMPLE_NAMES[step.names || st.lessonId] || '', n: st.steps.length, folder: step.folder || lessonFolderOf(st), mod: LESSON_IS_MAC ? 'Cmd' : 'Ctrl', alt: LESSON_IS_MAC ? 'Option' : 'Alt' }, step.vars || {}),
  adminTools: lessonAdminTools,
  autoSample: step => lessonUseSample(step),
  arrowPoint: lessonArrowPoint,
  // Les champs de la fiche passent sous la barre fixe du haut : on les ramène au centre.
  // Cible cachée sous la barre du haut (collante sur ordinateur) : on la ramène au centre de l'écran.
  centerTarget: (target, b) => {
    if (b.top < 250 && target.closest('#libraryDetail')) return true;
    const bar = document.querySelector('.page-top-row');
    if (bar && getComputedStyle(bar).position === 'sticky') { const bb = bar.getBoundingClientRect(); return b.top < bb.bottom + 8 && b.bottom > bb.top; }
    return false;
  },
});
// `guide` (état de la bulle en cours, ou null) reste lisible partout dans ce fichier comme avant.
Object.defineProperty(window, 'guide', { get: () => GUIDE.state(), configurable: true });
const guideStepTarget = GUIDE.stepTarget, guideStepIsDone = GUIDE.stepIsDone, guideGo = GUIDE.go, finishGuide = GUIDE.finish, renderGuideStep = GUIDE.render, guideTick = GUIDE.tick;
function openGuide(kind, steps, lessonId) {
  const meta = kind === 'lesson' ? LESSONS.find(l => l.id === lessonId) : null;
  const span = meta && meta.theme === 'preprod' && meta.page ? { before: 0, after: preprodRemainingSteps(lessonId) } : null;
  GUIDE.open(kind, navAdaptSteps(kind, steps, lessonId), lessonId, span);
}
function closeBackstageTour() { GUIDE.close(); }
// Fin de la visite, dans le mode tutoriel comme dans le vrai compte (27/10, demande de Jules-Antoine) : double choix, enchaîner sur la première leçon du moteur audio
// ou sur celle de « Pitcher et vendre ». Chaque choix n'apparaît que si sa leçon est jouable ici.
function tourChoiceStep() {
  const first = theme => LESSONS.find(l => l.theme === theme && l.steps && !l.soon && lessonPlayable(l) && !(l.needs && !flagOpen(l.needs)));
  const choices = [['engine', 'tourChoiceEngine'], ['pitch', 'tourChoicePitch']]
    .map(([theme, labelKey]) => { const l = first(theme); return l ? { labelKey, lesson: l.id } : null; }).filter(Boolean);
  return choices.length && lessonsAccessOpen() ? { titleKey: 'tourChoiceTitle', textKey: 'tourChoiceText', choices } : null;
}
let tourProfileWaited = false;
function startBackstageTour() {
  if (guide) return;
  // Questions de profil (4/11) : leur présence en fin de visite dépend des réponses déjà enregistrées, lues une fois.
  if (profileQuizOpen() && myOnboardingProfile === undefined && !tourProfileWaited) { tourProfileWaited = true; loadMyOnboardingProfile().then(startBackstageTour); return; }
  // Seules les zones réellement présentes à l'écran sont visitées (onglets réservés aux admins, bouton « Tutoriel » encore fermé, menu replié sur téléphone…).
  const steps = navTourVisible(newNav ? navTourSteps() : TOUR_STEPS); // nouvelle barre : son propre ordre
  // Compositeur arrivé par l'invitation à un Projet (12/12) : la visite finit sur le retour au Projet et l'invitation à revenir au Backstage.
  const choice = invitedTourActive && invitedProject() ? invitedTourEndStep() : tourFinalStep(); // sinon : questions de profil / tes essentiels, ou le double choix d'avant (46-questions-de-profil.js)
  openGuide('tour', choice ? steps.concat(choice) : steps);
}
// Leçons du thème « pitch » : elles partent toujours de l'onglet Contenu, sur le Main AdReel (on peut avoir laissé le tutoriel sur un autre onglet ou un autre AdReel).
// Fond « annuaire » d'une étape de leçon : la vraie page publique de l'annuaire, derrière la bulle (retirée à la sortie de l'étape et à la fermeture).
let directoryBackdrop = null;
function hideDirectoryBackdrop() { if (directoryBackdrop) { directoryBackdrop.remove(); directoryBackdrop = null; } }
function showDirectoryBackdrop() {
  hideDirectoryBackdrop();
  const f = document.createElement('iframe');
  f.src = 'annuaire.html?lang=' + currentLang();
  f.title = 'annuaire';
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:8500;background:#fff';
  document.body.appendChild(f);
  directoryBackdrop = f;
}
function resetLessonView(lesson) {
  // Raccourcis clavier : on part de l'onglet Contenu (Cmd/Ctrl+P mène ensuite à la Bibliothèque), compteurs remis à zéro.
  if (lesson && lesson.id === 'shortcuts') {
    lessonShortcutsUsed.search = lessonShortcutsUsed.save = lessonShortcutsUsed.undo = false;
    lessonShortcutsBase = library.length;
    try { if (typeof switchTab === 'function') switchTab('content'); } catch (e) { /* la leçon se déroule quand même */ }
    return;
  }
  if (!lesson || lesson.theme !== 'pitch' || !isTutoMode()) return;
  try {
    if (document.getElementById('btnPublish')) enablePublishButton(); // rien n'est réel en tutoriel : « Sauvegarder / publier » reste cliquable
    if (typeof switchTab === 'function') switchTab('content');
    const start = lesson.startAdReel || 'main';
    if (typeof switchAdReel === 'function' && typeof adReels !== 'undefined' && currentAdReelId !== start && adReels.some(a => a.id === start)) switchAdReel(start);
  } catch (e) { /* la leçon se déroule quand même */ }
}
function startLesson(id, opts) {
  const lesson = LESSONS.find(l => l.id === id);
  // Relancer, depuis le menu, la leçon déjà ouverte : on recharge la page, sinon les restes de la partie précédente (AdReel créé, onglet) faussent les étapes.
  if (opts && opts.restart && lesson && lesson.reload && !lesson.soon && isTutoMode() && new URLSearchParams(window.location.search).get('lesson') === id) { window.location.reload(); return; }
  if (lesson && lesson.page && !lesson.steps && lessonsAccessOpen() && lessonPlayable(lesson)) { window.location.href = lessonTutoUrl(lesson, id); return; }
  // Dans le tutoriel, chaque leçon repart d'un compte d'exemple propre (22/10) : changer de leçon recharge la page, sinon les restes
  // de la leçon précédente (morceau créé, fenêtres) restent à l'écran.
  if (lesson && lesson.steps && lessonsAccessOpen() && lessonPlayable(lesson) && !lesson.soon && isTutoMode() && new URLSearchParams(window.location.search).get('lesson') !== id) {
    window.location.href = window.location.pathname + '?tuto&lesson=' + encodeURIComponent(id) + '&lang=' + currentLang(); return;
  }
  if (lesson && lesson.reload && lessonsAccessOpen() && lessonPlayable(lesson) && !lesson.soon && !(isTutoMode() && new URLSearchParams(window.location.search).get('lesson') === id)) {
    window.location.href = window.location.pathname + '?tuto&lesson=' + encodeURIComponent(id) + '&lang=' + currentLang(); return;
  }
  if (!lesson || !lesson.steps || !lessonsAccessOpen() || !lessonPlayable(lesson) || (lesson.needs && !flagOpen(lesson.needs))) return;
  resetLessonView(lesson);
  openGuide('lesson', lesson.steps, id);
  // Saute les étapes déjà faites au départ (par ex. bibliothèque déjà ouverte).
  const skipDone = () => { while (guide && guide.index < guide.steps.length - 1 && guide.steps[guide.index].done && guideStepIsDone(guide.steps[guide.index])) guideGo(1); };
  skipDone();
}

// ---- Menu « Tutoriel » (barre du haut) ----
const capitalizeFirst = str => str.charAt(0).toUpperCase() + str.slice(1);
// Sections de leçons repliées dans le menu (retour de Jules-Antoine, 26/10) : mémorisées sur cet ordinateur,
// dépliées par défaut. Le stockage peut être indisponible (navigation privée) : le repli marche alors le temps de la page.
const FOLDED_LESSON_THEMES_KEY = 'lp_tuto_folded_themes';
let foldedLessonThemesMem = null;
function foldedLessonThemes() {
  if (!foldedLessonThemesMem) {
    try { foldedLessonThemesMem = new Set(JSON.parse(localStorage.getItem(FOLDED_LESSON_THEMES_KEY) || '[]')); } catch (e) { foldedLessonThemesMem = new Set(); }
  }
  return foldedLessonThemesMem;
}
function toggleLessonThemeFold(id) {
  const set = foldedLessonThemes();
  if (!set.delete(id)) set.add(id);
  try { localStorage.setItem(FOLDED_LESSON_THEMES_KEY, JSON.stringify([...set])); } catch (e) {}
}
function renderTutorialMenu() {
  const list = document.getElementById('tutorialMenuList');
  if (!list) return;
  const done = lessonsDone();
  const tick = '<svg class="account-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  // Phrase en tête du menu (12/12, demande de Jules-Antoine) : les tutoriels sont eux-mêmes en bêta, un lien mène au formulaire de retour.
  list.innerHTML = `<div class="tutorial-menu-beta">${escapeHtml(tr('tutorialBetaNote'))} <button type="button" class="tutorial-menu-beta-link" data-tuto-feedback>${escapeHtml(tr('tutorialBetaLink'))}</button></div>${essentialsMenuHtml(tick)}
    <button class="account-menu-item" type="button" data-tutorial="tour">
      <span class="account-menu-item-label"><span class="tutorial-menu-text"><b>${escapeHtml(tr('accountMenuTour'))}</b><small>${escapeHtml(tr('tutorialTourDesc'))}</small></span></span>
      ${tourAlreadyDone() ? tick : ''}
    </button>
    <div class="account-menu-sep"></div>
    <div class="tutorial-menu-heading">${escapeHtml(tr('tutorialLessonsHeading'))}</div>
    ${LESSON_THEMES.map(th => {
      const items = LESSONS.filter(l => l.theme === th.id);
      // Hiérarchie (retour de Jules-Antoine, 21/10) : « Leçons » = petite étiquette ; chaque section = vrai titre (le plus visible),
      // coupé en titre + sous-titre au « : » ; les leçons en dessous, en retrait et moins appuyées.
      const [thMain, ...thRest] = tr(th.titleKey).split(' : ');
      const folded = foldedLessonThemes().has(th.id);
      // Section repliée (retour de Jules-Antoine, 27/10) : ses leçons à faire sont cachées, leur nombre s'affiche donc à côté du titre.
      const toDo = folded ? items.filter(l => lessonAvailable(l) && !done[l.id]).length : 0;
      const toDoBadge = toDo ? ` <span class="tutorial-section-badge" title="${escapeAttr(tr('tutorialToDoBadge'))}" aria-label="${escapeAttr(tr('tutorialToDoBadge'))}">${toDo}</span>` : '';
      return `<button type="button" class="tutorial-menu-section" data-fold-theme="${th.id}" aria-expanded="${!folded}"><span class="tutorial-menu-section-text"><strong>${escapeHtml(thMain)}${toDoBadge}</strong>${thRest.length ? `<small>${escapeHtml(capitalizeFirst(thRest.join(' : ')))}</small>` : ''}</span><svg class="tutorial-menu-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><div class="tutorial-menu-group"${folded ? ' hidden' : ''}>` + (items.length ? items.map(l => `
      <button class="account-menu-item tutorial-menu-lesson" type="button" data-tutorial="${l.id}" ${(l.soon || !lessonPlayable(l) || (l.needs && !flagOpen(l.needs))) ? 'disabled' : ''}>
        <span class="account-menu-item-label"><span class="tutorial-menu-text"><b>${escapeHtml(tr(l.titleKey))}</b><small>${escapeHtml(!lessonOpenToMe(l) || lessonPlayable(l) || lessonStudioLocked(l) ? tr(l.descKey) : tr('tutoNeedsAccount'))}</small></span></span>
        ${!lessonOpenToMe(l) ? `<span class="nav-badge">${escapeHtml(tr('comingSoonBadge'))}</span>` : lessonStudioLocked(l) ? `<span class="nav-badge">${escapeHtml(tr('tutoStudioOnlyBadge'))}</span>` : !lessonPlayable(l) ? `<span class="nav-badge">${escapeHtml(tr('tutoAccountBadge'))}</span>` : (l.soon || (l.needs && !flagOpen(l.needs))) ? `<span class="nav-badge">${escapeHtml(tr('comingSoonBadge'))}</span>` : (done[l.id] ? tick : (lessonAvailable(l) ? `<span class="tutorial-todo-dot" title="${escapeAttr(tr('tutorialToDoBadge'))}" aria-label="${escapeAttr(tr('tutorialToDoBadge'))}"></span>` : ''))}
      </button>`).join('') : `<div class="tutorial-menu-empty">${escapeHtml(tr('lessonThemeSoon'))}</div>`) + '</div>';
    }).join('')}`;
  syncTutorialBadge();
}
// Une leçon terminée dans un autre onglet (le tutoriel s'ouvre dans une nouvelle fenêtre) ou au retour sur la page : le menu et la pastille suivent.
window.addEventListener('storage', e => { if (e.key === LESSONS_DONE_STORAGE) renderTutorialMenu(); });
window.addEventListener('focus', () => renderTutorialMenu());
function initTutorialMenuUi() {
  const btn = document.getElementById('btnTutorialMenu');
  const dropdown = document.getElementById('tutorialMenuDropdown');
  if (!btn || !dropdown) return;
  const closeMenu = () => { dropdown.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = dropdown.hidden;
    if (willOpen) { renderTutorialMenu(); trackBackstageEvent('tutorial_menu_open'); }
    dropdown.hidden = !willOpen;
    btn.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) document.dispatchEvent(new CustomEvent('lp-header-menu-open', { detail: 'tutorial' }));
  });
  document.addEventListener('lp-header-menu-open', (e) => { if (e.detail !== 'tutorial' && !dropdown.hidden) closeMenu(); });
  document.addEventListener('click', (e) => { if (!dropdown.hidden && !dropdown.contains(e.target) && e.target !== btn) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  dropdown.addEventListener('click', (e) => {
    if (e.target.closest('[data-tuto-feedback]')) { e.stopPropagation(); closeMenu(); if (typeof openFeedbackModal === 'function') openFeedbackModal(); return; }
    const sw = e.target.closest('[data-essentials-switch]');
    if (sw) { e.stopPropagation(); switchEssentialsPath(sw.dataset.essentialsSwitch); if (guide) closeMenu(); return; }
    const fold = e.target.closest('[data-fold-theme]');
    if (fold) {
      // Le menu est redessiné : le bouton cliqué sort alors du DOM et le clic remonté au document paraîtrait « hors menu » (fermeture). On l'arrête ici.
      e.stopPropagation();
      toggleLessonThemeFold(fold.dataset.foldTheme); renderTutorialMenu(); return;
    }
    const item = e.target.closest('[data-tutorial]');
    if (!item || item.disabled) return;
    closeMenu();
    const id = item.dataset.tutorial;
    if (id === 'tour') { startBackstageTour(); return; }
    // Décidé le 20/10 : le tutoriel se joue TOUJOURS en mode sans compte (faux compte local, rien d'enregistré), pour tout le monde,
    // y compris depuis un vrai Backstage : un seul tutoriel à maintenir. On y entre en rechargeant la page avec la leçon demandée.
    const l = LESSONS.find(x => x.id === id);
    // Nouvelle fenêtre (22/10) : le vrai Backstage reste ouvert à côté du tutoriel.
    if (!isTutoMode() && l && !l.soon) { window.open(lessonTutoUrl(l, id), '_blank', 'noopener'); return; }
    startLesson(id, { restart: true });
  });
}
// Première connexion (30/10, retours de bêta : visite passée inaperçue) : une vraie fenêtre propose la visite, au lieu d'une bulle qui part seule.
// ---- Compositeur arrivé par l'invitation à un Projet (12/12, demande de Jules-Antoine) ----
// projet.html l'envoie ici (?welcome=invited) après son choix « Je suis compositeur », avec le Projet en mémoire (lp_invited_project).
// Ordre : questions de profil, puis proposition de la visite générale ; la visite finit sur « Retourner au Projet » ou « Rester »,
// avec l'invitation à s'approprier le Backstage plus tard. Le rappel de l'Accueil (48-accueil.js) ramène au Projet à tout moment.
function invitedProject() { try { const p = JSON.parse(localStorage.getItem('lp_invited_project') || 'null'); return p && p.id ? p : null; } catch (e) { return null; } }
let invitedTourActive = false, invitedQuizPending = false;
function invitedBackUrl() { const p = invitedProject(); return p ? './projet.html?id=' + encodeURIComponent(p.id) + '&lang=' + currentLang() : './projets.html'; }
function invitedOfferStep() {
  const p = invitedProject();
  return { titleKey: 'invitedOfferTitle', textKey: 'invitedOfferText', vars: { title: p ? p.title : '' },
    // Visite proposée seulement si son feu vert est ouvert pour ce compte (aucun contournement par ce parcours).
    choices: (flagOpen('in_app_tour') ? [{ labelKey: 'invitedOfferTour', action: 'invited-tour' }] : []).concat([{ labelKey: 'invitedBack', action: 'invited-back' }]) };
}
function invitedTourEndStep() {
  return { titleKey: 'invitedEndTitle', textKey: 'invitedEndText', choices: [{ labelKey: 'invitedBack', action: 'invited-back' }, { labelKey: 'invitedStay', action: 'invited-stay' }] };
}
function invitedChoice(action) {
  if (action === 'invited-tour' && flagOpen('in_app_tour')) { invitedTourActive = true; setTimeout(startBackstageTour, 300); }
  else if (action === 'invited-back') window.location.href = invitedBackUrl();
}
function invitedAfterClose() {
  if (!invitedQuizPending) return;
  invitedQuizPending = false;
  setTimeout(() => { if (!guide) openGuide('tour', [invitedOfferStep()]); }, 500);
}
// Renvoie vrai si l'accueil de l'invité prend la main (l'offre de visite habituelle n'est alors pas faite).
function startInvitedWelcome() {
  const params = new URLSearchParams(window.location.search);
  if (isTutoMode() || params.get('welcome') !== 'invited' || !invitedProject() || guide || window.__invitedWelcomeStarted) return false;
  window.__invitedWelcomeStarted = true;
  params.delete('welcome');
  try { history.replaceState(null, '', window.location.pathname + (params.toString() ? '?' + params : '') + window.location.hash); } catch (e) { /* adresse inchangée */ }
  (async () => {
    if (profileQuizOpen() && (await loadMyOnboardingProfile()) === null) { invitedQuizPending = true; setTimeout(() => openGuide('tour', [profileQuizStep({ alone: true })]), 700); }
    else setTimeout(() => openGuide('tour', [invitedOfferStep()]), 700);
  })();
  return true;
}
// Une seule fois par navigateur : refuser vaut « déjà proposée » ; le bouton Tutoriel et le menu du compte la relancent ensuite.
let tourOffered = false;
function offerBackstageTour() {
  if (tourOffered) return;
  tourOffered = true;
  trackBackstageEvent('tour_offer_shown');
  setTimeout(async () => {
    const go = await window.LayerPitchNotify.confirm(tr('tourOfferText'), { okLabel: tr('tourOfferStart'), cancelLabel: tr('tourOfferLater') });
    trackBackstageEvent(go ? 'tour_offer_start' : 'tour_offer_later');
    if (go) startBackstageTour(); else tourMarkDone();
  }, 600);
}
// Appelée une fois les feux verts connus (fin de renderAdminOnlyPanels) : montre le menu et lance la visite la toute
// première fois, sans jamais la relancer ensuite.
function syncBackstageTour() {
  const open = flagOpen('in_app_tour');
  const menuItem = document.getElementById('accountMenuTour');
  if (menuItem) menuItem.hidden = !open;
  // Le menu « Tutoriel » et les leçons ont leur propre feu vert : on peut ouvrir la visite sans ouvrir les leçons.
  const lessonsOpen = lessonsAccessOpen();
  const wrap = document.getElementById('tutorialMenuWrap');
  if (wrap) wrap.hidden = !lessonsOpen;
  if (lessonsOpen) renderTutorialMenu();
  const wanted = isTutoMode() ? new URLSearchParams(window.location.search).get('lesson') : null;
  if (wanted && lessonsOpen && !guide && !window.__lessonAutoStarted) { window.__lessonAutoStarted = true; // Le niveau d'accès (admin ou non) se résout en réseau : on attend qu'il soit connu (6 s au plus) avant de lancer la leçon, sinon une leçon réservée aux admins ne démarrait « pas du tout » quand la réponse arrivait après 0,9 s.
    const tryStart = left => { const l = LESSONS.find(x => x.id === wanted); if (!l || lessonPlayable(l) || left <= 0) startLesson(wanted); else setTimeout(() => tryStart(left - 1), 400); };
    setTimeout(() => tryStart(15), 900); return; }
  // Mode tutoriel sans leçon demandée (adresse publique layerpitch-backstage.html?tuto, 27/10) : la visite guidée part directement, à chaque
  // ouverture (le compte fictif repart de zéro), même si le feu vert in_app_tour du faux serveur est fermé ; elle finit sur le double choix.
  if (isTutoMode() && !wanted) { if (!guide && !window.__tutoTourAutoStarted) { window.__tutoTourAutoStarted = true; setTimeout(startBackstageTour, 600); } return; }
  // Accueil ouvert (13/11) : plus de fenêtre ni de bulle à l'arrivée ; la visite et le profil sont rappelés, discrètement, sur l'Accueil (48-accueil.js).
  if (startInvitedWelcome()) { /* compositeur arrivé par un Projet : son propre accueil */ }
  else if (homeOpen()) { /* rappels de l'Accueil */ }
  else if (open && !tourAlreadyDone() && !guide) offerBackstageTour();
  else offerProfileQuizIfNeeded(); // comptes déjà inscrits : les questions de profil seules, une fois (46-questions-de-profil.js)
  if (profileQuizOpen() && myOnboardingProfile === undefined) loadMyOnboardingProfile().then(() => { if (lessonsOpen) renderTutorialMenu(); });
  syncHome();
}
// Accueil tant que la bibliothèque est vide (30/10, retours de bêta : tuto interactif pas vu, pas de morceau prêt pour essayer). Attend un
// chargement réussi pour ne pas clignoter à l'ouverture, jamais en mode tutoriel. « Plus tard » vaut pour ce navigateur.
const WELCOME_DISMISSED_STORAGE = 'layerpitch_welcome_dismissed_v1';
function welcomeDismissed() { try { return localStorage.getItem(WELCOME_DISMISSED_STORAGE) === '1'; } catch (e) { return false; } }
let welcomeShownTracked = false;
function syncBackstageWelcome() {
  const box = document.getElementById('backstageWelcome');
  if (!box) return;
  box.hidden = !(dataLoadOk && !isTutoMode() && library.length === 0 && !welcomeDismissed());
  if (!box.hidden && !welcomeShownTracked) { welcomeShownTracked = true; trackBackstageEvent('welcome_tuto_shown'); }
}
(function wireBackstageWelcome() {
  const start = document.getElementById('btnWelcomeTuto');
  const dismiss = document.getElementById('btnWelcomeDismiss');
  if (start) start.addEventListener('click', () => {
    trackBackstageEvent('welcome_tuto_start');
    window.open(lessonTutoUrl(LESSONS.find(l => l.id === 'static'), 'static'), '_blank', 'noopener');
  });
  if (dismiss) dismiss.addEventListener('click', () => {
    trackBackstageEvent('welcome_tuto_dismiss');
    try { localStorage.setItem(WELCOME_DISMISSED_STORAGE, '1'); } catch (e) { /* stockage indisponible */ }
    document.getElementById('backstageWelcome').hidden = true;
  });
})();
(function wireTourMenu() {
  const item = document.getElementById('accountMenuTour');
  if (item) item.addEventListener('click', () => {
    const dd = document.getElementById('accountMenuDropdown');
    if (dd) dd.hidden = true;
    startBackstageTour();
  });
  initTutorialMenuUi();
})();
// Mode tutoriel (?tuto) : bandeau « rien n'est enregistré » + bouton Quitter (retour au Backstage normal, sans ?tuto).
(function initTutoBanner() {
  if (!isTutoMode()) return;
  const banner = document.getElementById('tutoBanner');
  if (!banner) return;
  banner.hidden = false;
  // « Visualiser le résultat » ouvre la vraie page publique du compte : rien à voir avec le compte fictif.
  const viewBtn = document.getElementById('btnView');
  if (viewBtn) { viewBtn.disabled = true; viewBtn.title = tr('tutoNoPublicLink'); }
  document.getElementById('btnTutoQuit').addEventListener('click', () => { window.location.href = window.location.pathname; });
})();
