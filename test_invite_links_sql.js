// Lien d'invitation au Projet (migration 20261218010000, lot 6) : lecture du lien et condition de connexion directe.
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
  const look = async h => Object.values((await q('select public.invite_link_lookup($1)', [h]))[0])[0];
  await q(`insert into auth.users (id, email) values ($1, 'patron@x.test')`, [U(1)]);
  await q(`insert into public.profiles (id, display_name) values ($1, 'Jules') on conflict (id) do update set display_name = 'Jules'`, [U(1)]);
  const project = async t => (await q(`insert into public.projects (title, owner_kind, owner_profile_id, created_by) values ($1, 'composer', $2, $2) returning id`, [t, U(1)]))[0].id;
  const p1 = await project('P1'), p2 = await project('P2');
  const invite = async (p, email, hash, days = 14) => (await q(`insert into public.project_members (project_id, email, invited_by, invite_token_hash, invite_expires_at)
    values ($1, $2, $3, $4, now() + ($5 || ' days')::interval) returning id`, [p, email, U(1), hash, String(days)]))[0].id;

  await invite(p1, 'Neuf@x.test', 'h1');
  let r = await look('h1');
  check('adresse sans compte : connexion directe, nom de la personne qui invite', r && r.direct === true && r.inviterName === 'Jules' && r.email === 'neuf@x.test' && r.projectTitle === 'P1');
  check('empreinte inconnue : rien', (await look('nope')) === null);
  await invite(p1, 'vieux@x.test', 'h2', -1);
  check('lien expiré : rien', (await look('h2')) === null);
  await invite(p2, 'neuf@x.test', null);
  check('autre invitation en attente : plus de connexion directe', (await look('h1')).direct === false);
  await q(`insert into auth.users (id, email, last_sign_in_at) values ($1, 'deja@x.test', now())`, [U(2)]);
  await invite(p1, 'deja@x.test', 'h3');
  check('compte déjà connecté une fois : pas de connexion directe', (await look('h3')).direct === false);
  await q(`update public.project_members set status = 'active' where invite_token_hash = 'h3'`);
  check('invitation acceptée : le lien ne fonctionne plus', (await look('h3')) === null);
  const g = await q(`select has_function_privilege('anon', 'public.invite_link_lookup(text)', 'execute') as a, has_function_privilege('authenticated', 'public.invite_link_lookup(text)', 'execute') as b`);
  check('lecture du lien interdite au navigateur', !g[0].a && !g[0].b);

  // Invitation annulée : la ligne disparaît, le lien avec elle.
  const idC = await invite(p1, 'annule@x.test', 'h4');
  check('lien valable avant annulation', !!(await look('h4')));
  await q(`select set_config('test.uid', $1, false)`, [U(1)]);
  await q(`update public.feature_flags set released = true where key in ('projects', 'studio_space')`);
  await q(`select public.remove_project_member($1)`, [idC]);
  check('invitation annulée : le lien ne fonctionne plus', (await look('h4')) === null);
  // Limite : 30 nouvelles invitations par heure et par personne, annulées comprises.
  let refused = null, done = 0;
  for (let i = 0; i < 32; i++) {
    try { const m = (await q(`select public.invite_project_member($1, $2) as id`, [p1, `eq${i}@x.test`]))[0].id; done++; if (i % 2) await q(`select public.remove_project_member($1)`, [m]); }
    catch (e) { refused = e.message; break; }
  }
  check('31e invitation de l\'heure refusée, annulées comprises', done === 30 && /Trop d'invitations/.test(refused || ''));

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
