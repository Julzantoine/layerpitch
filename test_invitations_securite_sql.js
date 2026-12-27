// Relecture du 18/12, lot R1 (migration 20261218130000) : registre d'invitations, renvois comptés, connexion directe, nom non divulgué.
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
  const err = async (sql, args) => { try { await db.query(sql, args); return ''; } catch (e) { return e.message || String(e); } };
  await q(`insert into auth.users (id, email) values ($1, 'patron@x.test'), ($2, 'membre@x.test')`, [U(1), U(2)]);
  await q(`insert into public.profiles (id, display_name) values ($1, 'Jules'), ($2, 'Camille Secrete') on conflict (id) do update set display_name = excluded.display_name`, [U(1), U(2)]);
  await q(`update public.feature_flags set released = true where key in ('projects', 'studio_space')`);
  await q(`select set_config('test.uid', $1, false)`, [U(1)]);
  const project = async t => (await q(`insert into public.projects (title, owner_kind, owner_profile_id, created_by) values ($1, 'composer', $2, $2) returning id`, [t, U(1)]))[0].id;
  const p1 = await project('P1');

  // 1. Le registre survit à la suppression du Projet.
  let done = 0;
  for (let i = 0; i < 30; i++) { await q(`select public.invite_project_member($1, $2)`, [p1, `a${i}@x.test`]); done++; }
  await q(`delete from public.projects where id = $1`, [p1]);
  const p2 = await project('P2');
  const e1 = await err(`select public.invite_project_member($1, 'encore@x.test')`, [p2]);
  check('30 invitations puis suppression du Projet : la 31e est refusée (pas de remise à zéro)', done === 30 && /Trop d'invitations/.test(e1) && /\[invite_limit\]/.test(e1));
  check('le registre n\'est lisible ni par le navigateur ni modifiable', (await q(`select has_table_privilege('authenticated', 'public.invite_send_log', 'select') a, has_function_privilege('authenticated', 'public.invite_quota_take(text)', 'execute') b, has_function_privilege('authenticated', 'public.invite_send_done(uuid)', 'execute') c`))
    .every(r => !r.a && !r.b && !r.c));

  // 2. Les renvois sont comptés ; une réservation par minute ; le premier envoi n'est pas un renvoi.
  await q(`delete from public.invite_send_log`);
  const m = (await q(`select public.invite_project_member($1, 'cible@x.test') as id`, [p2]))[0].id;
  await q(`select public.invite_send_begin($1)`, [m]);
  check('premier envoi : pas de ligne « renvoi »', (await q(`select count(*)::int n from public.invite_send_log where kind = 'resend'`))[0].n === 0);
  check('deux envois rapprochés : le second est refusé (une minute)', /attends une minute/.test(await err(`select public.invite_send_begin($1)`, [m])));
  await q(`select public.invite_send_failed($1)`, [m]);
  check('envoi échoué : la réservation est rendue', (await q(`select invite_claim_at is null as r from public.project_members where id = $1`, [m]))[0].r);
  await q(`select public.invite_send_begin($1)`, [m]);
  check('nouvel essai immédiat possible après un échec', true);
  await q(`select public.invite_send_done($1)`, [m]);
  await q(`update public.project_members set invite_claim_at = now() - interval '2 minutes' where id = $1`, [m]);
  await q(`select public.invite_send_begin($1)`, [m]);
  check('renvoi : compté dans le registre', (await q(`select count(*)::int n from public.invite_send_log where kind = 'resend'`))[0].n === 1);
  // Limite globale (nouvelles + renvois) : 60 par heure.
  await q(`insert into public.invite_send_log (actor_id, kind) select $1, 'resend' from generate_series(1, 58)`, [U(1)]);
  await q(`update public.project_members set invite_claim_at = null where id = $1`, [m]);
  const e2 = await err(`select public.invite_send_begin($1)`, [m]);
  check('renvois en rafale : refusés au-delà de 60 envois par heure', /\[invite_limit\]/.test(e2));
  await q(`select set_config('test.uid', $1, false)`, [U(2)]);
  const e3 = await err(`select public.invite_send_begin($1)`, [m]);
  check('un non-administrateur ne réserve aucun envoi', !!e3 && !/\[invite_limit\]|minute/.test(e3));
  await q(`select set_config('test.uid', $1, false)`, [U(1)]);

  // 3. Connexion directe : pas pour un compte avec mot de passe ou adresse confirmée.
  const look = async h => Object.values((await q('select public.invite_link_lookup($1)', [h]))[0])[0];
  const invite = async (email, hash) => (await q(`insert into public.project_members (project_id, email, invited_by, invite_token_hash, invite_expires_at) values ($1, $2, $3, $4, now() + interval '14 days') returning id`, [p2, email, U(1), hash]))[0].id;
  await invite('neuf@x.test', 'n1');
  check('adresse sans compte : connexion directe', (await look('n1')).direct === true);
  await q(`insert into auth.users (id, email, encrypted_password) values ($1, 'piege@x.test', 'hash-de-mot-de-passe')`, [U(10)]);
  await invite('piege@x.test', 'n2');
  check('compte créé d\'avance avec un mot de passe : pas de connexion directe', (await look('n2')).direct === false);
  await q(`insert into auth.users (id, email, email_confirmed_at) values ($1, 'confirme@x.test', now())`, [U(11)]);
  await invite('confirme@x.test', 'n3');
  check('compte à adresse confirmée : pas de connexion directe', (await look('n3')).direct === false);
  await q(`insert into auth.users (id, email, invited_at) values ($1, 'invite@x.test', now())`, [U(12)]);
  await invite('invite@x.test', 'n4');
  check('compte créé par l\'invitation, sans mot de passe ni confirmation : connexion directe', (await look('n4')).direct === true);

  // 4. Le nom affiché n'est montré que pour un membre actif de CE Projet.
  const p3 = await project('P3');
  const pay = async (project, email) => (await q(`select public.activity_payload('member_invited', jsonb_build_object('email', $2::text), $3::uuid, $1::uuid) as r`, [project, email, U(99)]))[0].r;
  check('adresse d\'un compte qui n\'est pas membre : aucun nom', !(await pay(p3, 'membre@x.test')).title);
  await q(`insert into public.project_members (project_id, email, invited_by, status, profile_id) values ($1, 'membre@x.test', $2, 'active', $3)`, [p3, U(1), U(2)]);
  check('membre actif de ce Projet : son nom', (await pay(p3, 'membre@x.test')).title === 'Camille Secrete');
  check('même adresse, autre Projet : aucun nom', !(await pay(p2, 'membre@x.test')).title);
  const rm = async uid => (await q(`select set_config('test.uid', $1, false)`, [uid]), (await q(`select public.activity_payload('member_removed', jsonb_build_object('email', 'parti@x.test'), $1::uuid, $2::uuid) as r`, [U(1), p3]))[0].r);
  check('« a retiré X » : l\'auteur de l\'action revoit l\'adresse saisie, pas un autre', (await rm(U(1))).title === 'parti@x.test' && !(await rm(U(2))).title);
  await q(`select set_config('test.uid', $1, false)`, [U(1)]);
  check('aucune adresse dans le résultat', !('email' in (await pay(p3, 'membre@x.test'))));

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
