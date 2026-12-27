// Lot 7 bis (migration 20261218030000) : usage d'un fichier audio déposé (sfx / music / reference), règle AIFF, accès réservé aux membres.
// Base jetable PGlite.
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
  const fails = async (sql, args) => { try { await q(sql, args); return null; } catch (e) { return e.message; } };
  for (const n of [1, 2, 3]) {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), `u${n}@x.test`]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
  }
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(1)]);
  await q(`update public.feature_flags set released = true where key = 'projects'`);
  await as(1);
  const p = (await one(`select public.create_project('Un') as id`)).id;
  await q(`insert into public.project_members (project_id, email, profile_id, status, joined_at) values ($1, 'u2@x.test', $2, 'active', now())`, [p, U(2)]);
  const mk = async name => {
    const f = (await one(`insert into public.project_files (project_id, path, original_name, mime_type, size_bytes, uploaded_by) values ($1, $2, $3, 'audio/wav', 1000, $4) returning id`, [p, 'projects/x/' + name, name, U(1)])).id;
    return (await one(`select public.add_project_asset($1, $2::jsonb, false) as r`, [p, JSON.stringify({ kind: 'audio', fileId: f, title: name })])).r.id;
  };
  const a1 = await mk('porte.wav'), a2 = await mk('pas.wav');
  const note = (await one(`select public.add_project_asset($1, '{"kind":"note","title":"Idée"}'::jsonb, false) as r`, [p])).r.id;
  const usage = async () => (await one(`select public.project_assets_usage($1) as r`, [p])).r;

  check('au départ aucun usage', Object.keys(await usage()).length === 0);
  check('ranger 2 fichiers audio comme Sfx', (await one(`select public.set_assets_usage($1, $2::uuid[], 'sfx') as r`, [p, [a1, a2]])).r === 2);
  check('les usages sont rendus', (await usage())[a1] === 'sfx' && (await usage())[a2] === 'sfx');
  check('une note n\'a pas d\'usage (ignorée)', (await one(`select public.set_assets_usage($1, $2::uuid[], 'sfx') as r`, [p, [note]])).r === 0);
  await q(`select public.set_assets_usage($1, $2::uuid[], 'reference')`, [p, [a2]]);
  check('on change d\'avis : référence', (await usage())[a2] === 'reference' && (await usage())[a1] === 'sfx');
  await q(`select public.set_assets_usage($1, $2::uuid[], null)`, [p, [a1]]);
  check('null = comme avant (plus d\'usage)', !(a1 in await usage()));
  check('un usage inconnu est refusé', /Usage inconnu/.test(await fails(`select public.set_assets_usage($1, $2::uuid[], 'bruit')`, [p, [a1]]) || ''));
  check('plus de 500 fichiers refusés', /Cinq cents/.test(await fails(`select public.set_assets_usage($1, $2::uuid[], 'sfx')`, [p, Array.from({ length: 501 }, () => U(9))]) || ''));
  check('la colonne refuse un usage sur un objet qui n\'est pas audio', !!(await fails(`update public.project_assets set usage = 'sfx' where id = $1`, [note])));
  check('AIFF accepté (300 Mo)', (await one(`select mime, max_bytes from public.project_file_rule('AIFF')`)).mime === 'audio/aiff');
  check('ZIP toujours refusé côté serveur', !(await one(`select mime from public.project_file_rule('zip')`)));
  await as(3);
  check('un non-membre ne lit pas les usages', !!(await fails(`select public.project_assets_usage($1)`, [p])));
  check('un non-membre ne range rien', !!(await fails(`select public.set_assets_usage($1, $2::uuid[], 'sfx')`, [p, [a1]])));
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
