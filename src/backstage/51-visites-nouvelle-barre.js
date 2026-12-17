/* ---------------- Visites guidées et leçons avec la nouvelle barre (03/12, feu vert « new_nav ») ----------------
 * La nouvelle barre et les pages encadrées déplacent des entrées, en renomment, et n'affichent qu'une rubrique à la fois. Les leçons et visites
 * écrites pour l'ancienne barre ne changent pas : elles sont ADAPTÉES à l'ouverture, seulement quand la nouvelle barre est posée.
 * - texte : la clé suffixée « Nav », si elle existe, remplace la clé d'origine ;
 * - étapes : section de la barre dépliée, onglets des pages encadrées ouverts par un geste demandé, étapes sans objet retirées ;
 * - visite générale : son propre parcours, dans l'ordre de la nouvelle barre.
 * « function » partout : 43-visite-guidee.js les appelle avant que ce fichier soit lu. */
function guideTr(key, vars) {
  const nav = typeof newNav !== 'undefined' && newNav && key + 'Nav';
  return nav && tr(nav) !== nav ? tr(nav, vars) : tr(key, vars);
}

// Cible dans une section repliée de la barre : on la déplie (sans enregistrer, le choix de la personne reste).
// Cible dans le cadre « AdReel en édition » : on ouvre la page AdReels (le cadre n'existe à l'écran que là). Cible dans « ••• » : menu ouvert.
function navRevealStep(step) {
  const enter = step.enter;
  return Object.assign({}, step, { enter: c => {
    if (enter) enter(c);
    delete document.body.dataset.lpGuideMore;
    if (!newNav || !step.selector) return;
    const el = typeof step.selector === 'function' ? step.selector() : document.querySelector(step.selector);
    if (!el || !el.closest) return;
    const sec = el.closest('.nn-section');
    if (sec) navSetSectionOpen(sec.dataset.navSection, true);
    if (el.closest('.nn-adreel-head, .nn-adreel-tabs') && !newNav.head.classList.contains('nn-open')) openTab('content');
    if (el.closest('.nn-more-pop')) document.body.dataset.lpGuideMore = '1';
  } });
}

// Album : rubrique où se trouve chaque cible de la leçon (les onglets d'ALBUM_TABS).
const NAV_ALBUM_TARGETS = [
  [/data-ae-field="(title|presentationFr)"|data-ae-cover/, 'presentation'],
  [/data-ae-addtrack|data-ae-trk|data-ae-record|data-ae-auto|data-role="auto|lpvt|data-tl/, 'tracks'],
  [/data-ae-listen|data-ae-free/, 'listen'],
  [/data-ae-rights/, 'rights'],
  [/data-ae-field="priceInput"|data-ae-buyable/, 'sell'],
];
const NAV_ALBUM_TAB_KEYS = { presentation: 'Pres', tracks: 'Tracks', listen: 'Listen', rights: 'Rights', sell: 'Sell' };
function navAlbumTabSteps(steps) {
  const out = [];
  let current = 'presentation'; // un album neuf s'ouvre sur la Présentation
  steps.forEach(step => {
    const src = String(step.selector || '');
    const hit = NAV_ALBUM_TARGETS.find(([re]) => re.test(src));
    // L'enregistrement est présent sur toutes les rubriques : il ne change pas d'onglet.
    if (hit && src.includes('#albumsContainer') && hit[1] !== current) {
      const tab = hit[1];
      current = tab;
      out.push({ selector: '#albumsContainer [data-action="select-album-entry"][data-entry="' + tab + '"]',
        titleKey: 'lnAlb' + NAV_ALBUM_TAB_KEYS[tab] + 'Title', textKey: 'lnAlb' + NAV_ALBUM_TAB_KEYS[tab] + 'Text', skip: step.skip,
        done: () => !!document.querySelector('#albumsContainer [data-action="select-album-entry"][data-entry="' + tab + '"].active') });
    }
    out.push(step);
  });
  return out;
}

// Vidéo : dans la nouvelle barre, « Montage et versioning » ouvre directement l'atelier (une étape au lieu de deux).
const NAV_MONTAGE_LESSONS = ['versioning', 'versioning-pas'];
function navLessonSteps(steps, lessonId) {
  let out = steps;
  if (NAV_MONTAGE_LESSONS.includes(lessonId)) {
    out = out.filter(s => s.selector !== '#videoAtelierSoloItem').map(s => s.selector !== '.nav-item[data-tab="videoLibrary"]' ? s
      : { selector: '#navItemMontage', titleKey: 'lnMontageTitle', textKey: 'lnMontageText', done: () => !!document.querySelector('#panelVideoLibrary .video-subpanel[data-video-subpanel="capture"].active') });
  }
  // « Packs » encadrée : le lien et le code d'intégration sont en haut de la page, plus dans « Diffusion ».
  if (lessonId === 'embed') out = out.filter(s => s.titleKey !== 'leDistTitle');
  if (lessonId === 'album') out = navAlbumTabSteps(out);
  return out;
}

function navAdaptSteps(kind, steps, lessonId) {
  if (!newNav) return steps;
  return (kind === 'lesson' ? navLessonSteps(steps, lessonId) : steps).map(navRevealStep);
}

// Visite générale, dans l'ordre de la nouvelle barre. Les étapes communes avec l'ancienne sont reprises telles quelles (mêmes textes).
function navTourSteps() {
  const old = key => TOUR_STEPS.find(s => s.titleKey === key);
  const sec = (key, name) => ({ selector: '.nn-section[data-nav-section="' + key + '"]', titleKey: 'tourSec' + name + 'Title', textKey: 'tourSec' + name + 'Text', enter: () => navSetSectionOpen(key, true) });
  const onAdreel = step => Object.assign({}, step, { enter: () => openTab('content') });
  return [
    ...TOUR_STEPS.filter(s => s.intro || s.titleKey === 'tourWelcomeTitle' || s.home),
    { selector: '.lp-help-btn', titleKey: 'tourHelpBtnTitle', textKey: 'tourHelpBtnText' },
    sec('resources', 'Resources'),
    old('tourLibraryTitle'), old('tourSfxTitle'),
    Object.assign({}, old('tourVideoTitle'), { selector: '#navItemVideoLibrary' }),
    sec('creations', 'Creations'),
    { selector: '#navItemAdreels', titleKey: 'tourAdreelsNavTitle', textKey: 'tourAdreelsNavText' },
    onAdreel(old('tourAdreelTitle')), onAdreel(old('tourContentTitle')), onAdreel(old('tourAppearanceTitle')), onAdreel(old('tourManageTitle')),
    old('tourPacksTitle'), old('tourAlbumsTitle'), // Collections sortie de la barre (16/12)
    { selector: '#navItemMontage', titleKey: 'tourMontageTitle', textKey: 'tourMontageText', hideIf: () => document.getElementById('navItemMontage').disabled },
    sec('common', 'Common'),
    sec('audience', 'Audience'),
    { selector: '.nav-item[data-tab="sends"]', titleKey: 'tourSendsTitle', textKey: 'tourSendsText', enter: () => navSetSectionOpen('audience', true) },
    // Épingles : jamais dans le tutoriel (réglage d'un vrai compte), l'étape disparaît alors d'elle-même.
    { selector: '.nn-root', titleKey: 'tourPinsTitle', textKey: 'tourPinsText', hideIf: () => !navPinsOpen() },
    old('tourPreviewTitle'), old('tourPublishTitle'), old('tourTutorialTitle'), old('tourAccountTitle'),
  ];
}
// Zones présentes à l'écran PENDANT la visite : sections dépliées ; le cadre AdReels compte même fermé (l'étape ouvre sa page).
function navTourVisible(steps) {
  if (newNav) Object.keys(newNav.sections).forEach(k => navSetSectionOpen(k, true));
  const present = el => !!el && (!!el.closest('.nn-adreel-head, .nn-adreel-tabs') || tourTargetVisible(el));
  return steps.filter(s => s.home ? homeOpen() && (!s.selector || document.querySelector(s.selector)) : (!s.selector || (present(document.querySelector(s.selector)) && !(s.hideIf && s.hideIf()))));
}
