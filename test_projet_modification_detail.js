// Modifier le titre / la description d'un Projet (migration 20261219110000) : seul un vrai changement est journalisé, avec son détail. PGlite.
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
  const val = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [U(n)]);
  await q(`insert into auth.users (id, email) values ($1, $2)`, [U(1), 'u1@x.test']);
  await q(`insert into public.profiles (id, display_name) values ($1, 'Jules') on conflict (id) do update set display_name = 'Jules'`, [U(1)]);
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(1)]);
  await q(`update public.feature_flags set released = true where key = 'projects'`);
  await as(1);
  const p = await val(`select public.create_project('OST', 'Une description')`);
  const kinds = async () => (await q(`select kind, payload from public.project_activity where project_id = $1 and kind <> 'project_created' order by id`, [p]));
  await q(`select public.update_project($1, 'OST', 'Une description')`, [p]);
  check('enregistrer sans rien changer : aucune ligne dans le journal', (await kinds()).length === 0);
  const before = await val(`select updated_at from public.projects where id = $1`, [p]);
  await new Promise(r => setTimeout(r, 20));
  await q(`select public.update_project($1, '  OST  ', null)`, [p]);
  check('titre identique après nettoyage, description absente : toujours rien', (await kinds()).length === 0);
  check('et la date de modification ne bouge pas', String(await val(`select updated_at from public.projects where id = $1`, [p])) === String(before));
  await q(`select public.update_project($1, 'Kou de Maître', 'Une description')`, [p]);
  let k = await kinds();
  check('titre changé : « project_renamed » avec le nouveau titre', k.length === 1 && k[0].kind === 'project_renamed' && k[0].payload.title === 'Kou de Maître');
  await q(`select public.update_project($1, 'Kou de Maître', 'Autre texte')`, [p]);
  k = await kinds();
  check('description changée : « project_description_changed »', k.length === 2 && k[1].kind === 'project_description_changed');
  await q(`select public.update_project($1, 'Nouveau', 'Encore')`, [p]);
  k = await kinds();
  check('les deux changés : deux lignes', k.length === 4 && k[2].kind === 'project_renamed' && k[3].kind === 'project_description_changed');
  await q(`select public.update_project($1, '', 'Encore')`, [p]);
  check('titre vide : on garde l\'ancien, rien à signaler', (await kinds()).length === 4 && await val(`select title from public.projects where id = $1`, [p]) === 'Nouveau');
  const i18n = require('fs').readFileSync('layerpitch-i18n.js', 'utf8');
  for (const key of ['act_project_renamed', 'act_project_description_changed']) check(key + ' existe en français et en anglais', (i18n.match(new RegExp(key + ':', 'g')) || []).length === 2);
  console.log(failures ? failures + ' échec(s)' : 'Tous les tests passent');
  process.exit(failures ? 1 : 0);
})();
