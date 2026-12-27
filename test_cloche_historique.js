// Cloche commune : les notifications de Projet déjà vues restent consultables (« déjà vu », 30 jours, 19/12).
// La fonction my_project_history est une lecture seule du journal ; ici on teste le rendu côté cloche.
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function run(historyRpc, updates) {
    const dom = new JSDOM('<div id="lpBellHost"></div>', { url: 'https://beta.layerpitch.com/projets.html?lang=fr', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    w.eval(fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf8'));
    const q = () => { const o = { select: () => o, order: () => o, limit: () => o, then: res => res({ data: [], error: null }) }; return o; };
    w.LayerPitchSupabaseClient = { getClient: () => ({ from: q, rpc: name => Promise.resolve(name === 'my_project_history' ? historyRpc : name === 'my_project_updates' ? { data: updates || [], error: null } : { data: [], error: null }) }) };
    w.LayerPitchAuth = { getSession: () => Promise.resolve({ session: { user: { id: 'u1' } } }) };
    w.eval(fs.readFileSync(path.join(__dirname, 'layerpitch-shell.js'), 'utf8'));
    let got = null; w.LayerPitchShell.onInbox(l => { got = l; });
    w.LayerPitchShell.startInbox(); await wait(200);
    return got || [];
  }
  const rows = [
    { projectId: 'p1', title: 'Kou de Maître', source: 'activity', kind: 'section_created', payload: { title: 'Salle de Test' }, createdAt: '2026-12-18T12:03:16Z', actorName: 'Alexandre', excerpt: null },
    { projectId: 'p1', title: 'Kou de Maître', source: 'message', kind: 'message', payload: null, createdAt: '2026-12-17T10:00:00Z', actorName: 'Alexandre', excerpt: 'Salut' },
  ];
  const list = await run({ data: rows, error: null });
  const h = list.filter(x => x.kind === 'history');
  check('une ligne par événement déjà vu', h.length === 2);
  check('elle n\'est pas « non lue » (ni point ni compte)', h.every(x => x.unread === false));
  const d = h.find(x => /^history:p1:section_created/.test(x.key));
  check('dossier créé : qui, quoi, et nom du dossier', !!d && /Alexandre/.test(d.text) && /Salle de Test/.test(d.text) && /Kou de Maître/.test(d.title));
  check('lien vers le Projet', !!d && d.href === 'projet.html?id=p1');
  const m = h.find(x => /:message:/.test(x.key));
  check('message : auteur et extrait', !!m && /Alexandre : « Salut »/.test(m.text));
  const none = await run({ data: null, error: { message: 'function not found' } });
  check('fonction absente ou feu vert fermé : aucune ligne, la cloche marche', Array.isArray(none) && !none.some(x => x.kind === 'history'));
  const mixed = await run({ data: rows, error: null }, [{ projectId: 'p2', title: 'Autre', newMessages: 1, changes: 0, lastMessage: { authorName: 'B', excerpt: 'x', createdAt: '2026-12-19T09:00:00Z' }, latestAt: '2026-12-19T09:00:00Z' }]);
  check('le non lu reste compté, l\'historique non', mixed.filter(x => x.unread).length === 1);
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon');
  process.exit(failures ? 1 : 0);
})();
