// Copie du Projet de démo (migration 20261210010000) : les cartes de niveau copiées désignent les objets et les sous-cartes de la COPIE
// (sons, transitions, fond d'ambiance, image de fond), et un objet « Retiré par le compositeur » le reste dans la copie. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('FAIL - PGlite absent : lancer « npm install » une fois (' + e.message + ')'); process.exit(1); }
  const db = await freshDb();
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [U(n)]);
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const val = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const mk = async (n, email) => {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
    await q(`update public.profiles set onboarding_completed = true, lang = 'fr' where id = $1`, [U(n)]);
    await q(`insert into public.composer_profiles (profile_id, handle, plan) values ($1, $2, 'pro')`, [U(n), 'h' + n]);
  };
  await q(`update public.feature_flags set released = true where key in ('projects', 'project_sections', 'level_map', 'example_project')`);
  await q(`update public.feature_flags set released = false where key in ('project_retired_trace')`); // ouverts à tous le 18/12 (migration 20261218110000) : on les referme ici pour tester le feu vert fermé
  await mk(1, 'jules@x.test'); await mk(2, 'ana@x.test');
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  const c1 = await val(`select id from public.composer_profiles where profile_id = $1`, [U(1)]);
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('t1', $1, 'Thème', 'static'), ('t2', $1, 'Retiré bientôt', 'static')`, [c1]);
  await q(`insert into public.packs (id, owner_id, title) values ('pk1', $1, 'Pack bientôt retiré')`, [c1]);

  // ---- Source : une carte qui cite des objets du Projet à tous les endroits possibles, et une sous-carte.
  await as(1);
  const src = await val(`select public.create_project('Démo')`);
  const add = async p => (await val(`select public.add_project_asset($1, $2::jsonb, true)`, [src, JSON.stringify(p)])).id;
  const music = await add({ kind: 'track', trackId: 't1', title: 'Musique' });
  const gone = await add({ kind: 'track', trackId: 't2', title: 'Morceau retiré' });
  const gonePack = await add({ kind: 'pack', packId: 'pk1', title: 'Pack retiré' });
  const f = await val(`select public.reserve_project_file($1, 'plan.png', 1000)`, [src]);
  await q(`select public.complete_project_file($1)`, [f.fileId]);
  const image = await add({ kind: 'image', fileId: f.fileId, title: 'Plan' });
  const saveMap = (pid, p) => val(`select public.save_project_map($1, $2::jsonb)`, [pid, JSON.stringify(p)]);
  const sub = (await saveMap(src, { title: 'Château', data: { nodes: [], edges: [] } })).id;
  const ref = { kind: 'asset', id: music, title: 'Musique' };
  const trans = { style: 'cut', stinger: ref };
  const data = {
    roomTone: ref, defaults: { transition: trans },
    nodes: [
      { id: 'n1', type: 'start', x: 0, y: 0, sounds: { main: [ref], combat: [ref], room: [ref] }, transition: trans, altTransition: ref, link: sub },
      { id: 'n2', type: 'place', x: 100, y: 0 },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', sounds: { main: [ref] }, transition: trans, altTransition: ref }],
    zones: [{ id: 'z1', shape: 'rect', x: 0, y: 0, w: 50, h: 50, sounds: { main: [ref] }, altTransition: ref, transition: trans, link: sub }],
    modes: [{ id: 'm1', speed: 100, sounds: { main: [ref] }, transition: trans }],
    background: { kind: 'asset', id: image, title: 'Plan', x: 0, y: 0, w: 800, h: 600 },
  };
  await saveMap(src, { title: 'Monde', data });
  await q(`select public.delete_my_track('t2')`);
  await q(`select public.delete_my_pack('pk1')`);
  await q(`select public.set_public_demo($1, true)`, [src]);
  const srcMaps = async () => JSON.stringify(await q(`select id, data from public.project_maps where project_id = $1 order by title`, [src]));
  const before = await srcMaps();

  // ---- Copie
  await as(2);
  const copy = (await val(`select public.seed_my_demo_project()`)).projectId;
  const A = await q(`select * from public.project_assets where project_id = $1`, [copy]);
  const byTitle = t => A.find(a => a.title === t);
  const maps = await q(`select * from public.project_maps where project_id = $1`, [copy]);
  const world = maps.find(m => m.title === 'Monde'), castle = maps.find(m => m.title === 'Château');
  const txt = JSON.stringify(world.data);
  check('la carte copiée ne cite plus aucun objet ni carte de la source', ![music, image, sub].some(id => txt.includes(id)));
  const d = world.data, m2 = byTitle('Musique').id;
  check('sons, transitions et fond d’ambiance désignent l’objet de la copie',
    [d.roomTone, d.defaults.transition.stinger, d.nodes[0].sounds.main[0], d.nodes[0].sounds.combat[0], d.nodes[0].sounds.room[0], d.nodes[0].transition.stinger,
      d.nodes[0].altTransition, d.edges[0].sounds.main[0], d.edges[0].altTransition, d.zones[0].sounds.main[0], d.zones[0].altTransition, d.modes[0].sounds.main[0]].every(r => r.id === m2));
  check('l’image de fond est celle de la copie', d.background.id === byTitle('Plan').id);
  check('les sous-cartes liées sont celles de la copie', d.nodes[0].link === castle.id && d.zones[0].link === castle.id);
  let err = null;
  try { await saveMap(copy, { id: world.id, title: 'Monde (modifié)', data: d }); } catch (e) { err = e.message; }
  check('la carte copiée s’enregistre sans refus' + (err ? ' (' + err + ')' : ''), err === null);
  check('les cartes de la source sont intactes', (await srcMaps()) === before);

  const g = byTitle('Morceau retiré'), gp = byTitle('Pack retiré');
  const s = await q(`select id, retired_at, retired_kind from public.project_assets where id = any($1::uuid[])`, [[gone, gonePack]]);
  const when = (a, id) => !!a.retired_at && +new Date(a.retired_at) === +new Date(s.find(x => x.id === id).retired_at);
  check('le morceau retiré reste marqué retiré dans la copie, à la même date', !!g && g.retired_kind === 'track' && when(g, gone));
  check('le pack retiré aussi', !!gp && gp.retired_kind === 'pack' && when(gp, gonePack));
  check('les objets ordinaires de la copie ne sont pas marqués retirés', [byTitle('Musique'), byTitle('Plan')].every(a => a.retired_at === null && a.retired_kind === null));
  const content = await val(`select public.get_project_content($1)`, [copy]);
  check('feu vert fermé : l’objet retiré reste caché au testeur, pas affiché comme une note ordinaire', !content.assets.some(a => a.id === g.id || a.id === gp.id));

  console.log(failures ? `\n${failures} ÉCHEC(S)` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
