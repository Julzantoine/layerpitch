// Bloc « Histoire guidée » (27/12), éditeur du Backstage : ajout réservé à l'admin, actions proposées d'après le contenu réel
// du morceau, édition des étapes, puis enregistrement (buildDataSnapshot) et rechargement (loadData) sans perte.
const { loadBackstage } = require('./scripts/test-harness.js');

(async () => {
  const dom = await loadBackstage();
  const { window } = dom;
  const doc = window.document;
  let failures = 0;
  function check(label, cond) { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; }
  const ev = code => window.eval(code);

  const data = {
    publishedAt: 1,
    library: [{ id: 't1', title: 'Souterrain', mode: 'vertical', sfxIds: ['s1'],
      layers: [{ label: 'Nappe', file: 'a.ogg' }, { label: 'Percus', file: 'b.ogg' }],
      fxTriggers: [{ id: 'e1', label: 'Alerte', target: { type: 'track' }, fx: { lowcut: { frequency: 200 } } }] }],
    sfxLibrary: [{ id: 's1', title: 'Porte', variations: [] }],
    packs: [], collections: [], socials: [],
    adReels: [{ id: 'main', label: 'Principal', trackIds: ['t1'], blocks: [{ id: 'bt', type: 'tracks' }] }],
  };
  const load = async d => { ev(`fetchSiteData = async () => (${JSON.stringify(d)});`); await ev('loadData(true)'); };
  await load(data);

  const addBtn = doc.getElementById('btnAddStoryBlock');
  ev('currentUserIsAdmin = false; myFlags = {}'); addBtn.click();
  check('feu vert fermé, non-admin : aucun bloc ajouté', ev("blocks.filter(b => b.type === 'story').length") === 0);
  ev('currentUserIsAdmin = true'); addBtn.click();
  check('admin : bloc ajouté, seul morceau déjà choisi', ev("blocks.filter(b => b.type === 'story').length") === 1 && ev("blocks[1].trackId") === 't1');

  const card = () => doc.querySelector('.block-editor-card[data-type="story"]');
  const q = sel => card().querySelector(sel);
  const click = sel => q(sel).click();
  const type = (sel, value, evName) => { const el = q(sel); el.value = value; el.dispatchEvent(new window.Event(evName || 'input', { bubbles: true })); };
  const choose = (si, ai, label) => {
    const sel = q(`select[data-story="action"][data-si="${si}"][data-ai="${ai}"]`);
    const opt = [...sel.options].find(o => o.textContent === label);
    if (!opt) throw new Error('option absente : ' + label + ' parmi ' + [...sel.options].map(o => o.textContent).join(' | '));
    type(`select[data-story="action"][data-si="${si}"][data-ai="${ai}"]`, opt.value, 'change');
  };

  click('[data-story="addStep"]');
  click('[data-story="addStep"]');
  type('textarea[data-story="text"][data-si="0"]', 'Vous descendez <sous> terre.');
  type('input[data-story="button"][data-si="0"]', 'Avancer "vite"');
  type('input[data-story="clicks"][data-si="0"]', '25', 'input');
  type('input[data-story="clicks"][data-si="0"]', '25', 'change');
  check('clics bornés à 10', q('input[data-story="clicks"][data-si="0"]').value === '10');
  click('[data-story="addAction"][data-si="0"]');
  choose(0, 0, 'Couches 1 à 2 (Percus)');
  click('[data-story="addAction"][data-si="0"]');
  choose(0, 1, 'Activer : Alerte');
  click('[data-story="addAction"][data-si="0"]');
  choose(0, 2, 'Porte');
  type('textarea[data-story="text"][data-si="1"]', 'Deuxième');
  click('[data-story="up"][data-si="1"]');
  check('étape remontée', ev('blocks[1].steps[0].text') === 'Deuxième');
  click('[data-story="down"][data-si="0"]');
  click('[data-story="addStep"]');
  click('[data-story="removeStep"][data-si="2"]');
  type('textarea[data-story="endText"]', 'Fin du voyage.');
  let opened = '';
  window.open = url => { opened = url; };
  click('[data-story="test"]');
  const preview = JSON.parse(window.localStorage.getItem('layerpitch_preview_data'));
  check('tester : ouvre l\'aperçu sur ce bloc', opened.startsWith('./index.html?preview=1') && opened.includes('&story=' + ev('blocks[1].id')));
  check('tester : l\'aperçu contient l\'histoire non publiée', preview.adReels[0].blocks.some(b => b.type === 'story' && b.endText === 'Fin du voyage.'));
  check('résumé du bloc', card().querySelector('.block-summary').textContent.includes('Souterrain'));

  const expected = {
    type: 'story', trackId: 't1', endText: 'Fin du voyage.',
    steps: [
      { text: 'Vous descendez <sous> terre.', button: 'Avancer "vite"', clicks: 10, actions: [
        { type: 'level', index: 1 }, { type: 'event', eventId: 'e1', on: true }, { type: 'sfx', sfxId: 's1' }] },
      { text: 'Deuxième', button: '', clicks: 1, actions: [] },
    ],
  };
  ev("blocks[1].steps[1].image = 'u/pic.png'; blocks[1].steps[1].imageOriginalName = 'pic.png'");
  expected.steps[1].image = 'u/pic.png'; expected.steps[1].imageOriginalName = 'pic.png';
  const strip = b => { const c = JSON.parse(JSON.stringify(b)); delete c.id; delete c.appearance; delete c.elementAppearance; return JSON.stringify(c, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.fromEntries(Object.entries(v).sort()) : v); };
  const saved = ev("JSON.parse(JSON.stringify(buildDataSnapshot('pro', 2)))");
  const savedBlock = saved.adReels[0].blocks.find(b => b.type === 'story');
  check('enregistrement : bloc complet', strip(savedBlock) === strip(expected));

  await load(Object.assign({}, data, { publishedAt: 2, adReels: saved.adReels }));
  ev('rebuildAllCards()');
  check('rechargement : mêmes données', strip(ev("blocks.find(b => b.type === 'story')")) === strip(expected));
  check('rechargement : phrase affichée', q('textarea[data-story="text"][data-si="0"]').value === 'Vous descendez <sous> terre.');
  check('rechargement : actions reconnues', [...card().querySelectorAll('select[data-story="action"]')].map(s => s.selectedOptions[0].textContent).join('|') === 'Couches 1 à 2 (Percus)|Activer : Alerte|Porte');
  const again = ev("JSON.parse(JSON.stringify(buildDataSnapshot('pro', 3)))").adReels[0].blocks.find(b => b.type === 'story');
  check('second enregistrement identique', strip(again) === strip(expected));

  // Élément supprimé depuis : signalé, jamais remplacé en silence.
  ev('library[0].sfxIds = []; refreshAllBlockSummaries();');
  check('bruitage retiré : signalé « introuvable »', card().textContent.includes('Élément introuvable'));
  check('bruitage retiré : action conservée', ev('blocks[1].steps[0].actions.length') === 3);
  ev('trackIds.length = 0; refreshAllBlockSummaries();');
  check('morceau absent du bloc Musique : toujours choisi (toute la Bibliothèque)', q('[data-story-current]').textContent.includes('Souterrain') && !card().textContent.includes('Morceau introuvable'));
  ev('library.length = 0; refreshAllBlockSummaries();');
  check('morceau supprimé de la Bibliothèque : signalé', card().textContent.includes('Morceau introuvable'));

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est OK');
  process.exit(failures ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
