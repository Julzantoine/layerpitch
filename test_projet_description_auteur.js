// Description d'un objet épinglé (lot 7, migration 20261218020000) : seul son auteur la modifie, le titre reste ouvert aux membres,
// my_project_asset_ids rend les objets que j'ai ajoutés. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('FAIL - PGlite absent : lancer « npm install » une fois (' + e.message + ')'); process.exit(1); }
  const db = await freshDb();
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const one = async (sql, args) => (await q(sql, args))[0];
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [U(n)]);
  for (const n of [1, 2]) {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), `u${n}@x.test`]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
  }
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(1)]);
  await q(`update public.feature_flags set released = true where key = 'projects'`);
  await as(1);
  const p = (await one(`select public.create_project('Un') as id`)).id;
  await q(`insert into public.project_members (project_id, email, profile_id, status, joined_at) values ($1, 'u2@x.test', $2, 'active', now())`, [p, U(2)]);
  const note = (await one(`select public.add_project_asset($1, '{"kind":"note","title":"Idée","body":"ma description"}'::jsonb, true) as r`, [p])).r.id;
  const body = async () => (await one(`select public.get_project_content($1) as c`, [p])).c.assets.find(a => a.id === note).body;

  await q(`select public.update_project_asset($1, '{"body":"corrigée"}'::jsonb)`, [note]);
  check('l\'auteur modifie sa description', (await body()) === 'corrigée');
  check('my_project_asset_ids rend mes objets', (await one(`select public.my_project_asset_ids($1) as r`, [p])).r.includes(note));
  await as(2);
  check('un autre membre ne les voit pas dans sa liste', !(await one(`select public.my_project_asset_ids($1) as r`, [p])).r.includes(note));
  let err = null; try { await q(`select public.update_project_asset($1, '{"body":"piratée"}'::jsonb)`, [note]); } catch (e) { err = e; }
  check('un autre membre ne modifie pas la description', !!err && /auteur/.test(err.message) && (await body()) === 'corrigée');
  await q(`select public.update_project_asset($1, '{"title":"Autre titre","body":"corrigée"}'::jsonb)`, [note]);
  check('il peut changer le titre (description inchangée acceptée)', (await one(`select title from public.project_assets where id = $1`, [note])).title === 'Autre titre');
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
