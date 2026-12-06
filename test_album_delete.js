// Supprimer un album, côté base (migration 20261201020000) : supprimé s'il n'a pas d'acheteur, archivé sinon. PGlite jetable.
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
  const fails = async (sql, args) => { try { await db.query(sql, args); return false; } catch (e) { return true; } };
  for (const n of [1, 2, 3]) { await db.query(`insert into auth.users (id) values ($1)`, [U(n)]); await db.query(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); }
  await db.query(`insert into public.albums (id, title, seller_id, seller_role, buyable) values ('vide', 'Sans acheteur', $1, 'composer', true), ('vendu', 'Déjà obtenu', $1, 'composer', true)`, [U(1)]);
  await db.query(`insert into public.album_purchases (album_id, buyer_id, is_test) values ('vendu', $1, true)`, [U(2)]);
  await as(3);
  check('un autre compte ne peut pas supprimer', await fails(`select public.delete_album('vide')`));
  await as(1);
  check('album inconnu refusé', await fails(`select public.delete_album('nope')`));
  check('sans acheteur : supprimé pour de bon', (await db.query(`select public.delete_album('vide') as r`)).rows[0].r === 'deleted' && (await db.query(`select 1 from public.albums where id = 'vide'`)).rows.length === 0);
  check('avec acheteur : archivé', (await db.query(`select public.delete_album('vendu') as r`)).rows[0].r === 'archived');
  const row = (await db.query(`select archived_at, buyable, shop_listed from public.albums where id = 'vendu'`)).rows[0];
  check('… retiré de la vente et de la boutique, daté', !!row.archived_at && row.buyable === false && row.shop_listed === false);
  check('… et l\'achat du fan est intact', (await db.query(`select 1 from public.album_purchases where album_id = 'vendu' and buyer_id = $1`, [U(2)])).rows.length === 1);
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
