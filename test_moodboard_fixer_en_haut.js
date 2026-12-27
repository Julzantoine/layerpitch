// « Fixer en haut » (19/12, migration 20261219010000) : droits (tout membre), limite de six, carte déjà épinglée, un Moodboard par dossier. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('FAIL - PGlite absent : lancer « npm install » une fois (' + e.message + ')'); process.exit(1); }
  const db = await freshDb();
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const val = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const fails = async (sql, args, re) => { try { await db.query(sql, args); return false; } catch (e) { return re ? re.test(e.message) : true; } };
  const mk = async (n, email) => { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); };

  await mk(1, 'admin@x.test'); await mk(2, 'membre@x.test'); await mk(3, 'intrus@x.test');
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(1)]);
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(2)]);
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await q(`update public.feature_flags set released = true where key in ('projects', 'studio_space', 'project_sections')`);
  await as(1);
  const pid = await val(`select public.create_project('Hollow Manor')`);
  const inv = await val(`select public.invite_project_member($1, 'membre@x.test')`, [pid]);
  await as(2); await q(`select public.respond_project_invitation($1, true)`, [inv]);
  await as(1);
  const ids = [];
  for (let i = 0; i < 8; i++) ids.push(await val(`select (public.add_project_asset($1, $2::jsonb, true))::text`, [pid, JSON.stringify({ kind: 'link', url: 'https://exemple.fr/' + i, title: 'Carte ' + i })]).then(v => String(v).replace(/[{}"]/g, '')));
  const aid = i => (ids[i].match(/[0-9a-f-]{36}/) || [ids[i]])[0];
  const list = async () => q(`select jsonb_array_elements(public.list_board_fixed($1)) as x`, [pid]).then(r => r.map(o => o.x));

  await as(2);
  await q(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(0)]);
  check('un membre (pas administrateur) peut fixer une carte', (await list()).length === 1);
  await q(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(1)]);
  const l2 = await list();
  check('ordre de fixation conservé', l2.length === 2 && l2[0].assetId === aid(0) && l2[1].assetId === aid(1) && l2[0].sectionId === null);
  await q(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(0)]);
  check('fixer deux fois la même carte ne change rien', (await list()).length === 2);
  for (const i of [2, 3, 4, 5]) await q(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(i)]);
  check('six cartes fixées', (await list()).length === 6);
  check('une septième est refusée', await fails(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(6)], /Six cartes fixées au plus/));
  await q(`select public.set_board_fixed($1, null, $2, false)`, [pid, aid(0)]);
  check('détacher libère une place', (await list()).length === 5);
  await q(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(6)]);
  check('après détachement, une autre carte peut être fixée', (await list()).length === 6);
  check('carte non épinglée au Moodboard : refusée', await fails(`select public.set_board_fixed($1, null, $2, true)`, [pid, U(999)], /pas dans le Moodboard/));
  await q(`select public.pin_project_asset($1, false)`, [aid(7)]);
  check('carte retirée du Moodboard : refusée', await fails(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(7)], /pas dans le Moodboard/));
  check('l\'activité garde la trace', Number(await val(`select count(*) from public.project_activity where project_id = $1 and kind in ('asset_fixed','asset_unfixed')`, [pid])) >= 7);

  // un Moodboard par dossier : sa propre limite
  const sec = await val(`select (public.create_project_section($1, 'Salle 1'))->>'id'`, [pid]);
  for (const i of [1, 2]) await q(`select public.pin_asset_in_section($1, $2, true)`, [sec, aid(i)]);
  await q(`select public.set_board_fixed($1, $2, $3, true)`, [pid, sec, aid(2)]);
  const l3 = await list();
  check('carte fixée dans un dossier : listée avec son dossier, sans toucher au Moodboard général', l3.length === 7 && l3.some(x => x.sectionId === sec && x.assetId === aid(2)));
  check('un dossier d\'un autre Projet est refusé', await fails(`select public.set_board_fixed($1, $2, $3, true)`, [U(777), sec, aid(1)], /introuvable/));

  // inconnu du Projet
  await as(3);
  check('un intrus ne peut ni fixer ni lire', await fails(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(1)], /introuvable/) && await fails(`select public.list_board_fixed($1)`, [pid], /introuvable/));
  await as(null);
  check('sans connexion : refusé', await fails(`select public.set_board_fixed($1, null, $2, true)`, [pid, aid(1)]));
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
