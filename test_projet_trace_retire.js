// Trace « Retiré par le compositeur » (audit robustesse I5, migration 20261209050000) : un morceau ou un pack supprimé reste dans la réserve du
// Projet, converti en objet « note » marqué retiré (notes et épingles gardées) ; caché tant que le feu vert est fermé. Base jetable PGlite.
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
  const mk = async (n, email) => { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); };

  await mk(1, 'compo@x.test'); await mk(2, 'marie@x.test'); await mk(3, 'admin@x.test');
  const c1 = (await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro') returning id`, [U(1)]))[0].id;
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(2)]);
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(3)]);
  await q(`insert into public.admins (profile_id) values ($1)`, [U(3)]);
  await q(`update public.feature_flags set released = true where key in ('projects', 'studio_space')`);
  await q(`update public.feature_flags set released = false where key in ('project_retired_trace')`); // ouverts à tous le 18/12 (migration 20261218110000) : on les referme ici pour tester le feu vert fermé
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('t1', $1, 'Thème forêt', 'static'), ('t2', $1, 'Autre', 'static')`, [c1]);
  await q(`insert into public.packs (id, owner_id, title, price_eur_cents) values ('pk1', $1, 'Pack forêt', 1000)`, [c1]);

  await as(1);
  const pid = await val(`select public.create_project('Jeu forêt')`);
  for (const [n, email] of [[2, 'marie@x.test'], [3, 'admin@x.test']]) {
    const inv = await val(`select public.invite_project_member($1, $2)`, [pid, email]);
    await as(n); await q(`select public.respond_project_invitation($1, true)`, [inv]); await as(1);
  }
  const add = (payload, pin) => val(`select public.add_project_asset($1, $2::jsonb, $3)`, [pid, JSON.stringify(payload), !!pin]).then(r => r.id);
  const a1 = await add({ kind: 'track', trackId: 't1' }, true);
  const a2 = await add({ kind: 'track', trackId: 't2' }, true);
  const ap = await add({ kind: 'pack', packId: 'pk1', title: 'Mon pack' }, true);
  const an = await add({ kind: 'note', title: 'Une note', body: 'texte' }, true);
  await q(`select public.add_project_annotation($1, 'asset', $2, null, 'Garder ce thème')`, [pid, a1]);
  const content = async n => { await as(n); return (await q(`select public.get_project_content($1) as c`, [pid]))[0].c; };
  const find = (c, id) => c.assets.find(a => a.id === id);

  await q(`update public.feature_flags set released = true where key = 'level_map'`);
  const mapData = refs => ({ nodes: [{ id: 'n1', type: 'start', x: 0, y: 0, sounds: { main: refs.map(id => ({ kind: 'asset', id })) } }], edges: [] });
  const saveMap = (p, data, id) => val(`select public.save_project_map($1, $2::jsonb)`, [p, JSON.stringify({ id, title: 'Niveau', data })]);
  const vit = blocks => ({ title: 'OST', published: false, blocks });
  const saveVit = (p, v) => val(`select public.save_project_vitrine($1, $2::jsonb)`, [p, JSON.stringify(v)]);
  const refused = async f => { try { await f(); return false; } catch (e) { return /pas dans ce Projet/.test(e.message); } };
  const mapId = (await saveMap(pid, mapData([a1, a2]))).id;
  const blocks = [{ id: 't', type: 'tracks', assetIds: [a1, a2] }, { id: 'p', type: 'packs', assetIds: [ap] }];
  const vid = (await saveVit(pid, vit(blocks))).id;

  check('avant suppression : le morceau compte pour 1 Projet', await val(`select public.my_catalog_item_projects('track', 't1')`) === 1);
  check('avant suppression : le pack compte pour 1 Projet', await val(`select public.my_catalog_item_projects('pack', 'pk1')`) === 1);
  await as(2);
  check('un autre compte ne voit pas le décompte', await val(`select public.my_catalog_item_projects('track', 't1')`) === 0);
  await as(1);

  const res = await val(`select public.delete_my_track('t1')`);
  check('le morceau est bien supprimé', res === 'deleted' && (await q(`select 1 from public.tracks where id = 't1'`)).length === 0);
  const row = (await q(`select kind, retired_kind, retired_at, track_id, title from public.project_assets where id = $1`, [a1]))[0];
  check('l’objet du Projet est gardé, converti en note retirée, avec son titre', !!row && row.kind === 'note' && row.retired_kind === 'track' && !!row.retired_at && row.track_id === null && row.title === 'Thème forêt');
  check('les autres objets (autre morceau, note) ne bougent pas', (await q(`select kind from public.project_assets where id = $1`, [a2]))[0].kind === 'track' && (await q(`select kind from public.project_assets where id = $1`, [an]))[0].kind === 'note');
  check('la note laissée sur le morceau est gardée', (await q(`select 1 from public.project_annotations where target_type = 'asset' and target_id = $1`, [a1])).length === 1);
  check('l’épingle du Moodboard est gardée', (await q(`select 1 from public.project_moodboard_pins where asset_id = $1`, [a1])).length === 1);

  let c = await content(2);
  check('feu vert fermé : un membre ordinaire ne voit pas l’objet retiré', !find(c, a1) && !!find(c, a2) && !c.moodboard.includes(a1));
  c = await content(3);
  check('feu vert fermé : l’admin le voit, marqué retiré', !!find(c, a1) && find(c, a1).retiredKind === 'track' && !!find(c, a1).retiredAt && find(c, a1).title === 'Thème forêt');
  check('l’admin voit ses notes et son épingle', find(c, a1).notes === 1 && find(c, a1).pinned === true && c.moodboard.includes(a1));
  check('un objet ordinaire n’a pas de marque « retiré »', find(c, a2).retiredAt === null && find(c, an).retiredAt === null);
  await q(`update public.feature_flags set released = true where key = 'project_retired_trace'`);
  c = await content(2);
  check('feu vert ouvert : le membre ordinaire le voit aussi', !!find(c, a1) && c.moodboard.includes(a1));

  await as(1);
  await val(`select public.delete_my_pack('pk1')`);
  const rp = (await q(`select kind, retired_kind, pack_id, title from public.project_assets where id = $1`, [ap]))[0];
  check('pack supprimé : trace gardée (titre du Projet conservé)', !!rp && rp.kind === 'note' && rp.retired_kind === 'pack' && rp.pack_id === null && rp.title === 'Mon pack');

  check('carte qui cite le morceau retiré : toujours enregistrable', !!(await saveMap(pid, mapData([a1, a2]), mapId)).id);
  check('vitrine qui cite le morceau et le pack retirés : toujours enregistrable', !!(await saveVit(pid, Object.assign(vit(blocks), { id: vid, subtitle: 'retouche' }))).id);
  const shown = (await val(`select public.get_vitrine(p_id => $1)`, [vid])).assets;
  check('la page de la vitrine ne renvoie rien des objets retirés', !shown[a1] && !shown[ap] && !!shown[a2]);
  const ghost = U(999);
  check('carte : une nouvelle référence inconnue reste refusée', await refused(() => saveMap(pid, mapData([a1, ghost]), mapId)));
  check('vitrine : une nouvelle référence inconnue reste refusée', await refused(() => saveVit(pid, Object.assign(vit([{ id: 't', type: 'tracks', assetIds: [ghost] }]), { id: vid }))));
  check('vitrine : un objet retiré ne passe pas dans un bloc d’un autre type', await refused(() => saveVit(pid, Object.assign(vit([{ id: 'ph', type: 'photo', assetIds: [a1] }]), { id: vid }))));
  const other = await val(`select public.create_project('Autre jeu')`);
  check('un autre Projet ne peut pas citer l’objet retiré', await refused(() => saveMap(other, mapData([a1]))) && await refused(() => saveVit(other, vit(blocks))));

  await as(2);
  await q(`select public.delete_project_asset($1)`, [a1]);
  check('un membre peut supprimer la trace', (await q(`select 1 from public.project_assets where id = $1`, [a1])).length === 0);
  check('plus aucun lien vers le morceau ni le pack supprimés', (await q(`select 1 from public.project_assets where track_id = 't1' or pack_id = 'pk1'`)).length === 0);

  check('trace effacée : la carte et la vitrine restent enregistrables', !!(await saveMap(pid, mapData([a1, a2]), mapId)).id && !!(await saveVit(pid, Object.assign(vit(blocks), { id: vid }))).id);

  console.log(failures ? failures + ' échec(s)' : 'Tous les tests passent.');
  process.exit(failures ? 1 : 0);
})();
