// Compositeur arrivé par l'invitation à un Projet (12/12) : projet.html l'envoie au Backstage (?welcome=invited). Questions de profil,
// puis proposition de la visite générale (qui commence par « à quoi sert LayerPitch »), qui finit sur « Retourner au Projet » ou
// « Rester dans le Backstage ». Le vrai Backstage dans jsdom ; le serveur est simulé.
const { loadBackstage } = require('./scripts/test-harness.js');

(async () => {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-notify.js', 'layerpitch-help.js', 'player.js'], url: 'http://localhost/test_backstage.html?welcome=invited' });
  const w = dom.window, doc = w.document, ev = code => w.eval(code);
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const settle = ms => new Promise(r => setTimeout(r, ms || 20));
  let stored = null;
  w.LayerPitchSupabaseClient = { getClient: () => ({
    from: () => ({ select: () => ({ maybeSingle: async () => ({ data: { onboarding_profile: stored }, error: null }) }) }),
    rpc: async (name, params) => { if (name === 'set_my_onboarding_profile') { stored = Object.assign({}, params.p); return { data: stored, error: null }; } return { data: null, error: null }; },
  }) };
  ev("currentUserIsAdmin = false; myFlags = new Proxy({}, { get: (t, k) => k !== 'home_dashboard' }); myEntitlements = new Proxy({}, { get: () => ({ allowed: true, level: 'saved', amount: null }) });");
  ev("window.open = () => null;");
  const card = () => doc.querySelector('.tour-card');

  check('sans Projet en mémoire : rien de spécial', ev('startInvitedWelcome()') === false);
  w.localStorage.setItem('lp_invited_project', JSON.stringify({ id: 'p-123', title: 'Kou de Maître' }));
  check('Projet en mémoire + ?welcome=invited : l’accueil de l’invité prend la main', ev('startInvitedWelcome()') === true);
  check('… une seule fois, et l’adresse perd ?welcome', ev('startInvitedWelcome()') === false && !/welcome=/.test(w.location.search));
  await settle(900);
  check('1. les questions de profil d’abord', ev('!!guide && guide.steps.length === 1 && !!guide.steps[0].profileQuiz'));
  ev('closeBackstageTour()'); await settle(700);
  check('2. puis la proposition de visite, avec le nom du Projet', ev('!!guide') && /Kou de Maître/.test(card().textContent) && !!card().querySelector('[data-action="invited-tour"]') && !!card().querySelector('[data-action="invited-back"]'));
  card().querySelector('[data-action="invited-tour"]').click(); await settle(500);
  const keys = ev('guide ? guide.steps.map(s => s.titleKey) : []');
  check('3. la visite commence par « à quoi sert LayerPitch » (trois bulles)', keys[0] === 'tourPitchLibraryTitle' && keys[1] === 'tourPitchProjectTitle' && keys[2] === 'tourPitchOneTitle');
  const last = ev('guide.steps[guide.steps.length - 1]');
  check('4. elle finit sur « Retourner au Projet » / « Rester dans le Backstage »', last.titleKey === 'invitedEndTitle' && last.choices.map(c => c.action).join() === 'invited-back,invited-stay');
  check('le retour mène au Projet', /^\.\/projet\.html\?id=p-123&lang=/.test(ev('invitedBackUrl()')));
  check('textes FR : titre de la 3ᵉ bulle', ev("tr('tourPitchOneTitle')") === 'Avec LayerPitch : un lien par projet, un seul lieu du pitch à l’OST');
  ev('closeBackstageTour()'); await settle();
  ev('invitedTourActive = false');
  check('visite ordinaire (sans invitation en cours) : aussi les trois bulles d’introduction, fin habituelle', (() => { ev('startBackstageTour()'); const k = ev('guide ? guide.steps.map(s => s.titleKey) : []'); const l = ev('guide ? guide.steps[guide.steps.length - 1].titleKey : ""'); ev('closeBackstageTour()'); return k[0] === 'tourPitchLibraryTitle' && l !== 'invitedEndTitle'; })());

  ev("myFlags = new Proxy({}, { get: (t, k) => k !== 'home_dashboard' && k !== 'in_app_tour' })");
  check('feu vert in_app_tour fermé : seulement « Retourner au Projet », pas de visite', (() => { const st = ev('invitedOfferStep()'); return st.choices.map(c => c.action).join() === 'invited-back'; })());
  ev("invitedChoice('invited-tour')");
  check('… et le choix « visite » ne lance rien', ev('invitedTourActive') === false);

  if (failures) { console.log(`\n${failures} échec(s)`); process.exit(1); }
  console.log('\nTout est OK');
  process.exit(0);
})().catch(e => { console.log('FAIL - erreur inattendue : ' + (e && e.stack || e)); process.exit(1); });
