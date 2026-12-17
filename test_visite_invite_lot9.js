// Lot 9 des retours d'Alexandre (18/12) : visite guidée d'un invité, dans le projet de démo, en deux parcours (compositeur invité par un
// studio, studio invité par un compositeur). Réservée à l'admin tant que le feu vert commun n'est pas ouvert.
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');

const dom = new JSDOM('<div id="content"></div>', { url: 'https://beta.layerpitch.com/projet.html?tuto&lesson=pj-visite-comp&lang=fr', runScripts: 'outside-only' });
const w = dom.window;
w.eval(read('layerpitch-i18n.js'));
let host = null;
w.LayerPitchGuide = { create: h => { host = h; return { open() {}, close() {}, root: null }; } };
w.eval(read('projet-lecons.js'));
w.localStorage.setItem('lp_visit_ctx', JSON.stringify({ project: 'Kou de Maître', name: 'Camille', from: 'p1' }));
const L = w.LayerPitchProjetLessons.init({ lang: 'fr', S: {}, $: () => null, demo: false });
const I = w.LAYERPITCH_I18N;

// ---- textes : présents en français et en anglais, et les retraits demandés ----
const keys = Object.keys(I.fr.projects).filter(k => /^vi[A-Z]/.test(k));
check('les clés de la visite existent (>= 60)', keys.length >= 60);
check('chaque clé de la visite existe aussi en anglais', keys.every(k => typeof I.en.projects[k] === 'string' && I.en.projects[k].length > 0));
const allFr = JSON.stringify(I.fr), allEn = JSON.stringify(I.en);
check('« tu peux bouger cette fenêtre » retiré (FR et EN)', !/lessonMoveNote/.test(allFr + allEn) && !/tu peux bouger cette fenêtre/.test(allFr));
check('« ou offerts à l\'équipe » retiré', !/offerts à l’équipe/.test(allFr) && !/offered to the team/.test(allEn));
check('« Accès égal pour tous » retiré', !/Accès égal pour tous/.test(allFr) && !/Equal access for everyone/.test(allEn));
check('« façon SoundCloud » retiré des textes d\'onglet', !/notes horodatées façon SoundCloud/.test(allFr) && !/SoundCloud-style/.test(allEn));
check('« (toi) » n\'est plus accolé aux membres', !/tr\('you'\)/.test(read('projet.html')));
check('le guide n\'affiche plus la ligne « tu peux bouger »', !/lessonMoveNote/.test(read('layerpitch-guide.js')));
check('texte de la vitrine validé repris tel quel (studio)', I.fr.projects.viSVitText.startsWith('C’est comme une page web que tu crées spécialement pour le jeu.') && /plusieurs vitrines/.test(I.fr.projects.viSVitText));
check('texte des vidéos validé repris (compositeur)', /plusieurs musiques sur la même vidéo, et il passera de l’une à l’autre pour comparer/.test(I.fr.projects.viCVideoText) && /commenter un instant précis/.test(I.fr.projects.viCVideoText));
check('carte : formulation neutre (qui la remplit)', /Le studio ou toi pouvez la remplir/.test(I.fr.projects.viCMapText) && /Toi ou ton compositeur pouvez la remplir/.test(I.fr.projects.viSMapText));
check('la validation des assets n\'est pas dans la visite', !/valid(er|ation) (des|chaque) (assets|son)/i.test(JSON.stringify(keys.map(k => I.fr.projects[k]))));

// ---- parcours ----
const comp = L.lessons['pj-visite-comp'](), studio = L.lessons['pj-visite-studio']();
const flow = steps => steps.map(s => s.titleKey.replace(/^vi[CS]?/, '').replace(/Title$/, ''));
check('compositeur : accueil + 6 étapes + fin = 8', comp.length === 8);
check('compositeur : ordre Moodboard, Notes, Carte, Musique, Vidéos, Vitrine', flow(comp).join() === 'Welcome,Board,Notes,Map,Music,Video,Vit,End');
check('studio : accueil + 5 étapes + fin = 7', studio.length === 7);
check('studio : ordre Moodboard, Vidéos, Musique, Carte, Vitrine', flow(studio).join() === 'Welcome,Board,Video,Music,Map,Vit,End');
const need = steps => steps.every(s => I.fr.projects[s.titleKey] && I.fr.projects[s.textKey] && (!s.tryKey || I.fr.projects[s.tryKey]));
check('toutes les étapes ont titre, texte et « à essayer » en français', need(comp) && need(studio));
check('une vignette explicative à chaque étape (titre + texte)', [...comp, ...studio].every(s => s.titleKey && s.textKey));
check('le nom du Projet et le prénom arrivent dans les textes', comp[0].textVars.project === 'Kou de Maître' && comp[0].textVars.name === ', Camille');
check('fin : « Aller sur <Projet> » et « Rester dans la démo »', comp[7].choices.length === 2 && comp[7].choices[0].action === 'visitBack' && comp[7].choices[0].labelVars.project === 'Kou de Maître' && comp[7].choices[1].action === 'visitStay');
check('liens de tutoriel sur Musique et Vidéos (compositeur)', comp[4].tuto && comp[5].tuto);

// ---- frise : n'affiche que les étapes de la personne, dans son ordre ----
const friseOf = step => { const d = new w.DOMParser().parseFromString(host.cardTop(step), 'text/html'); return [...d.querySelectorAll('span')].map(s => s.className + ':' + s.textContent); };
const f = friseOf(comp[3]); // Carte = 3e
check('frise compositeur : 6 étapes', f.length === 6);
check('frise compositeur : la 3e est en cours, les 2 premières faites', f[0].startsWith('done') && f[1].startsWith('done') && f[2].startsWith('now') && f[3].startsWith(':'));
const g = friseOf(studio[2]);
check('frise studio : 5 étapes, sans « Valider »', g.length === 5 && !g.join().includes('Valider'));
check('frise studio : Vidéos = 2e, en cours', g[1].startsWith('now:Comparer'));
check('l\'accueil n\'a aucune étape faite', friseOf(comp[0]).every(x => x.startsWith(':')));
check('« À essayer » et lien de tutoriel dans la bulle', /À essayer/.test(host.cardExtras(comp[1])) && /tutoriels\.html/.test(host.cardExtras(comp[4])));

// ---- accès : bac à sable réservé à l'admin, entrée proposée (pas imposée) ----
const tuto = read('layerpitch-tuto.js'), proj = read('projet.html');
check('leçons de la visite réservées aux admins (layerpitch-tuto.js)', /ADMIN_ONLY_LESSONS = \[[^\]]*'pj-visite-comp'[^\]]*'pj-visite-studio'/.test(tuto));
check('lot 9 : S.lot9 = admin seulement, jamais en démo ni en tutoriel', /S\.lot9 = !DEMO && !TUTO && !!S\.platformAdmin/.test(proj));
check('l\'entrée « Plus tard » existe et ne perd rien', /viEntryLater/.test(proj) && /visitEntryLater/.test(proj));
check('parcours choisi d\'après le type de Projet', /ownerKind === 'studio' \? 'comp' : 'studio'/.test(proj));
check('sans feu vert ouvert, l\'ancienne visite reste en place pour les invités', /else if \(S\.isGuest && !S\.needsWelcome\) maybeGuestTour\(\)/.test(proj));
check('bouton « projet de démo » dans le bandeau', /viBannerDemo/.test(proj));

if (failures) { console.log('\n' + failures + ' échec(s)'); process.exit(1); }
console.log('\nTout est bon.');
