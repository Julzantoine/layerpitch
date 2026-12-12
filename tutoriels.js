// tutoriels.js — LayerPitch, page « Tous les tutoriels » (tutoriels.html, 17/11).
// Catalogue public des leçons du mode tutoriel (?tuto). Les leçons elles-mêmes vivent dans src/backstage/43-visite-guidee.js (tableau LESSONS) :
// cette liste n'en garde que ce qu'il faut pour les AFFICHER et les OUVRIR. test_tutoriels_hub.js compare les deux pour qu'elles ne dérivent pas.
// Thèmes ouverts à tous = LESSON_THEMES_OPEN du Backstage ; les autres restent grisés « bientôt » ; les leçons `adminOnly` ne sont pas montrées.
(function () {
  const THEMES = [
    { id: 'engine', titleKey: 'themeEngineTitle', subKey: 'themeEngineSub', open: true },
    { id: 'pitch', titleKey: 'themePitchTitle', subKey: 'themePitchSub', open: true },
    { id: 'preprod', titleKey: 'themePreprodTitle', studioTitleKey: 'themePreprodStudioTitle', subKey: 'themePreprodSub', open: true }, // rouvert le 11/12
    { id: 'basics', titleKey: 'themeBasicsTitle', subKey: 'themeBasicsSub', open: false }, // 12/12 : « Prise en main », leçon admin seulement : section masquée tant qu'elle n'a aucune leçon visible
  ];
  // [id, thème, clé du titre, clé de la description, réservée aux admins]
  const LESSONS = [
    ['static', 'engine', 'lessonStaticTitle', 'lessonStaticDesc'],
    ['embranchement', 'engine', 'lessonEmbrTitle', 'lessonEmbrDesc'],
    ['replace', 'engine', 'lessonReplaceTitle', 'lessonReplaceDesc'],
    ['additive', 'engine', 'lessonAdditiveTitle', 'lessonAdditiveDesc'],
    ['random', 'engine', 'lessonRandomTitle', 'lessonRandomDesc'],
    ['sequential', 'engine', 'lessonSequentialTitle', 'lessonSequentialDesc'],
    ['branching', 'engine', 'lessonBranchingTitle', 'lessonBranchingDesc'],
    ['sfx', 'engine', 'lessonSfxTitle', 'lessonSfxDesc'],
    ['events', 'engine', 'lessonEventsTitle', 'lessonEventsDesc'],
    ['hybrid-seq', 'engine', 'lessonHybridSeqTitle', 'lessonHybridSeqDesc'],
    ['hybrid', 'engine', 'lessonHybridTitle', 'lessonHybridDesc'],
    ['adreel-intro', 'pitch', 'liTitle', 'liDesc'],
    ['adreel', 'pitch', 'laTitle', 'laDesc'],
    ['appearance', 'pitch', 'aprTitle', 'aprDesc'],
    ['share', 'pitch', 'shrTitle', 'shrDesc'],
    ['tracking', 'pitch', 'ltTitle', 'ltDesc'],
    ['pack', 'pitch', 'lpTitle', 'lpDesc'],
    ['live-play', 'pitch', 'lpvTitle', 'lpvDesc', true],
    ['embed', 'pitch', 'leTitle', 'leDesc'],
    ['album', 'pitch', 'albTitle', 'albDesc'],
    ['upload', 'pitch', 'luTitle', 'luDesc'],
    ['pj-create', 'preprod', 'plCreateTitle', 'plCreateDesc'],
    ['pj-chat', 'preprod', 'plChatTitle', 'plChatDesc'],
    ['pj-moodboard', 'preprod', 'plBoardTitle', 'plBoardDesc'],
    ['pj-music', 'preprod', 'plMusicTitle', 'plMusicDesc'],
    ['pj-map-build', 'preprod', 'plMapBuildTitle', 'plMapBuildDesc'],
    ['pj-map-music', 'preprod', 'plMapMusicTitle', 'plMapMusicDesc'],
    ['pj-map-walk', 'preprod', 'plMapWalkTitle', 'plMapWalkDesc'],
    ['versioning', 'preprod', 'lvTitle', 'lvDesc', true],
    ['versioning-adreel', 'preprod', 'lvaTitle', 'lvaDesc', true],
    ['versioning-pas', 'preprod', 'lvpTitle', 'lvpDesc', true],
    ['pj-annotate', 'preprod', 'plAnnTitle', 'plAnnDesc', true],
    // Vitrines réservées aux studios (10/12) : visibles, grisées « Réservé aux studios » pour un compte sans studio (11/12).
    ['pj-vitrine', 'preprod', 'plVitTitle', 'plVitDesc', 'studio'],
    ['pj-vitrine-look', 'preprod', 'plLookTitle', 'plLookDesc', 'studio'],
    ['shortcuts', 'basics', 'lkTitle', 'lkDesc', true],
  ].map(a => ({ id: a[0], theme: a[1], titleKey: a[2], descKey: a[3], adminOnly: a[4] === true, studioOnly: a[4] === 'studio' }));
  const DONE_STORAGE = 'layerpitch_lessons_done_v1'; // même clé que le menu du Backstage : les leçons faites s'y retrouvent cochées

  // Compte avec un studio ? Souvenir écrit par la barre commune et le Backstage (même clé que layerpitch-tuto.js).
  function hasStudio() { try { return localStorage.getItem('lp_has_studio') === '1'; } catch (e) { return false; } }
  // Compte studio sans profil compositeur (12/12) : il n'a que le mode Projet à apprendre. Seul le chapitre « preprod » est montré,
  // titré « Comment travailler avec un compositeur ». Même souvenir que hasStudio (barre commune, page Projet).
  function studioOnly() { try { return localStorage.getItem('lp_studio_only') === '1'; } catch (e) { return false; } }
  function init(opts) {
    const lang = opts.lang, tr = opts.tr, esc = opts.esc, root = opts.root;
    let done = {};
    try { done = JSON.parse(localStorage.getItem(DONE_STORAGE) || '{}') || {}; } catch (e) { done = {}; }
    const url = l => './layerpitch-backstage.html?tuto&lesson=' + encodeURIComponent(l.id) + '&lang=' + lang;
    const fill = (t, n) => t.replace('{n}', n);
    // Sections repliables (<details>), toutes repliées au départ ; l'état n'est pas mémorisé (chaque visite repart repliée).
    root.innerHTML = `<div class="bar"><button type="button" data-all="open">${esc(tr('expandAll'))}</button><button type="button" data-all="close">${esc(tr('collapseAll'))}</button></div>` + THEMES.filter(th => (!studioOnly() || th.id === 'preprod') && LESSONS.some(l => l.theme === th.id && !l.adminOnly)).map(th => {
      const items = LESSONS.filter(l => l.theme === th.id && !l.adminOnly);
      const nDone = th.open ? items.filter(l => done[l.id]).length : 0;
      const parts = [items.length === 1 ? tr('countLesson1') : fill(tr('countLessons'), items.length)];
      if (!th.open) parts.push(tr('soonBadge')); else if (nDone) parts.push(nDone === 1 ? tr('countDone1') : fill(tr('countDone'), nDone));
      const rows = items.length ? items.map(l => {
        const body = `<div class="row-main"><div class="row-title">${esc(tr(l.titleKey))}</div><div class="row-sub">${esc(tr(l.descKey))}</div></div>`;
        if (!th.open) return `<div class="row is-soon">${body}<span class="pill">${esc(tr('soonBadge'))}</span></div>`;
        if (l.studioOnly && !hasStudio()) return `<div class="row is-soon" data-lesson="${esc(l.id)}">${body}<span class="pill">${esc(tr('studioOnlyBadge'))}</span></div>`;
        return `<a class="row" href="${esc(url(l))}" data-lesson="${esc(l.id)}">${body}${done[l.id] ? `<span class="pill">${esc(tr('doneBadge'))}</span><span class="btn">${esc(tr('redo'))}</span>` : `<span class="btn">${esc(tr('start'))}</span>`}</a>`;
      }).join('') : `<p class="hint">${esc(tr('themeSoon'))}</p>`;
      return `<details class="card theme${th.open ? '' : ' is-soon'}" data-theme="${th.id}"><summary><span class="chev" aria-hidden="true"></span><span class="sum-main"><b>${esc(tr(studioOnly() && th.studioTitleKey ? th.studioTitleKey : th.titleKey))}</b><small>${esc(tr(th.subKey))}</small></span><span class="count">${esc(parts.join(' · '))}</span></summary><div class="rows">${rows}</div></details>`;
    }).join('');
    root.querySelectorAll('[data-all]').forEach(b => b.addEventListener('click', () => {
      root.querySelectorAll('details.theme').forEach(d => { d.open = b.dataset.all === 'open'; });
    }));
  }
  window.LayerPitchTutorialsHub = { THEMES, LESSONS, init, studioOnly };
})();
