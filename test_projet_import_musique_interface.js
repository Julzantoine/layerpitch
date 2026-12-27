// Onglet Musique — « Ajouter de la musique » (12/12, feu vert project_music_import) : interface de projet.html. Caché feu vert
// fermé ; import d'un AdReel (sa liste + ses blocs Morceaux, seulement mes morceaux, sans doublon) ; import d'un pack (liste
// donnée par le serveur) ; cases à cocher parmi mes morceaux pas encore dans le Projet ; bilan affiché.
// 15/12 : un admin voit désormais la page en 4 blocs (test_projet_musique_blocs.js) ; ici, l'ancienne page, celle des autres comptes.
// La page tourne dans jsdom avec une fausse couche d'accès (LayerPitchProjects) qui garde l'état en mémoire.
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const html = fs.readFileSync(path.join(__dirname, 'projet.html'), 'utf8');
  const inlineAll = html.match(/<script>\n(const shellTr[\s\S]*?)<\/script>/)[1];
  // Ouvert à tous le 18/12 : l'onglet Musique en 4 blocs remplace l'ancienne page. Ce test garde l'ancienne page (encore servie en démo et tutoriel).
  const inline = inlineAll.replace('if (!DEMO && !TUTO) return renderMusicBlocks(panel);', '').replace('S.lot7 = (!DEMO && !TUTO) || VISITE_LESSON;', 'S.lot7 = false;');
  if (inline === inlineAll) throw new Error('motif introuvable');

  async function boot(open, admin, extra) {
    const dom = new JSDOM('<div id="content"></div><div id="presence"></div>', { url: 'https://beta.layerpitch.com/projet.html?id=p1&lang=fr', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    w.eval(fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf8'));
    w.eval(fs.readFileSync(path.join(__dirname, 'layerpitch-appearance.js'), 'utf8'));
    const db = { n: 0, assets: [{ id: 'a0', kind: 'track', origin: 'layerpitch', title: 'Déjà là', trackId: 't1', notes: 0, pinned: false }] };
    const calls = [], toasts = [];
    const ok = data => Promise.resolve({ data, error: null });
    const P = {
      PRIVATE: '__me',
      get: () => ok({ id: 'p1', title: 'Hollow Manor', description: '', role: 'admin', archived: false, ownerKind: 'studio',
        members: [{ id: 'mb1', profileId: 'u1', email: 'me@x.test', status: 'active', source: 'owner', role: 'admin', me: true }] }),
      content: () => ok({ assets: db.assets.map(a => Object.assign({}, a)), moodboard: [], packs: [], albums: [] }),
      appearance: () => ok({}), preview: () => ok({}), snapshots: () => ok([]), activity: () => ok([]), vitrines: () => ok([]),
      demoStatus: () => ok({ eligible: false }), markRead: () => ok(null), markSeen: () => ok(null), annotations: () => ok([]),
      messages: () => ok([]), fileUrl: () => ok('https://example.test/x.png'),
      sections: () => ok({ sections: [], links: [] }), sectionPins: () => ok([]), sectionChatState: () => ok([]), listMaps: () => ok([]),
      tasks: () => ok([]),
      musicImportOpen: () => Promise.resolve(open),
      importablePacks: () => { calls.push(['importablePacks']); return ok([{ id: 'pk9', title: 'Pack acheté', source: 'bought', trackIds: ['x1', 'x2', 't1'] }]); },
      addAsset: (pid, p, pin) => {
        calls.push(['add', p.trackId, pin]);
        if (p.trackId === 'x2') return Promise.resolve({ data: null, error: 'Refusé pour le test' });
        const ex = db.assets.find(a => a.trackId === p.trackId);
        if (ex) return ok({ id: ex.id, existed: true });
        const id = 'a' + (++db.n); db.assets.push({ id, kind: 'track', origin: 'layerpitch', title: p.trackId, trackId: p.trackId, notes: 0, pinned: false });
        return ok({ id, existed: false });
      },
    };
    w.LayerPitchProjects = P;
    w.LayerPitchAuth = { getSession: () => Promise.resolve({ session: { user: { id: 'u1', email: 'me@x.test' } } }), getMyComposerId: () => Promise.resolve({ composerId: 'c1' }), onAuthStateChange: cb => setTimeout(() => cb('INITIAL_SESSION'), 0) };
    w.LayerPitchNotify = { confirm: () => Promise.resolve(true), error: m => toasts.push(['error', m]), info: m => toasts.push(['info', m]) };
    w.LayerPitchSupabaseClient = { getClient: () => ({ rpc: name => Promise.resolve({ data: name === 'is_admin' ? !!admin : null }), channel: () => ({ on() { return this; }, subscribe() {}, track() {}, presenceState: () => ({}), send() {} }) }) };
    const myTracks = [{ id: 't1', title: 'Déjà là' }, { id: 't2', title: 'Forêt', folderId: 'f1' }, { id: 't3', title: 'Château', folderId: 'f1' },
      { id: 't4', title: 'Boss', folderId: 'f2' }, { id: 't5', title: 'Orphelin', folderId: 'disparu' }, { id: 't6', title: 'Combat', folderId: 'f2' }].concat(extra || []);
    w.LayerPitchTracks = { listTracksByIds: () => Promise.resolve({ tracks: [] }), listTracks: () => Promise.resolve({ tracks: myTracks }),
      listTrackFolders: () => Promise.resolve({ folders: [{ id: 'f2', label: 'Combats' }, { id: 'f1', label: 'Niveaux' }, { id: 'f3', label: 'Vide' }] }) };
    w.LayerPitchPacks = { listPacks: () => Promise.resolve({ packs: [] }) };
    w.LayerPitchAdReels = { listAdReels: () => Promise.resolve({ adReels: [
      { id: 'r1', label: 'Mon AdReel', trackIds: ['t1', 't2', 'autre'], blocks: [{ type: 'tracks', trackIds: ['t3', 't2'] }], profile: {} },
      { id: 'r2', label: 'AdReel sans mes morceaux', trackIds: ['autre'], blocks: [], profile: {} }] }) };
    w.LayerPitchAlbums = { listAlbums: () => Promise.resolve({ albums: [] }) };
    w.LayerPitchShell = { mount() {}, update() {}, tr: k => k };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
    w.HTMLElement.prototype.scrollIntoView = function () {};
    w.eval(inline);
    await wait(150);
    return { w, d: w.document, db, calls, toasts };
  }
  const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const tab = async (c, name) => { click(c.w, c.d.querySelector(`[data-tab="${name}"]`)); await wait(200); };
  const adds = c => c.calls.filter(x => x[0] === 'add').map(x => x[1]);

  // ---- Feu vert fermé
  let c = await boot(false, false);
  await tab(c, 'music');
  check('feu vert fermé : pas de bloc « Ajouter de la musique »', !/Ajouter de la musique/.test(c.d.getElementById('panel').textContent));
  check('feu vert fermé : la liste des packs n\'est pas demandée', !c.calls.some(x => x[0] === 'importablePacks'));

  // ---- Ouvert
  c = await boot(true, false);
  await tab(c, 'music');
  const panel = () => c.d.getElementById('panel');
  check('bloc « Ajouter de la musique » affiché', /Ajouter de la musique/.test(panel().textContent));
  const reelOpts = [...c.d.querySelectorAll('#importReel option')].map(o => o.value);
  check('AdReels proposés : seulement ceux qui ont des morceaux à moi', JSON.stringify(reelOpts) === JSON.stringify(['r1']));
  check('compte de l\'AdReel : liste + blocs, mes morceaux, sans doublon (3)', /\(3 morceau\(x\)\)/.test(c.d.querySelector('#importReel option').textContent));
  check('pack proposé avec sa source', /Pack acheté · acheté/.test(c.d.querySelector('#importPack option').textContent));
  check('cases : mes morceaux pas encore dans le Projet (5)', c.d.querySelectorAll('#addTracksList input[value]').length === 5 && !c.d.querySelector('#addTracksList input[value="t1"]'));
  const folders = () => [...c.d.querySelectorAll('#addTracksList .track-folder')].map(g => g.dataset.folder + ':' + [...g.querySelectorAll('input[value]')].map(i => i.value).join('+'));
  check('rangés par dossier, ordre du Backstage, dossier vide absent, « Sans dossier » à la fin (dossier disparu compris)',
    JSON.stringify(folders()) === JSON.stringify(['f2:t4+t6', 'f1:t2+t3', ':t5']));
  check('nom du dossier et nombre de morceaux affichés', /Combats \(2\)/.test(c.d.querySelector('[data-folder="f2"]').textContent) && /Sans dossier/.test(c.d.querySelector('[data-folder=""]').textContent));

  click(c.w, c.d.getElementById('importReelBtn')); await wait(250);
  check('import AdReel : ses morceaux, dans l\'ordre, sans celui d\'un autre', JSON.stringify(adds(c)) === JSON.stringify(['t1', 't2', 't3']));
  check('import AdReel : rien d\'épinglé au Moodboard', c.calls.filter(x => x[0] === 'add').every(x => x[2] === false));
  check('bilan : 2 ajoutés, 1 déjà là', c.toasts.some(t => t[0] === 'info' && /2 morceau\(x\) ajouté\(s\)/.test(t[1]) && /1 déjà dans le Projet/.test(t[1])));
  check('après import : les cases ne proposent plus Forêt ni Château (dossier Niveaux vidé)', JSON.stringify(folders()) === JSON.stringify(['f2:t4+t6', ':t5']));

  c.calls.length = 0; c.toasts.length = 0;
  click(c.w, c.d.getElementById('importPackBtn')); await wait(250);
  check('import pack : ses morceaux, dans l\'ordre du serveur', JSON.stringify(adds(c)) === JSON.stringify(['x1', 'x2', 't1']));
  check('bilan d\'erreur : refus compté et expliqué', c.toasts.some(t => t[0] === 'error' && /1 refusé\(s\) : Refusé pour le test/.test(t[1]) && /1 morceau\(x\) ajouté\(s\)/.test(t[1])));

  // Cases à cocher
  c.calls.length = 0;
  const box = c.d.getElementById('addTracksBox'); box.open = true;
  const btn = () => c.d.getElementById('addTracksBtn');
  check('bouton Ajouter grisé sans case cochée', btn().disabled);
  const tick = (el, v) => { el.checked = v; el.dispatchEvent(new c.w.Event('change', { bubbles: true })); };
  const fAll = () => c.d.querySelector('[data-folderall="f2"]');
  tick(c.d.querySelector('#addTracksList input[value="t4"]'), true);
  check('une case cochée : « Ajouter 1 morceau(x) »', !btn().disabled && /Ajouter 1 morceau/.test(btn().textContent));
  check('dossier à moitié coché : case indéterminée', fAll().indeterminate && !fAll().checked);
  tick(fAll(), true);
  check('case du dossier : coche tout le dossier', c.d.querySelector('input[value="t6"]').checked && fAll().checked && !fAll().indeterminate && /Ajouter 2 morceau/.test(btn().textContent));
  tick(fAll(), false);
  check('case du dossier : décoche tout le dossier', !c.d.querySelector('input[value="t4"]').checked && btn().disabled);
  const filt = c.d.getElementById('addTracksFilter');
  check('pas de recherche sous 9 morceaux', !filt);
  tick(fAll(), true);
  click(c.w, btn()); await wait(250);
  check('ajout du dossier entier', JSON.stringify(adds(c)) === JSON.stringify(['t4', 't6']));
  check('reste « Sans dossier » seulement', JSON.stringify(folders()) === JSON.stringify([':t5']));

  // Recherche (plus de 8 morceaux) : cache les morceaux et les dossiers sans résultat ; la case du dossier ne coche que les visibles.
  c = await boot(true, false, [1, 2, 3, 4].map(i => ({ id: 'n' + i, title: 'Niveau ' + i, folderId: 'f1' })));
  await tab(c, 'music');
  c.d.getElementById('addTracksBox').open = true;
  const f = c.d.getElementById('addTracksFilter');
  check('recherche affichée au-delà de 8 morceaux', !!f);
  f.value = 'niveau'; f.dispatchEvent(new c.w.Event('input', { bubbles: true }));
  const shown = [...c.d.querySelectorAll('.track-folder:not([hidden]) [data-trackrow]:not([hidden]) input')].map(i => i.value);
  check('recherche : seuls les morceaux trouvés, dossiers vides cachés', JSON.stringify(shown) === JSON.stringify(['n1', 'n2', 'n3', 'n4']) && c.d.querySelector('[data-folder="f2"]').hidden);
  const all1 = c.d.querySelector('[data-folderall="f1"]'); all1.checked = true; all1.dispatchEvent(new c.w.Event('change', { bubbles: true }));
  check('case du dossier pendant une recherche : seulement les morceaux visibles', c.d.querySelector('input[value="n1"]').checked && !c.d.querySelector('input[value="t2"]').checked);

  // Non-admin (invité d'un Projet d'admin) : bloc présent, sans la mention admin
  c = await boot(true, false);
  await tab(c, 'music');
  check('non-admin, feu vert ouvert : bloc présent sans mention admin', /Ajouter de la musique/.test(c.d.getElementById('panel').textContent) && !/en attente de ton feu vert/.test(c.d.getElementById('panel').textContent));

  console.log(failures ? `\n${failures} ÉCHEC(S)` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
