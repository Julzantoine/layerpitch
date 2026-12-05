// Cartes dans les AdReels (migration 20261205010000) : publications datées, modes « dernière » / « toutes », droits d'écoute. Base jetable PGlite.
(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('PGlite indisponible, test ignoré : ' + e.message); return; }
  const db = await freshDb();
  const U = n => '00000000-0000-0000-0000-00000000000' + n;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const one = async (sql, args) => Object.values((await db.query(sql, args)).rows[0])[0];
  const fails = async (sql, args) => { try { await db.query(sql, args); return false; } catch (e) { return true; } };
  await db.query(`insert into auth.users (id) values ($1), ($2)`, [U(1), U(2)]);
  await db.query(`insert into public.profiles (id) values ($1), ($2) on conflict do nothing`, [U(1), U(2)]);
  const owner = await one(`insert into public.composer_profiles (profile_id, plan, handle) values ($1, 'pro', 'danny') returning id`, [U(1)]);
  await db.query(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  const project = await one(`insert into public.projects (title, owner_kind, owner_profile_id, created_by) values ('Jeu', 'composer', $1, $1) returning id`, [U(1)]);
  await db.query(`insert into public.tracks (id, owner_id, title, mode, protected) values ('t1', $1, 'Un', 'static', true), ('t2', $1, 'Deux', 'static', true)`, [owner]);
  const mapData = (track, extra) => JSON.stringify(Object.assign({ nodes: [{ id: 'n1', type: 'place', x: 0, y: 0, label: 'Porte', note: 'SECRET', sounds: { main: [{ kind: 'track', id: track, title: 'x' }] } }], edges: [] }, extra));
  const sub = await one(`insert into public.project_maps (project_id, title, data) values ($1, 'Château', $2) returning id`, [project, mapData('t1')]);
  const root = await one(`insert into public.project_maps (project_id, title, data) values ($1, 'Monde', $2) returning id`, [project, mapData('t1', { zones: [{ id: 'z', link: sub }] })]);
  await as(1);
  await db.query(`select public.publish_project_map($1, 'Maquette')`, [root]);
  check('publier sans changement est refusé', await fails(`select public.publish_project_map($1, '')`, [root]));
  await db.query(`update public.project_maps set data = $2 where id = $1`, [root, mapData('t2')]);
  let list = await one(`select public.list_map_publications($1)`, [root]);
  check('repère « modifications non publiées »', list.dirty === true && list.publications.length === 1);
  await db.query(`select public.publish_project_map($1, 'Finale')`, [root]);
  list = await one(`select public.list_map_publications($1)`, [root]);
  check('à jour après publication', list.dirty === false && list.publications.length === 2);

  const setBlock = versions => db.query(`insert into public.ad_reels (owner_id, id, label, lang, blocks) values ($1, 'main', 'A', 'fr', $2)
    on conflict (owner_id, id) do update set blocks = excluded.blocks`, [owner, JSON.stringify([{ id: 'b1', type: 'map', mapId: root, versions }])]);
  const get = pub => one(`select public.get_public_map($1, 'main', 'b1', $2)`, [owner, pub || null]);
  const hears = id => one(`select public.can_hear_track($1)`, [id]);
  await as(0);
  check('sans bloc, rien n’est écoutable', !(await hears('t1')) && !(await hears('t2')));
  await setBlock('latest');
  let r = await get(list.publications[1].id);
  check('dernière version : l’ancienne ne peut pas être demandée', r.ok && r.versions.length === 1 && r.publication.id === list.publications[0].id && r.versions[0].label === '');
  check('les notes internes ne sont jamais publiées', !JSON.stringify(r).includes('SECRET'));
  check('dernière version : seuls ses sons sont écoutables', (await hears('t2')) && !(await hears('t1')));
  await setBlock('all');
  r = await get(list.publications[1].id);
  check('toutes : l’ancienne se choisit, avec sa sous-carte', r.versions.length === 2 && r.publication.id === list.publications[1].id && r.publication.maps.length === 2);
  check('toutes : les sons des anciennes sont écoutables', await hears('t1'));
  await as(1);
  await db.query(`select public.set_map_publication($1, 'Maquette', true)`, [list.publications[1].id]);
  await as(0);
  r = await get(list.publications[1].id);
  check('une publication masquée n’est plus rendue ni écoutable', !r.ok && !(await hears('t1')));
  await as(2);
  check('un autre compte ne publie pas', await fails(`select public.publish_project_map($1, '')`, [root]));
  console.log(failures ? failures + ' échec(s)' : 'Tout est bon');
  process.exit(failures ? 1 : 0);
})();
