// Onglet Musique en 4 blocs déplaçables (15/12, admin d'abord) : Musique du Projet, Sfx du Projet, Références musicales, Albums.
// Admin : la nouvelle page ; non-admin : l'ancienne. Musique et Sfx écoutables et annotables, imports (pack, mes Sfx), références
// (lien de musique seulement), albums (rattacher, créer), ordre des blocs (flèches) retenu pour la personne.
// La page tourne dans jsdom avec une fausse couche d'accès (LayerPitchProjects) qui garde l'état en mémoire.
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const html = fs.readFileSync(path.join(__dirname, 'projet.html'), 'utf8');
  const inline = html.match(/<script>\n(const shellTr[\s\S]*?)<\/script>/)[1];

  async function boot(admin, storage) {
    const dom = new JSDOM('<div id="content"></div><div id="presence"></div>', { url: 'https://beta.layerpitch.com/projet.html?id=p1&lang=fr', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    if (storage) Object.entries(storage).forEach(([k, v]) => w.localStorage.setItem(k, v));
    w.eval(fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf8'));
    w.eval(fs.readFileSync(path.join(__dirname, 'layerpitch-appearance.js'), 'utf8'));
    const db = { n: 0, albums: [], assets: [
      { id: 'a0', kind: 'track', origin: 'layerpitch', title: '', trackTitle: 'Thème principal', trackId: 't1', notes: 2, pinned: false },
      { id: 'a1', kind: 'sfx', origin: 'layerpitch', title: '', sfxTitle: 'Porte qui grince', sfxId: 's1', notes: 0, pinned: false },
      { id: 'a2', kind: 'link', origin: 'external', title: 'Ref : OST Dofus', url: 'https://www.deezer.com/album/1', notes: 0, pinned: true },
      { id: 'a3', kind: 'link', origin: 'external', title: 'Un article', url: 'https://example.com/x', notes: 0, pinned: false }] };
    const calls = [], toasts = [];
    const ok = data => Promise.resolve({ data, error: null });
    w.LayerPitchProjects = {
      PRIVATE: '__me',
      get: () => ok({ id: 'p1', title: 'Hollow Manor', description: '', role: 'admin', archived: false, ownerKind: 'studio',
        members: [{ id: 'mb1', profileId: 'u1', email: 'me@x.test', status: 'active', source: 'owner', role: 'admin', me: true }] }),
      content: () => ok({ assets: db.assets.map(a => Object.assign({}, a)), moodboard: [], packs: [], albums: db.albums.slice() }),
      appearance: () => ok({}), preview: () => ok({}), snapshots: () => ok([]), activity: () => ok([]), vitrines: () => ok([]),
      demoStatus: () => ok({ eligible: false }), markRead: () => ok(null), markSeen: () => ok(null),
      annotations: (pid, type, id) => { calls.push(['annotations', id]); return ok([]); },
      messages: () => ok([]), fileUrl: () => ok('https://example.test/x.png'),
      sections: () => ok({ sections: [], links: [] }), sectionPins: () => ok([]), sectionChatState: () => ok([]), listMaps: () => ok([]),
      tasks: () => ok([]),
      musicImportOpen: () => Promise.resolve(true),
      importablePacks: () => ok([{ id: 'pk9', title: 'Pack du studio', source: 'bought', trackIds: ['x1'], sfxIds: ['s1', 's2'] }]),
      linkAlbum: (pid, albumId, linked) => { calls.push(['linkAlbum', albumId, linked]); if (linked) db.albums.push({ albumId, title: albumId, buyable: false }); return ok(null); },
      addAsset: (pid, p, pin) => {
        calls.push(['add', p.kind, p.trackId || p.sfxId || p.url, pin]);
        const ex = db.assets.find(a => (p.trackId && a.trackId === p.trackId) || (p.sfxId && a.sfxId === p.sfxId) || (p.url && a.url === p.url));
        if (ex) return ok({ id: ex.id, existed: true });
        const id = 'n' + (++db.n); db.assets.push({ id, kind: p.kind, origin: 'layerpitch', title: '', trackId: p.trackId, sfxId: p.sfxId, url: p.url, notes: 0, pinned: false });
        return ok({ id, existed: false });
      },
    };
    w.LayerPitchAuth = { getSession: () => Promise.resolve({ session: { user: { id: 'u1', email: 'me@x.test' } } }), getMyComposerId: () => Promise.resolve({ composerId: 'c1' }), onAuthStateChange: cb => setTimeout(() => cb('INITIAL_SESSION'), 0) };
    w.LayerPitchNotify = { confirm: () => Promise.resolve(true), error: m => toasts.push(['error', m]), info: m => toasts.push(['info', m]) };
    w.LayerPitchSupabaseClient = { getClient: () => ({ rpc: name => Promise.resolve({ data: name === 'is_admin' ? !!admin : null }), channel: () => ({ on() { return this; }, subscribe() {}, track() {}, presenceState: () => ({}), send() {} }) }) };
    w.LayerPitchTracks = { listTracksByIds: () => Promise.resolve({ tracks: [] }), listTracks: () => Promise.resolve({ tracks: [{ id: 't1', title: 'Thème principal' }, { id: 't2', title: 'Forêt' }] }), listTrackFolders: () => Promise.resolve({ folders: [] }) };
    w.LayerPitchSfx = { listSfx: () => Promise.resolve({ sfx: [{ id: 's1', title: 'Porte qui grince' }, { id: 's3', title: 'Pas', folderId: 'sf1' }] }),
      listSfxFolders: () => Promise.resolve({ folders: [{ id: 'sf1', label: 'Bruitages' }] }), listSfxByIds: () => Promise.resolve({ sfx: [] }) };
    w.LayerPitchPacks = { listPacks: () => Promise.resolve({ packs: [] }) };
    w.LayerPitchAdReels = { listAdReels: () => Promise.resolve({ adReels: [] }) };
    w.LayerPitchAlbums = { listAlbums: () => Promise.resolve({ albums: [{ id: 'al1', title: 'Mon OST' }] }),
      upsertAlbum: p => { calls.push(['upsertAlbum', p.title]); return Promise.resolve({ ok: true, data: null }); } };
    w.LayerPitchShell = { mount() {}, update() {}, tr: k => k };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
    w.HTMLElement.prototype.scrollIntoView = function () {};
    const opened = [];
    w.open = () => { const t = { location: { href: '' }, close() { t.closed = true; } }; opened.push(t); return t; };
    w.eval(inline);
    await wait(150);
    return { w, d: w.document, db, calls, toasts, opened };
  }
  const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const tab = async (c, name) => { click(c.w, c.d.querySelector(`[data-tab="${name}"]`)); await wait(250); };
  const order = c => [...c.d.querySelectorAll('[data-mblock]')].map(b => b.dataset.mblock).join(',');
  const block = (c, k) => c.d.querySelector(`[data-mblock="${k}"]`);

  // ---- Non-admin : ouvert à tous le 18/12, mêmes blocs
  let c = await boot(false);
  await tab(c, 'music');
  check('non-admin : blocs déplaçables aussi (ouvert à tous)', !!c.d.querySelector('[data-mblock]'));

  // ---- Admin
  c = await boot(true);
  await tab(c, 'music');
  check('3 blocs (Sfx dans son onglet), ordre par défaut', order(c) === 'music,refs,albums'); // lot 7 bis : le bloc Sfx est devenu l'onglet Sfx
  check('plus de bloc « Packs du Projet »', !/Packs du Projet/.test(c.d.getElementById('panel').textContent));
  check('Musique : le morceau, avec son lecteur et ses notes', /Thème principal/.test(block(c, 'music').textContent) && !!block(c, 'music').querySelector('[data-role="player"]') && /Notes \(2\)/.test(block(c, 'music').textContent));
  check('Sfx : pas dans l\'onglet Musique', !/Porte qui grince/.test(block(c, 'music').textContent) && !block(c, 'sfx'));
  await tab(c, 'sfx');
  check('Sfx : onglet Sfx avec le Sfx et « Écouter »', /Porte qui grince/.test(c.d.getElementById('panel').textContent) && !!c.d.querySelector('[data-sfxplay="s1"]'));
  await tab(c, 'music');
  check('Références : le lien Deezer seulement', /OST Dofus/.test(block(c, 'refs').textContent) && !/Un article/.test(block(c, 'refs').textContent));
  check('Albums : vide, rattacher et créer proposés', /Aucune Adaptive OST/.test(block(c, 'albums').textContent) && !!c.d.getElementById('mbAlbum') && !!c.d.getElementById('mbNewAlbumBtn'));

  // Notes d'un morceau
  click(c.w, block(c, 'music').querySelector('[data-mbnotes="a0"]')); await wait(100);
  check('notes du morceau ouvertes', c.calls.some(x => x[0] === 'annotations' && x[1] === 'a0') && !block(c, 'music').querySelector('[data-asset="a0"] [data-role="notes"]').hidden);

  click(c.w, block(c, 'music').querySelector('[data-mbnotes="a0"]')); await wait(100);
  check('notes repliées au 2e clic', block(c, 'music').querySelector('[data-asset="a0"] [data-role="notes"]').hidden);
  check('règle de style : une zone de notes cachée ne s\'affiche pas', /\.notes\[hidden\] \{ display: none; \}/.test(html));

  // « + Ajouter » : un seul bouton, puis le choix de la source
  const fold = block(c, 'music').querySelector('[data-mbadd="music"]');
  check('Musique : un seul bouton « + Ajouter de la musique », replié', !!fold && !fold.open && /\+ Ajouter de la musique/.test(fold.querySelector('summary').textContent));
  const srcs = [...fold.querySelectorAll('[data-mbsrc]')].map(b => b.dataset.mbsrc);
  check('sources proposées : pack et bibliothèque (pas d\'AdReel avec mes morceaux)', JSON.stringify(srcs) === JSON.stringify(['music:pack', 'music:library']));
  const pane = k => fold.querySelector(`[data-mbpane="music:${k}"]`);
  check('une seule source visible : pack', !pane('pack').hidden && pane('library').hidden);
  click(c.w, fold.querySelector('[data-mbsrc="music:library"]')); await wait(50);
  check('choisir « Depuis ma bibliothèque » : sa liste seule visible', pane('pack').hidden && !pane('library').hidden && fold.querySelector('[data-mbsrc="music:library"]').classList.contains('on'));

  // Ordre : flèches, retenu pour la personne
  click(c.w, block(c, 'albums').querySelector('[data-mbmove="albums"][data-dir="-1"]')); await wait(100);
  check('flèche ↑ : Albums monte d\'un cran', order(c) === 'music,albums,refs');
  check('premier bloc : ↑ grisé', block(c, 'music').querySelector('[data-dir="-1"]').disabled);
  check('ordre retenu dans le navigateur', c.w.localStorage.getItem('layerpitch_project_music_blocks') === JSON.stringify(['music', 'albums', 'refs']));
  const c2 = await boot(true, { layerpitch_project_music_blocks: JSON.stringify(['refs', 'bidon', 'music']) });
  await tab(c2, 'music');
  check('ordre relu ; inconnu ignoré, blocs manquants ajoutés à la fin', order(c2) === 'refs,music,albums');

  // Sfx : import depuis un pack et choix parmi mes Sfx (onglet Sfx)
  await tab(c, 'sfx');
  check('mes Sfx proposés : ceux pas encore dans le Projet', c.d.querySelectorAll('#l7SfxList input[value]').length === 1 && !!c.d.querySelector('#l7SfxList input[value="s3"]'));
  click(c.w, c.d.getElementById('l7SfxPackBtn')); await wait(250);
  await tab(c, 'music');
  check('import des Sfx du pack (s1 déjà là, s2 ajouté), pas épinglés', JSON.stringify(c.calls.filter(x => x[0] === 'add').map(x => x[1] + ':' + x[2] + ':' + x[3])) === JSON.stringify(['sfx:s1:false', 'sfx:s2:false']));
  check('bilan Sfx', c.toasts.some(t => t[0] === 'info' && /1 Sfx ajouté/.test(t[1]) && /1 déjà dans le Projet/.test(t[1])));
  check('import des morceaux d\'un pack acheté proposé (studio)', /Pack du studio · acheté/.test((c.d.querySelector('#mbPack option') || {}).textContent || ''));

  // Références
  c.calls.length = 0;
  c.d.getElementById('mbRefUrl').value = 'https://example.com/pas-musique';
  click(c.w, c.d.getElementById('mbRefBtn')); await wait(100);
  check('référence : un lien hors service de musique est refusé', !c.calls.some(x => x[0] === 'add') && /service de musique/.test(c.d.getElementById('mbRefMsg').textContent));
  c.d.getElementById('mbRefUrl').value = 'https://open.spotify.com/track/abc';
  click(c.w, c.d.getElementById('mbRefBtn')); await wait(250);
  check('référence Spotify ajoutée, non épinglée', c.calls.some(x => x[0] === 'add' && x[1] === 'link' && x[2] === 'https://open.spotify.com/track/abc' && x[3] === false));

  // Albums
  c.calls.length = 0;
  click(c.w, c.d.getElementById('mbNewAlbumBtn')); await wait(100);
  check('créer sans titre : refusé', !c.calls.some(x => x[0] === 'upsertAlbum') && /titre/.test(c.d.getElementById('mbAlbumMsg').textContent));
  c.d.getElementById('mbNewAlbum').value = 'OST Hollow Manor';
  click(c.w, c.d.getElementById('mbNewAlbumBtn')); await wait(300);
  const created = c.calls.find(x => x[0] === 'linkAlbum');
  check('album créé puis rattaché', c.calls.some(x => x[0] === 'upsertAlbum' && x[1] === 'OST Hollow Manor') && created && /^alb_/.test(created[1]) && created[2] === true);
  check('son éditeur s\'ouvre dans un nouvel onglet', c.opened.length === 1 && c.opened[0].location.href.includes('layerpitch-backstage.html?tab=albums&album=' + created[1]));
  click(c.w, c.d.getElementById('mbLinkAlbum')); await wait(250);
  check('rattacher un de mes albums', c.calls.some(x => x[0] === 'linkAlbum' && x[1] === 'al1' && x[2] === true));

  // Replier / déplier un bloc (18/12) : flèche ou titre, retenu pour la personne, rien n'est supprimé
  c = await boot(true); await tab(c, 'music');
  const nAssets = c.calls.length;
  check('blocs dépliés au départ', !block(c, 'music').querySelector('[data-mbbody]').hidden && block(c, 'music').querySelector('[data-mbfold]').getAttribute('aria-expanded') === 'true');
  click(c.w, block(c, 'music').querySelector('[data-mbfold]'));
  check('la flèche replie le bloc (titre gardé, contenu masqué)', block(c, 'music').querySelector('[data-mbbody]').hidden && /Musique du Projet/.test(block(c, 'music').querySelector('h2').textContent));
  check('replier n\'appelle rien (pas une suppression)', c.calls.length === nAssets && !c.calls.some(x => /del|remove/i.test(String(x[0]))));
  check('état retenu pour la personne', c.w.localStorage.getItem('layerpitch_project_music_folded') === JSON.stringify(['music']));
  click(c.w, block(c, 'music').querySelector('[data-mbfoldtitle]'));
  check('un clic sur le titre déplie', !block(c, 'music').querySelector('[data-mbbody]').hidden && c.w.localStorage.getItem('layerpitch_project_music_folded') === '[]');
  const c3 = await boot(true, { layerpitch_project_music_folded: JSON.stringify(['refs']) }); await tab(c3, 'music');
  check('bloc replié relu au rechargement', block(c3, 'refs').querySelector('[data-mbbody]').hidden && !block(c3, 'music').querySelector('[data-mbbody]').hidden);
  // Morceau : lecteur replié / déplié
  const fb = block(c3, 'music').querySelector('[data-foldid="a0"]'), pl = block(c3, 'music').querySelector('[data-asset="a0"] [data-role="player"]');
  click(c3.w, fb); check('lecteur du morceau replié', pl.hidden && fb.getAttribute('aria-expanded') === 'false');
  click(c3.w, fb); check('lecteur du morceau déplié', !pl.hidden);

  console.log(failures ? `\n${failures} ÉCHEC(S)` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
