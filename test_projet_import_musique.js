// Onglet Musique d'un Projet (12/12, migration 20261214010000, feu vert project_music_import) : importer les morceaux d'un pack.
// Packs importables : les miens, ceux partagés dans le Projet, ceux achetés par le PROPRIÉTAIRE du Projet (règle provisoire, à revoir
// avec les conditions de vente). Feu vert fermé : seulement ses propres morceaux, comme avant. Base jetable PGlite.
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

  // 1 = compositeur Léa, 2 = compositeur Hugo, 3 = admin, 5 = patron du studio, 6 = intrus
  await mk(1, 'lea@x.test'); await mk(2, 'hugo@x.test'); await mk(3, 'admin@x.test'); await mk(5, 'boss@studio.test'); await mk(6, 'intrus@x.test');
  const c1 = (await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro') returning id`, [U(1)]))[0].id;
  const c2 = (await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro') returning id`, [U(2)]))[0].id;
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(3)]);
  await q(`insert into public.admins (profile_id) values ($1)`, [U(3)]);
  await q(`update public.feature_flags set released = true where key in ('projects', 'studio_space')`);
  await q(`update public.feature_flags set released = false where key = 'project_music_import'`);
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('t1', $1, 'Thème Léa', 'static'),
           ('t2', $2, 'Acheté 1', 'static'), ('t2b', $2, 'Acheté 2', 'static'), ('t3', $2, 'Pas acheté', 'static'), ('t4', $2, 'Partagé', 'static')`, [c1, c2]);
  await q(`insert into public.packs (id, owner_id, title, price_eur_cents) values ('pk1', $1, 'Pack Léa', 1000),
           ('pk2', $2, 'Pack acheté', 1000), ('pk3', $2, 'Pack pas acheté', 1000), ('pk4', $2, 'Pack partagé', 1000)`, [c1, c2]);
  await q(`insert into public.pack_tracks (pack_id, track_id, position) values ('pk1', 't1', 0), ('pk2', 't2b', 0), ('pk2', 't2', 1), ('pk3', 't3', 0), ('pk4', 't4', 0)`);

  // Projet du studio, avec Léa et Hugo invités ; le studio a acheté pk2.
  await as(5);
  const sid = await val(`select public.ensure_studio_profile()`);
  await q(`update public.studio_profiles set plan = 'aaa' where id = $1`, [sid]);
  const ps = await val(`select public.create_project('OST studio', '', true)`);
  for (const [n, email] of [[1, 'lea@x.test'], [2, 'hugo@x.test']]) {
    const inv = await val(`select public.invite_project_member($1, $2)`, [ps, email]);
    await as(n); await q(`select public.respond_project_invitation($1, true)`, [inv]); await as(5);
  }
  await q(`insert into public.pack_purchases (studio_id, pack_id, price_paid, source) values ($1, 'pk2', 10, 'stripe')`, [U(5)]);
  await as(2); await q(`select public.share_pack_in_project($1, 'pk4', 'share')`, [ps]);

  const add = (pid, trackId) => q(`select public.add_project_asset($1, $2::jsonb, false)`, [pid, JSON.stringify({ kind: 'track', trackId })]);
  const packs = async pid => (await val(`select public.project_importable_packs($1)`, [pid])) || [];

  // ---- Feu vert fermé ----
  await as(5);
  check('feu vert fermé : interrupteur fermé pour le studio', await val(`select public.project_music_import_open($1)`, [ps]) === false);
  check('feu vert fermé : aucun pack proposé', (await packs(ps)).length === 0);
  check('feu vert fermé : un morceau d\'un pack acheté reste refusé', await fails(`select public.add_project_asset($1, $2::jsonb, false)`, [ps, JSON.stringify({ kind: 'track', trackId: 't2' })], /propres morceaux/));
  await as(1);
  check('feu vert fermé : Léa ajoute toujours son propre morceau', !(await fails(`select public.add_project_asset($1, $2::jsonb, false)`, [ps, JSON.stringify({ kind: 'track', trackId: 't1' })])));

  // ---- Feu vert ouvert ----
  await q(`update public.feature_flags set released = true where key = 'project_music_import'`);
  await as(5);
  let list = await packs(ps);
  const src = (l, id) => (l.find(k => k.id === id) || {}).source;
  check('studio : pack acheté proposé (source bought)', src(list, 'pk2') === 'bought');
  check('studio : pack partagé dans le Projet proposé (source shared)', src(list, 'pk4') === 'shared');
  check('studio : pack ni acheté ni partagé absent', !list.some(k => k.id === 'pk3'));
  check('studio : pack de Léa (pas à lui) absent', !list.some(k => k.id === 'pk1'));
  check('morceaux dans l\'ordre du pack', JSON.stringify((list.find(k => k.id === 'pk2') || {}).trackIds) === JSON.stringify(['t2b', 't2']));
  check('studio : morceau d\'un pack acheté accepté', !(await fails(`select public.add_project_asset($1, $2::jsonb, false)`, [ps, JSON.stringify({ kind: 'track', trackId: 't2' })])));
  check('studio : morceau d\'un pack partagé accepté', !(await fails(`select public.add_project_asset($1, $2::jsonb, false)`, [ps, JSON.stringify({ kind: 'track', trackId: 't4' })])));
  check('studio : morceau d\'un pack ni acheté ni partagé refusé', await fails(`select public.add_project_asset($1, $2::jsonb, false)`, [ps, JSON.stringify({ kind: 'track', trackId: 't3' })], /pack que ce Projet/));
  const again = (await add(ps, 't2'))[0].add_project_asset;
  check('réimport : le même morceau n\'est pas ajouté deux fois', again.existed === true
    && await val(`select count(*)::int from public.project_assets where project_id = $1 and track_id = 't2'`, [ps]) === 1);
  check('objet ajouté = morceau, origine LayerPitch', (await q(`select kind, origin from public.project_assets where project_id = $1 and track_id = 't2'`, [ps]))[0].origin === 'layerpitch');

  await as(1);
  list = await packs(ps);
  check('Léa : son pack proposé (source mine), en premier', src(list, 'pk1') === 'mine' && list[0].id === 'pk1');
  check('Léa : le pack acheté par le studio propriétaire est proposé aussi', src(list, 'pk2') === 'bought');

  // Règle provisoire : un pack acheté ne s'importe que dans les Projets du propriétaire acheteur.
  await as(1);
  const pc = await val(`select public.create_project('Projet de Léa', '', false)`);
  const inv = await val(`select public.invite_project_member($1, 'boss@studio.test')`, [pc]);
  await as(5); await q(`select public.respond_project_invitation($1, true)`, [inv]);
  check('studio invité chez Léa : son pack acheté n\'est pas proposé', !(await packs(pc)).some(k => k.id === 'pk2'));
  check('studio invité chez Léa : morceau de son pack acheté refusé', await fails(`select public.add_project_asset($1, $2::jsonb, false)`, [pc, JSON.stringify({ kind: 'track', trackId: 't2b' })], /pack que ce Projet/));

  await as(6);
  check('intrus (pas membre) : liste refusée', await fails(`select public.project_importable_packs($1)`, [ps]));
  check('fonctions internes non appelables depuis le site (authenticated, anon)',
    await val(`select not has_function_privilege('authenticated', 'public.project_pack_import_source(uuid, text)', 'execute')
                  and not has_function_privilege('anon', 'public.project_pack_importable(uuid, text)', 'execute')
                  and not has_function_privilege('authenticated', 'public.check_project_asset(uuid, jsonb)', 'execute')`) === true);
  check('liste et interrupteur appelables par un compte connecté, pas anonyme',
    await val(`select has_function_privilege('authenticated', 'public.project_importable_packs(uuid)', 'execute')
                  and not has_function_privilege('anon', 'public.project_music_import_open(uuid)', 'execute')`) === true);

  // Feu vert fermé, mais Projet créé par un admin : suit le créateur.
  await q(`update public.feature_flags set released = false where key = 'project_music_import'`);
  await as(3);
  const pa = await val(`select public.create_project('Projet admin', '', false)`);
  const inv2 = await val(`select public.invite_project_member($1, 'hugo@x.test')`, [pa]);
  await as(2); await q(`select public.respond_project_invitation($1, true)`, [inv2]);
  check('feu vert fermé, Projet d\'un admin : ouvert pour l\'invité', await val(`select public.project_music_import_open($1)`, [pa]) === true);
  check('… et Hugo y voit ses propres packs', (await packs(pa)).some(k => k.id === 'pk2' && k.source === 'mine'));

  console.log(failures ? `\n${failures} ÉCHEC(S)` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})();
