// Lot 5 (retours d'Alexandre, 17/12, migration 20261217030000) : nom affiché à la place de l'e-mail. Ce test appelle les
// fonctions qui listent d'autres personnes et vérifie qu'aucune adresse d'autrui n'en sort. Base jetable PGlite.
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
  await db.query(`update public.beta_program set full_access = false`);
  await db.query(`update public.feature_flags set released = true where key in ('projects', 'studio_space', 'project_sections')`);
  await mk(1, 'compo@secret.test'); await mk(2, 'invitee@secret.test'); await mk(3, 'attente@secret.test'); await mk(4, 'autre@secret.test');
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'starter')`, [U(1)]);

  await as(1);
  check('nom vide refusé', await fails(`select public.set_my_identity('   ')`, [], /manquant/));
  check('adresse refusée comme nom', await fails(`select public.set_my_identity('a@b.fr')`, [], /@/));
  check('réponse inconnue refusée', await fails(`select public.set_my_identity('Jules', 'fan')`, [], /inconnue/));
  const me = await val(`select public.set_my_identity('  Jules   Antoine ', 'composer')`);
  check('nom nettoyé et métier enregistrés', me.name === 'Jules Antoine' && me.role === 'composer');

  const pid = await val(`select public.create_project('Jeu', '')`);
  const m2 = await val(`select public.invite_project_member($1, 'invitee@secret.test')`, [pid]);
  await q(`select public.invite_project_member($1, 'attente@secret.test')`, [pid]);
  await as(2);
  const invs = await val(`select public.my_project_invitations()`);
  check('invitation : nom de l\'invitant, pas son adresse', invs[0].inviterName === 'Jules Antoine' && !JSON.stringify(invs).includes('compo@'));
  await q(`select public.respond_project_invitation($1, true)`, [m2]);
  await q(`select public.set_my_identity('Alexandre', 'studio')`);
  await q(`select public.post_project_message($1, 'Salut')`, [pid]);
  await as(1);
  await q(`select public.post_project_message($1, 'Bonjour')`, [pid]);

  const calls = [['get_project', [pid]], ['get_project_content', [pid]], ['list_project_messages', [pid]], ['list_project_activity', [pid]],
    ['list_project_annotations', [pid]], ['list_project_snapshots', [pid]], ['my_project_updates', []], ['my_projects_latest_messages', []]];
  const dump = async () => { let s = ''; for (const [f, a] of calls) {
    const r = await q(`select to_jsonb(public.${f}(${a.map((_, i) => '$' + (i + 1)).join(',')})) r`, a).catch(e => { check(f + ' : ' + e.message, false); return []; });
    s += f + ' ' + JSON.stringify(r) + '\n'; } return s; };

  await as(2);
  const asGuest = await dump();
  check('invité : aucune adresse (membres, attente, tchat, journal)', !asGuest.includes('@secret.test'));
  check('invité : voit les noms', asGuest.includes('Jules Antoine'));

  await as(1);
  const asOwner = await dump();
  check('invitant : voit l\'adresse de l\'invitation en attente', asOwner.includes('attente@secret.test'));
  const members = (await val(`select public.get_project($1)`, [pid])).members;
  const alex = members.find(m => m.name === 'Alexandre');
  check('invitant : plus d\'adresse dès que la personne a un nom', !!alex && alex.email == null && alex.kind === 'studio');
  const act = await val(`select public.list_project_activity($1)`, [pid]);
  check('journal : « a invité » montre le nom quand il existe', act.some(a => a.kind === 'member_invited' && a.payload.title === 'Alexandre' && !a.payload.email));

  await as(4);
  check('un inconnu n\'a pas accès au Projet', await fails(`select public.get_project($1)`, [pid]));
  const rights = await q(`select has_function_privilege('authenticated', p.oid, 'execute') a from pg_proc p where proname in ('person_name','person_kind','activity_payload','demo_display_name')`);
  check('aides internes non appelables depuis le navigateur', rights.length === 4 && rights.every(r => r.a === false));
  const anon = await val(`select has_function_privilege('anon', 'public.set_my_identity(text,text)', 'execute')`);
  check('sans compte : pas d\'écriture de nom', anon === false);

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon');
  process.exit(failures ? 1 : 0);
})();
