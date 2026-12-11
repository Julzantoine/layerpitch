// Fonctions d'un Projet et feux verts (11/12, décision de Jules-Antoine) : un Projet créé par un admin LayerPitch ne donne
// AUCUN droit en plus à ses invités. Une fonction n'est disponible pour un invité non admin que si son feu vert est ouvert
// en base ; l'admin garde sa vue complète. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.stack || e)); process.exit(1); });
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const db = await freshDb();
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const one = async (sql, args) => Object.values((await q(sql, args))[0] || { x: null })[0];
  const fails = async (sql, args) => { try { await db.query(sql, args); return false; } catch (e) { return true; } };
  const flag = (key, on) => q(`update public.feature_flags set released = $1 where key = $2`, [on, key]);

  const mk = async (n, email) => {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
    await q(`insert into public.composer_profiles (profile_id, handle) values ($1, $2)`, [U(n), email.split('@')[0]]);
  };
  await mk(1, 'admin@x.test'); await mk(2, 'invite@x.test');
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await flag('projects', true);
  await as(1);
  const pid = await one(`select public.create_project('Kou de Maître', '', false)`);
  const mid = await one(`select public.invite_project_member($1, 'invite@x.test')`, [pid]);
  await as(2); await q(`select public.respond_project_invitation($1, true)`, [mid]);

  const FUNCS = [
    ['level_map', 'list_project_maps', 'carte de niveau'],
    ['project_sections', 'list_project_sections', 'sections'],
    ['project_tasks', 'list_project_tasks', 'tâches'],
    ['project_appearance', 'get_project_appearance', 'apparence'],
  ];
  for (const [key, fn, label] of FUNCS) {
    await flag(key, false);
    await as(2);
    check(`${label} : feu vert fermé, invité non admin d’un Projet créé par un admin → refusé`, await fails(`select public.${fn}($1)`, [pid]));
    await as(1);
    check(`${label} : feu vert fermé, l’admin garde sa vue`, !(await fails(`select public.${fn}($1)`, [pid])));
    await flag(key, true);
    await as(2);
    check(`${label} : feu vert ouvert → accepté pour l’invité`, !(await fails(`select public.${fn}($1)`, [pid])));
  }

  // Le Projet lui-même suit la même règle : feu vert « projects » fermé = l'invité non admin n'entre pas.
  await flag('projects', false);
  await as(2);
  check('« projects » fermé : l’invité non admin n’entre pas, même dans le Projet d’un admin', await fails(`select public.get_project($1)`, [pid]));
  await as(1);
  check('« projects » fermé : l’admin entre', (await one(`select public.get_project($1)`, [pid])).role === 'admin');
  await flag('projects', true);
  await as(2);
  check('« projects » ouvert : l’invité entre', (await one(`select public.get_project($1)`, [pid])).role === 'member');

  if (failures) { console.log(`\n${failures} échec(s)`); process.exit(1); }
  console.log('\nTout est OK');
})();
