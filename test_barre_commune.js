// Nouvelle barre des pages communes (étape 3, feu vert « new_nav ») : rien ne change sans le feu vert ; avec lui, la barre du
// Backstage (Ressources / Créations / Commun / …) et le sélecteur Compositeur / Studio ; « Ancienne barre » retirée le 16/12.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const wait = () => new Promise(r => setTimeout(r, 30));

async function open({ flags, composer = true, studio = true, active = 'projects', url = 'https://example.invalid/projets.html', store = {}, header = null }) {
  const dom = new JSDOM('<!doctype html><body><div class="page">contenu</div></body>', { url, runScripts: 'outside-only' });
  const w = dom.window;
  Object.keys(store).forEach(k => w.localStorage.setItem(k, store[k]));
  w.eval(read('layerpitch-i18n.js'));
  const query = () => { const q = { select: () => q, order: () => q, limit: () => q, maybeSingle: () => q, then: r => r({ data: [] }) }; return q; };
  w.LayerPitchSupabaseClient = { getClient: () => ({ from: query, rpc: async name => name === 'my_feature_flags' ? { data: flags.map(key => ({ key, allowed: true })) } : name === 'is_admin' ? { data: false } : { data: [] } }) };
  w.LayerPitchAuth = {
    getSession: async () => ({ session: { user: { id: 'u' } } }), getMyComposerId: async () => ({ composerId: composer ? 'c' : null }),
    getMyStudioId: async () => ({ studioId: studio ? 's' : null }), getAdminPreview: async () => null,
  };
  w.eval(read('layerpitch-shell.js'));
  await w.LayerPitchShell.mount({ active, crumbs: [{ label: 'x' }], header });
  await wait();
  const nav = w.document.querySelector('.lp-nav');
  const links = () => [...nav.querySelectorAll('a.lp-item')].map(a => a.getAttribute('href'));
  const groups = () => [...nav.querySelectorAll('.lp-group')].map(g => g.dataset.section);
  return { w, nav, links, groups };
}

(async () => {
  const all = ['new_nav', 'studio_space', 'studio_home', 'projects', 'shop', 'sell_albums', 'video_upload', 'home_dashboard'];
  let p = await open({ flags: all.filter(f => f !== 'new_nav') });
  check('sans le feu vert : ancienne barre, ni sélecteur ni bouton', !p.nav.querySelector('.lp-space, .lp-group, #lpNavSwitch') && !!p.nav.querySelector('.lp-nav-section'));

  p = await open({ flags: all });
  check('sections compositeur', p.groups().join() === 'resources,creations,common,audience');
  check('sélecteur : Compositeur allumé', p.nav.querySelector('.lp-space-tab[aria-current="true"]').dataset.space === 'composer');
  check('les entrées mènent au bon onglet du Backstage', p.links().includes('layerpitch-backstage.html?tab=packs') && p.links().includes('layerpitch-backstage.html?tab=videoLibrary&sub=capture'));
  check('Projets allumé', p.nav.querySelector('a[aria-current="page"]').getAttribute('href') === 'projets.html');
  p.nav.querySelector('[data-section="resources"] .lp-group-title').click();
  check('une section se replie et le choix est retenu', p.nav.querySelector('[data-section="resources"]').classList.contains('lp-closed') && p.w.localStorage.getItem('layerpitch_nav_closed') === '["resources"]');
  check('« Ancienne barre » retirée (16/12) : plus de bouton', !p.nav.querySelector('#lpNavSwitch'));
  p = await open({ flags: all, store: { layerpitch_nav_choice: 'old' } });
  check('un ancien choix « ancienne barre » est ignoré', !!p.nav.querySelector('.lp-group'));

  // Lot 2 du 16/12 (retour bêta) : barre compositeur sans Invitations, Collections, Boutique, Mes Adaptive OST ni Tarifs.
  const hrefs = p.links();
  check('compositeur : ni Invitations, ni Boutique, ni Mes Adaptive OST, ni Tarifs', !hrefs.some(h => /invitation\.html|shop\.html|mes-albums\.html|tarifs\.html/.test(h)));
  check('compositeur : Collections de retour dans Créations (18/12)', hrefs.includes('layerpitch-backstage.html?tab=collections'));
  check('compositeur : Adaptive OST cliquable quand la vente est ouverte', hrefs.includes('layerpitch-backstage.html?tab=albums') && p.nav.textContent.includes('Adaptive OST'));
  p = await open({ flags: all, header: 'shell.item_projects' });
  check('menu du compte (roue) : plus de Boutique ni de Mes Adaptive OST (destinées à la colonne de gauche, 19/12)', !p.w.document.getElementById('lpGearExtra') && ![...p.w.document.querySelectorAll('#lpGearPop a')].some(a => /shop\.html|mes-albums\.html/.test(a.getAttribute('href'))));
  p = await open({ flags: all.filter(f => f !== 'sell_albums') });
  const grey = () => [...p.nav.querySelectorAll('.lp-disabled')].map(e => e.textContent);
  check('vente fermée : Adaptive OST et Ventes grisées « Bientôt »', grey().some(t => t.startsWith('Adaptive OST')) && grey().some(t => t.startsWith('Ventes')) && !p.links().includes('layerpitch-backstage.html?tab=albums'));

  p = await open({ flags: all, active: 'studio.home', url: 'https://example.invalid/studio.html?tab=home' });
  check('page studio : Accueil, Projets, une section « Bientôt »', p.groups().join() === 'studioSoon' && p.links().slice(0, 2).join() === 'studio.html?tab=home,projets.html');
  const studioLinks = p.links();
  check('page studio : rien de caché ne s’affiche (Vidéos, Musique, Équipe, Packs custom, Invitations, Mes Adaptive OST, Tarifs)', !studioLinks.some(h => /tab=video|tab=team|tab=custom|invitation\.html|mes-albums|tarifs\.html/.test(h)));
  check('page studio : Boutique ouverte cliquable, section « Bientôt » avec Adaptive OST et Mes achats grisés selon leurs feux verts', studioLinks.includes('shop.html') && studioLinks.includes('studio.html?tab=albums'));
  p = await open({ flags: ['new_nav', 'studio_space', 'studio_home', 'projects'], composer: false, active: 'studio.plan', url: 'https://example.invalid/studio.html?tab=plan' });
  check('studio seul : Adaptive OST, Boutique, Mes achats grisés', p.nav.querySelectorAll('[data-section="studioSoon"] .lp-disabled').length === 3);
  check('studio seul : en bas Tutoriels, Faire un retour (formulaire), Compte avec Mon palier allumé', p.nav.querySelector('.lp-foot-links a[data-action="feedback"]') && [...p.nav.querySelectorAll('.lp-foot-links a.lp-item')].map(a => a.getAttribute('href')).join() === 'tutoriels.html,#feedback,mon-compte.html,mon-compte.html?section=profile,studio.html?tab=plan,mon-compte.html?section=billing,mon-compte.html?section=documents' && p.nav.querySelector('a[aria-current="page"]').getAttribute('href') === 'studio.html?tab=plan');
  p.w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; // jsdom n'a pas showModal
  p.nav.querySelector('a[data-action="feedback"]').click();
  check('studio seul : « Faire un retour » ouvre le formulaire', !!p.w.document.getElementById('lpFeedback'));

  p = await open({ flags: all, active: 'studio.team', url: 'https://example.invalid/studio.html?tab=team' });
  check('page studio : Studio allumé, aucun lien Backstage hors sélecteur et retour', p.nav.querySelector('.lp-space-tab[aria-current="true"]').dataset.space === 'studio' && !p.links().some(h => h.includes('?tab=packs')));

  p = await open({ flags: all, store: { layerpitch_nav_space: 'studio' } });
  check('page commune : garde le dernier espace choisi', p.groups().join() === 'studioSoon');
  p = await open({ flags: all, studio: false });
  check('compte sans studio : pas de sélecteur', !p.nav.querySelector('.lp-space'));
  p = await open({ flags: all.filter(f => f !== 'video_upload') });
  check('vidéo fermée : entrées grisées « Bientôt », sans lien', p.nav.querySelectorAll('.lp-disabled').length === 2);

  const bs = read('layerpitch-backstage.html');
  check('Backstage : sélecteur et ouverture par l’adresse', bs.includes('nn-space') && bs.includes('openFromAddress'));
  const I = {}; new Function('window', read('layerpitch-i18n.js'))(I);
  const keys = [...new Set(read('layerpitch-shell.js').match(/new_[a-zA-Z]+/g))].filter(k => k !== 'new_nav');
  for (const lang of ['fr', 'en']) {
    const missing = keys.filter(k => !I.LAYERPITCH_I18N[lang].shell[k]);
    check(lang + ' : textes de la barre présents' + (missing.length ? ' — manquent ' + missing.join() : ''), !missing.length);
  }
  if (failures) { console.log(`\n${failures} échec(s)`); process.exit(1); }
  console.log('\nTout est OK');
  process.exit(0);
})();
