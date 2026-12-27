// Accueil d'une personne invitée sur un Projet (12/12, demande de Jules-Antoine) : le lien d'invitation mène droit au Projet, sans la page
// de bienvenue. Nouveau compte : bandeau « compositeur ou studio ? ». Studio : il reste sur le Projet et en fait la visite (il n'a que le
// mode Projet à apprendre) ; ses tutoriels se limitent au chapitre « Comment travailler avec un compositeur ». Compositeur : accueil complet
// des compositeurs (Backstage), avec un rappel à l'Accueil pour revenir au Projet.
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
let failures = 0;
const check = (l, c) => { console.log((c ? 'OK  ' : 'FAIL') + ' - ' + l); if (!c) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');

// ---- Page Projet : détection, bandeau, choix ----
const pj = read('projet.html');
check('invité = membre invité (ni créateur, ni équipe d’un studio), hors démo et hors tutoriel', /S\.isGuest = !p\.data\.isDemo && !TUTO && !!meRow && meRow\.source === 'guest'/.test(pj));
check('bandeau seulement pour un compte dont l’accueil n’est pas fait', /S\.needsWelcome = !pr\.error && !!pr\.profile && !pr\.profile\.onboardingCompleted/.test(pj) && /\$\{S\.needsWelcome && !bannerClosed\('welcome'\) \? `<div class="demo-banner" data-guest-welcome>/.test(pj));
check('deux boutons : compositeur et studio', /data-guest-as="composer"/.test(pj) && /data-guest-as="studio"/.test(pj));
const choose = pj.slice(pj.indexOf('async function guestWelcomeChoose'), pj.indexOf('async function reloadContent'));
check('choix : profil studio ou compositeur, accueil marqué fait, démo préparée', /ensureMyStudioProfile\(\) : await LayerPitchAuth\.ensureMyComposerProfile\(\)/.test(choose) && /markOnboardingComplete\(\)/.test(choose) && /seed_my_demo_project', \{ p_as_studio: !!asStudio \}/.test(choose));
check('compositeur : envoyé au Backstage avec le Projet à rappeler', /lp_invited_project', JSON\.stringify\(\{ id: projectId, title: S\.project\.title \}\)/.test(choose) && /if \(!asStudio\) \{[\s\S]*layerpitch-backstage\.html/.test(choose));
check('studio : reste sur le Projet, visite lancée tout de suite', /S\.needsWelcome = false;\s*render\(\);\s*maybeGuestTour\(true\);/.test(choose));
check('invité déjà accueilli : visite à la première ouverture de chaque Projet', /if \(S\.isGuest && !S\.needsWelcome\) maybeGuestTour\(\);/.test(pj) && /'layerpitch_guest_tour_seen_v1:' \+ projectId/.test(pj));

// ---- Visite d'un vrai Projet : seuls les onglets présents ----
{
  const dom = new JSDOM(`<body><div class="tabs"><button class="tab" data-tab="board"></button><button class="tab" data-tab="music"></button><button class="tab" data-tab="members"></button></div><div id="panel"></div><div id="chat"></div></body>`, { runScripts: 'outside-only' });
  const w = dom.window;
  let opened = null;
  w.LayerPitchGuide = { create: () => ({ open: (kind, steps) => { opened = { kind, steps }; }, close() {} }) };
  w.LAYERPITCH_I18N = { fr: {}, en: {} };
  w.eval(read('projet-lecons.js'));
  const L = w.LayerPitchProjetLessons.init({ lang: 'fr', S: {}, $: id => w.document.getElementById(id), demo: false, guest: true });
  const ok = L.start('pj-tour');
  const keys = opened ? opened.steps.map(s => s.titleKey) : [];
  check('visite d’invité lancée', ok && !!opened && opened.kind === 'tour');
  check('commence par « Bienvenue dans ce Projet », finit sur les tutoriels', keys[0] === 'stPjGuestTourTitle' && opened.steps[opened.steps.length - 1].textKey === 'stPjGuestEndText' && opened.steps[opened.steps.length - 1].choices[0].action === 'tuto');
  check('onglets présents montrés (tableau, discussion, musique, membres)', ['stPjBoardTitle', 'stPjChatTitle', 'stPjMusicTitle', 'stPjMembersTitle'].every(k => keys.includes(k)));
  check('onglets absents sautés (carte, vidéos, vitrine)', !['stPjMapTitle', 'stPjVideosTitle', 'stPjShowcaseTitle'].some(k => keys.includes(k)));
  check('aucune mention du projet d’exemple', !keys.includes('stPjTourTitle') && !keys.includes('stPjCopyTourTitle'));
  check('onglets pleins : pas de schéma ni de lien vers la démo', !opened.steps.some(st => st.emptyTab));
  // 12/12 : onglet encore vide -> schéma du projet de démo + lien « Voir dans le projet de démo » vers le bon onglet.
  const L2 = w.LayerPitchProjetLessons.init({ lang: 'fr', S: {}, $: id => w.document.getElementById(id), demo: false, guest: true, emptyTabs: () => ({ board: true, music: false }) });
  L2.start('pj-tour');
  const board = opened.steps.find(st => st.titleKey === 'stPjBoardTitle'), music = opened.steps.find(st => st.titleKey === 'stPjMusicTitle');
  check('Moodboard vide : schéma du Moodboard de la démo et lien vers son onglet', board.emptyTab === 'board' && board.preview === 'pj-moodboard');
  check('musique non vide : bulle inchangée', !music.emptyTab && !music.preview);
}

// ---- Page Tutoriels : studio seul = un chapitre, renommé ----
const html = read('tutoriels.html').replace(/<script src="[^"]*"><\/script>/g, '');
function hub(studioOnly) {
  const dom = new JSDOM(html, { url: 'https://x.test/tutoriels.html?lang=fr', runScripts: 'outside-only' });
  const win = dom.window;
  if (studioOnly) win.localStorage.setItem('lp_studio_only', '1');
  win.eval(read('layerpitch-i18n.js')); win.eval(read('tutoriels.js')); win.eval(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  return [...win.document.querySelectorAll('details.theme')].map(d => ({ id: d.dataset.theme, title: d.querySelector('summary b').textContent }));
}
const studio = hub(true), composer = hub(false);
check('studio : seul le chapitre Projet', studio.length === 1 && studio[0].id === 'preprod');
check('studio : titré « Comment travailler avec un compositeur »', studio[0] && studio[0].title === 'Comment travailler avec un compositeur');
check('compositeur : trois chapitres, titre « Comment travailler avec mon studio » inchangé', composer.length === 3 && composer[2].title === 'Comment travailler avec mon studio');
check('souvenir « studio seul » écrit par la barre commune (studio sans profil compositeur)', /localStorage\.setItem\('lp_studio_only', studioId && !composerId \? '1' : '0'\)/.test(read('layerpitch-shell.js')));

// ---- Accueil du Backstage : rappel du Projet ----
const acc = read('src/backstage/48-accueil.js');
check('Accueil : rappel « Ouvrir le Projet » + croix pour l’effacer', /data-home-reminder="invited"/.test(acc) && /projet\.html\?id=\$\{encodeURIComponent\(invited\.id\)\}/.test(acc) && /a === 'invited-dismiss'/.test(acc));

// ---- Textes FR et EN ----
const i18n = read('layerpitch-i18n.js');
check('textes FR et EN présents', ['stPjEmptyNote', 'stPjDemoLink', 'guestWelcomeTitle', 'guestWelcomeText', 'guestWelcomeComposer', 'guestWelcomeStudio', 'stPjGuestTourTitle', 'stPjGuestTourText', 'stPjGuestEndText', 'stPjGuestLearn', 'homeInvitedProject', 'homeInvitedOpen', 'themePreprodStudioTitle']
  .every(k => (i18n.match(new RegExp('^      ' + k + ':', 'gm')) || []).length === 2));

if (failures) { console.log(`\n${failures} échec(s)`); process.exit(1); }
console.log('\nTout est OK');
