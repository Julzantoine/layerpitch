// Audit sécurité M2 (27/12, migration 20261227010000) : get_public_video_montage ne rend un montage qu'aux endroits où il est
// montré (AdReel du propriétaire, Projet, vitrine) et, pour un AdReel, sans les versions masquées dans son bloc vidéo.
// Les pages publiques restent lisibles sans compte. Base jetable PGlite.
(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('PGlite indisponible, test ignoré : ' + e.message); return; }
  const db = await freshDb();
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const U = n => '00000000-0000-0000-0000-00000000000' + n;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [U(1), U(2), U(3)]);
  await db.query(`insert into public.profiles (id) values ($1), ($2), ($3) on conflict do nothing`, [U(1), U(2), U(3)]);
  const owner = (await q(`insert into public.composer_profiles (profile_id, plan, handle) values ($1, 'pro', 'danny') returning id`, [U(1)]))[0].id;
  const other = (await q(`insert into public.composer_profiles (profile_id, plan, handle) values ($1, 'pro', 'autre') returning id`, [U(2)]))[0].id;
  await db.query(`insert into public.packs (id, owner_id, title) values ('p1', $1, 'Pack')`, [owner]);
  await db.query(`insert into public.video_captures (id, owner_id, pack_id, title) values ('cap1', $1, 'p1', 'Traversée')`, [owner]);
  await db.query(`insert into public.composer_videos (id, owner_id, kind, title, base, file) values
    ('v1', $1, 'capture_export', 'M1', 'https://media.example/video/v1/', 'export.mp4'),
    ('v2', $1, 'capture_export', 'M2', 'https://media.example/video/v2/', 'export.mp4'),
    ('v3', $1, 'capture_export', 'M3', 'https://media.example/video/v3/', 'export.mp4')`, [owner]);
  await db.query(`update public.video_captures set last_export_video_id = 'v1' where id = 'cap1'`);
  await db.query(`insert into public.video_capture_versions (id, capture_id, owner_id, title, last_export_video_id, created_at) values
    ('ver2', 'cap1', $1, 'Musique 2', 'v2', now() - interval '2 min'), ('ver3', 'cap1', $1, 'Musique 3', 'v3', now() - interval '1 min')`, [owner]);

  const keysAs = async (who) => {
    await as(who);
    if (!who) await db.exec('set role anon'); else await db.exec('set role authenticated');
    const m = (await q(`select public.get_public_video_montage('cap1') as m`))[0].m;
    await db.exec('reset role');
    return m ? m.versions.map(v => v.key).join(',') : null;
  };
  const reel = (id, ownerId, videos) => db.query(`insert into public.ad_reels (id, owner_id, label, blocks) values ($1, $2, 'R', $3::jsonb)`,
    [id, ownerId, JSON.stringify([{ id: 'b', type: 'video', videos }])]);

  check('montage montré nulle part : rien pour un visiteur', await keysAs(null) === null);
  check('…ni pour un autre compte', await keysAs(2) === null);
  check('le propriétaire voit toutes ses versions (Backstage, atelier)', await keysAs(1) === 'original,ver2,ver3');

  await reel('r-autre', other, [{ source: 'library', montageId: 'cap1' }]);
  check('l’identifiant collé dans l’AdReel d’un autre compte ne débloque rien', await keysAs(null) === null);

  await reel('r1', owner, [{ source: 'library', montageId: 'cap1', hiddenVersions: ['ver2'] }]);
  check('AdReel du propriétaire : lisible sans compte, version masquée absente', await keysAs(null) === 'original,ver3');
  check('…pareil pour un autre compte connecté', await keysAs(2) === 'original,ver3');

  await reel('r2', owner, [{ source: 'library', montageId: 'cap1', hiddenVersions: ['ver3', 'original'] }]);
  // r1 masque ver2, r2 masque ver3 et original : chaque version est visible dans au moins un des deux.
  check('deux emplacements : une version masquée à un seul endroit reste lisible (union)', await keysAs(null) === 'original,ver2,ver3');
  await db.query(`update public.ad_reels set blocks = $1::jsonb where id = 'r1' and owner_id = $2`, [JSON.stringify([{ id: 'b', type: 'video', videos: [{ montageId: 'cap1', hiddenVersions: ['ver2', 'ver3'] }] }]), owner]);
  // r1 masque maintenant ver2 et ver3, r2 masque ver3 et original : ver3 est masquée partout.
  check('masquée partout : jamais rendue', await keysAs(null) === 'original,ver2');
  await db.query(`update public.ad_reels set blocks = $1::jsonb where id = 'r1' and owner_id = $2`, [JSON.stringify([{ id: 'b', type: 'video', videos: [{ montageId: 'cap1', hiddenVersions: 'pas une liste' }] }]), owner]);
  check('liste de masquage illisible : traitée comme vide (rien ne casse)', await keysAs(null) === 'original,ver2,ver3');
  await db.query(`delete from public.ad_reels where owner_id = $1`, [owner]);
  check('retiré des AdReels : de nouveau rien pour un visiteur', await keysAs(null) === null);

  // Projet : ses membres voient le montage déposé ; un visiteur non.
  const P = '11111111-1111-1111-1111-111111111111';
  await db.query(`insert into public.projects (id, title, owner_kind, owner_profile_id, created_by) values ($1, 'Jeu', 'composer', $2, $2)`, [P, U(1)]);
  await db.query(`insert into public.project_members (project_id, email, profile_id, status, joined_at) values ($1, 'membre@x.test', $2, 'active', now())`, [P, U(3)]);
  const A = (await q(`insert into public.project_assets (project_id, kind, origin, title, montage_id) values ($1, 'montage', 'layerpitch', 'Traversée', 'cap1') returning id`, [P]))[0].id;
  check('membre du Projet où le montage est déposé : toutes les versions', await keysAs(3) === 'original,ver2,ver3');
  check('Projet seul : toujours rien pour un visiteur', await keysAs(null) === null);

  // Vitrine qui montre le montage : publiée pour les joueurs, ou ouverte avec son jeton secret. Un brouillon ne débloque rien.
  const TOK = 'jeton-secret-de-vitrine-0123456789';
  await db.query(`insert into public.project_vitrines (project_id, slug, blocks, secret_token) values ($1, 'jeu', $2::jsonb, $3)`, [P, JSON.stringify([{ id: 'b', type: 'video', assetIds: [A] }]), TOK]);
  check('vitrine en brouillon : rien pour un visiteur', await keysAs(null) === null);
  const withToken = async (tok) => { await as(null); await db.exec('set role anon');
    const m = (await q(`select public.get_public_video_montage('cap1', $1) as m`, [tok]))[0].m; await db.exec('reset role');
    return m ? m.versions.map(v => v.key).join(',') : null; };
  check('vitrine ouverte avec son jeton : toutes les versions, sans compte', await withToken(TOK) === 'original,ver2,ver3');
  check('mauvais jeton : rien', await withToken('jeton-faux-0000000000000000') === null);
  await db.query(`update public.project_vitrines set published = true where project_id = $1`, [P]);
  check('vitrine publiée pour les joueurs : lisible sans compte ni jeton', await keysAs(null) === 'original,ver2,ver3');
  await db.query(`update public.project_assets set retired_at = now() where id = $1`, [A]);
  check('dépôt retiré du Projet : la vitrine ne le rend plus', await keysAs(null) === null);

  // Projet de démo publique (projet.html sans compte, get_public_demo) : le montage déposé reste lisible.
  const D = '22222222-2222-2222-2222-222222222222';
  await db.query(`insert into public.projects (id, title, owner_kind, owner_profile_id, created_by, public_demo) values ($1, 'Démo', 'composer', $2, $2, true)`, [D, U(1)]);
  await db.query(`insert into public.project_assets (project_id, kind, origin, title, montage_id) values ($1, 'montage', 'layerpitch', 'Traversée', 'cap1')`, [D]);
  check('Projet de démo publique : montage lisible sans compte', await keysAs(null) === 'original,ver2,ver3');

  check('montage inconnu : rien', (await q(`select public.get_public_video_montage('nope') as m`))[0].m === null);

  console.log(failures ? `\n${failures} ÉCHEC(S)` : '\nALL CHECKS PASSED');
  if (failures) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
