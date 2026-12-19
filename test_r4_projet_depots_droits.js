// Lot R4 (migration 20261218170000) : empreinte des fichiers, envois interrompus libérés, suppression d'un objet réservée à son auteur et à
// l'administrateur du Projet, ancien membre sans modification de ses messages, droits « anon » retirés, canal temps réel privé, limites de
// longueur, noms affichés (caractères invisibles, ressemblances), copie de démo (usage, réponses). Base jetable PGlite.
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
  const val = async (sql, args) => Object.values((await q(sql, args))[0] || {})[0];
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [U(n)]);
  const fails = async (sql, args) => { try { await db.query(sql, args); return null; } catch (e) { return e.message; } };
  for (const n of [1, 2, 3]) {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), `u${n}@x.test`]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
    await q(`update public.profiles set onboarding_completed = true, lang = 'fr' where id = $1`, [U(n)]);
    await q(`insert into public.composer_profiles (profile_id, handle, plan) values ($1, $2, 'pro')`, [U(n), 'h' + n]);
  }
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await q(`update public.feature_flags set released = true where key in ('projects', 'project_sections', 'example_project')`);
  await as(1);
  const p = await val(`select public.create_project('Un')`);
  for (const n of [2, 3]) await q(`insert into public.project_members (project_id, email, profile_id, status, joined_at) values ($1, $2, $3, 'active', now())`, [p, `u${n}@x.test`, U(n)]);

  // ---- 1. Empreinte du contenu
  const HASH_A = 'a'.repeat(64), HASH_B = 'b'.repeat(64);
  const f1 = await val(`select public.reserve_project_file($1, 'porte.wav', 1000)`, [p]);
  await q(`select public.complete_project_file($1)`, [f1.fileId]); // ancien appel à un seul argument (onglet resté sur l'ancienne version)
  check('un onglet resté sur l\'ancienne version termine son envoi sans empreinte', (await val(`select status from public.project_files where id = $1`, [f1.fileId])) === 'ready');
  const f2 = await val(`select public.reserve_project_file($1, 'porte.wav', 1000)`, [p]);
  await q(`select public.complete_project_file($1, $2)`, [f2.fileId, HASH_A]);
  const hs = await val(`select public.project_file_hashes($1)`, [p]);
  check('l\'empreinte est gardée avec la taille, et seulement pour les fichiers qui en ont', hs[f2.fileId] && hs[f2.fileId].hash === HASH_A && hs[f2.fileId].size === 1000 && !hs[f1.fileId]);
  check('une empreinte mal formée est ignorée', await (async () => {
    const f = await val(`select public.reserve_project_file($1, 'x.wav', 10)`, [p]);
    await q(`select public.complete_project_file($1, 'pas-une-empreinte')`, [f.fileId]);
    return (await val(`select content_hash from public.project_files where id = $1`, [f.fileId])) === null;
  })());
  await as(2);
  check('un membre lit les empreintes', Object.keys(await val(`select public.project_file_hashes($1)`, [p])).length === 1);
  await q(`insert into auth.users (id, email) values ($1, 'out@x.test')`, [U(9)]);
  await as(9);
  check('un étranger ne lit pas les empreintes', !!(await fails(`select public.project_file_hashes($1)`, [p])));
  await as(1);

  const f9 = await val(`select public.reserve_project_file($1, 'z.wav', 10)`, [p]);
  await as(2);
  check('un autre membre ne termine pas l\'envoi d\'un fichier qu\'il n\'a pas envoyé', !!(await fails(`select public.complete_project_file($1, $2)`, [f9.fileId, 'c'.repeat(64)])) && (await val(`select status from public.project_files where id = $1`, [f9.fileId])) === 'uploading');
  await as(1);
  await q(`select public.complete_project_file($1, $2)`, [f9.fileId, 'c'.repeat(64)]);
  await q(`select public.complete_project_file($1, $2)`, [f9.fileId, 'd'.repeat(64)]);
  check('l\'auteur la pose une fois ; un fichier prêt n\'est jamais réécrit', (await val(`select content_hash from public.project_files where id = $1`, [f9.fileId])) === 'c'.repeat(64));
  check('canal privé : identifiant en majuscules accepté', (await val(`select public.realtime_project_topic_ok('projet-prive:' || upper($1::text))`, [p])) === true);

  // ---- 2. Envois interrompus
  const stale = await val(`select public.reserve_project_file($1, 'vieux.wav', 5000)`, [p]);
  await q(`update public.project_files set created_at = now() - interval '4 hours' where id = $1`, [stale.fileId]);
  const fresh = await val(`select public.reserve_project_file($1, 'recent.wav', 5000)`, [p]);
  const next = await val(`select public.reserve_project_file($1, 'suite.wav', 10)`, [p]);
  check('un envoi interrompu depuis plus de 3 h n\'est plus compté et son chemin est rendu', (await val(`select count(*)::int from public.project_files where id = $1`, [stale.fileId])) === 0 && fresh.stalePaths.includes(stale.path));
  check('un envoi récent est gardé', (await val(`select count(*)::int from public.project_files where id = $1`, [fresh.fileId])) === 1 && !fresh.stalePaths.includes(fresh.path) && !next.stalePaths.includes(fresh.path));
  const asset = await val(`select public.add_project_asset($1, $2::jsonb)`, [p, JSON.stringify({ kind: 'audio', fileId: f2.fileId, title: 'porte' })]);
  await q(`update public.project_files set created_at = now() - interval '9 hours', status = 'uploading' where id = $1`, [f2.fileId]);
  check('un fichier déjà utilisé par un objet n\'est jamais purgé', (await val(`select array_length(public.purge_stale_project_uploads(), 1)`)) === null && (await val(`select count(*)::int from public.project_files where id = $1`, [f2.fileId])) === 1);
  await q(`update public.project_files set status = 'ready' where id = $1`, [f2.fileId]);

  // ---- 3a. Suppression d'un objet : auteur ou administrateur
  await as(2);
  const note = (await val(`select public.add_project_asset($1, '{"kind":"note","title":"À moi","body":"x"}'::jsonb)`, [p])).id;
  await as(3);
  check('un membre ne supprime pas l\'objet d\'un autre', /auteur/.test(await fails(`select public.delete_project_asset($1)`, [note]) || ''));
  check('l\'objet est toujours là', (await val(`select count(*)::int from public.project_assets where id = $1`, [note])) === 1);
  await as(2);
  await q(`select public.delete_project_asset($1)`, [note]);
  check('l\'auteur supprime son objet', (await val(`select count(*)::int from public.project_assets where id = $1`, [note])) === 0);
  const note2 = (await val(`select public.add_project_asset($1, '{"kind":"note","title":"Autre","body":"x"}'::jsonb)`, [p])).id;
  await as(1);
  await q(`select public.delete_project_asset($1)`, [note2]);
  check('l\'administrateur du Projet supprime l\'objet d\'un membre', (await val(`select count(*)::int from public.project_assets where id = $1`, [note2])) === 0);

  const tr1 = (await val(`select public.add_project_asset($1, '{"kind":"note","title":"Trace","body":"x"}'::jsonb)`, [p])).id;
  await q(`update public.project_assets set retired_at = now(), retired_kind = 'track' where id = $1`, [tr1]);
  await as(3);
  await q(`select public.delete_project_asset($1)`, [tr1]);
  check('la trace d\'un objet retiré est effaçable par n\'importe quel membre', (await val(`select count(*)::int from public.project_assets where id = $1`, [tr1])) === 0);
  await as(1);

  // ---- 3b. Ancien membre et messages
  await as(3);
  const msg = await val(`select public.post_project_message($1, 'Salut')`, [p]);
  await q(`select public.edit_project_message($1, 'Salut à tous')`, [msg]);
  check('un membre modifie son message', (await val(`select body from public.project_messages where id = $1`, [msg])) === 'Salut à tous');
  await q(`update public.project_members set status = 'removed' where project_id = $1 and profile_id = $2`, [p, U(3)]).catch(() => {});
  const st = await val(`select status from public.project_members where project_id = $1 and profile_id = $2`, [p, U(3)]);
  if (st === 'active') await q(`delete from public.project_members where project_id = $1 and profile_id = $2`, [p, U(3)]);
  check('un ancien membre ne modifie plus son message', !!(await fails(`select public.edit_project_message($1, 'Piraté')`, [msg])));
  check('un ancien membre ne supprime plus son message', !!(await fails(`select public.delete_project_message($1)`, [msg])));
  check('le message est intact', (await val(`select body from public.project_messages where id = $1`, [msg])) === 'Salut à tous');
  await as(1);
  await q(`select public.delete_project_message($1)`, [msg]);
  check('l\'administrateur supprime toujours un message', (await val(`select count(*)::int from public.project_messages where id = $1`, [msg])) === 0);

  // ---- 3c. anon / 3d. canal privé
  const can = async (fn, role) => (await val(`select has_function_privilege($1, $2, 'execute')`, [role, fn]));
  for (const fn of ['public.project_assets_usage(uuid)', 'public.set_assets_usage(uuid, uuid[], text)', 'public.project_file_hashes(uuid)', 'public.complete_project_file(uuid, text)', 'public.set_my_identity(text, text)']) {
    check('anon ne peut pas appeler ' + fn, !(await can(fn, 'anon')) && (await can(fn, 'authenticated')));
  }
  await as(2);
  check('membre : le canal privé du Projet est autorisé', (await val(`select public.realtime_project_topic_ok($1)`, ['projet-prive:' + p])) === true);
  await as(9);
  check('étranger : canal refusé', (await val(`select public.realtime_project_topic_ok($1)`, ['projet-prive:' + p])) === false);
  check('sujet mal formé : refusé', (await val(`select public.realtime_project_topic_ok('projet-prive:abc')`)) === false && (await val(`select public.realtime_project_topic_ok('project:' || $1::text)`, [p])) === false);

  // ---- 4. Longueurs et noms
  await as(1);
  check('description d\'objet trop longue refusée', /trop long/.test(await fails(`select public.add_project_asset($1, jsonb_build_object('kind', 'note', 'title', 'T', 'body', repeat('a', 10001)))`, [p]) || ''));
  const big = (await val(`select public.add_project_asset($1, jsonb_build_object('kind', 'note', 'title', 'Ok', 'body', repeat('a', 10000)))`, [p])).id;
  check('10 000 caractères passent', !!big);
  check('mise à jour trop longue refusée', /trop long/.test(await fails(`select public.update_project_asset($1, jsonb_build_object('body', repeat('b', 10001)))`, [big]) || ''));
  check('titre de Projet trop long refusé', /Titre trop long/.test(await fails(`select public.create_project(repeat('t', 121))`) || ''));
  check('description de Projet trop longue refusée', /trop longue/.test(await fails(`select public.update_project($1, 'Un', repeat('d', 4001))`, [p]) || ''));
  await q(`select public.update_project($1, 'Un', 'courte')`, [p]);
  check('un ancien texte plus long ne bloque pas une autre mise à jour', await (async () => {
    await q(`alter table public.project_assets disable trigger project_assets_text_limits`);
    await q(`update public.project_assets set body = repeat('z', 12000) where id = $1`, [big]);
    await q(`alter table public.project_assets enable trigger project_assets_text_limits`);
    await q(`select public.update_project_asset($1, '{"title":"Nouveau titre"}'::jsonb)`, [big]);
    return (await val(`select title from public.project_assets where id = $1`, [big])) === 'Nouveau titre';
  })());

  const id1 = await val(`select public.set_my_identity($1)`, ['Ana\u200B Dupont\u202E\u2060']);
  check('les caractères invisibles sont retirés du nom', id1.name === 'Ana Dupont');
  check('un nom fait seulement de caractères invisibles est refusé', /manquant/.test(await fails(`select public.set_my_identity($1)`, ['\u200B\u200D\uFEFF']) || ''));
  check('une mise à jour directe du profil avec un nom invisible est refusée', !!(await fails(`update public.profiles set display_name = $2 where id = $1`, [U(1), 'Bob\u200B'])));
  await as(2);
  const id2 = await val(`select public.set_my_identity($1)`, ['ANA  dupont']);
  check('un nom qui ressemble à celui d\'un autre membre est signalé (sans refus)', id2.name === 'ANA dupont' && id2.similar.includes('Ana Dupont'));
  check('le nom est bien enregistré malgré la ressemblance', (await val(`select display_name from public.profiles where id = $1`, [U(2)])) === 'ANA dupont');
  const id3 = await val(`select public.set_my_identity($1)`, ['Zoé']);
  check('un nom sans ressemblance n\'est pas signalé', id3.similar.length === 0);
  await as(9);
  const id9 = await val(`select public.set_my_identity($1)`, ['Ana Dupont']);
  check('une ressemblance avec quelqu\'un qui ne partage aucun Projet n\'est pas signalée', id9.similar.length === 0);

  // ---- 5. Copie de la démo : usage et réponses
  await as(1);
  const c1 = await val(`select id from public.composer_profiles where profile_id = $1`, [U(1)]);
  const src = await val(`select public.create_project('Démo')`);
  const fa = await val(`select public.reserve_project_file($1, 'bruit.wav', 100)`, [src]);
  await q(`select public.complete_project_file($1)`, [fa.fileId]);
  const sfxA = (await val(`select public.add_project_asset($1, $2::jsonb)`, [src, JSON.stringify({ kind: 'audio', fileId: fa.fileId, title: 'bruit' })])).id;
  await q(`select public.set_assets_usage($1, $2::uuid[], 'sfx')`, [src, [sfxA]]);
  const noteTarget = (await val(`select public.add_project_asset($1, '{"kind":"note","title":"Cible","body":"."}'::jsonb)`, [src])).id;
  const top = await val(`select public.add_project_annotation($1, 'asset', $2, null, 'Une note')`, [src, noteTarget]);
  const topId = top && top.id ? top.id : top;
  await q(`select public.add_project_reply($1, 'Une réponse')`, [topId]);
  await q(`select public.set_public_demo($1, true)`, [src]);
  await as(2);
  const copy = (await val(`select public.seed_my_demo_project()`)).projectId;
  const cp = await q(`select a.usage, a.title from public.project_assets a where a.project_id = $1`, [copy]);
  check('le classement Sfx est gardé dans la copie', cp.find(a => a.title === 'bruit') && cp.find(a => a.title === 'bruit').usage === 'sfx');
  const ann = await q(`select parent_id, body from public.project_annotations where project_id = $1 order by created_at, body`, [copy]);
  const reply = ann.find(a => a.body === 'Une réponse'), head = await q(`select id from public.project_annotations where project_id = $1 and body = 'Une note'`, [copy]);
  check('la réponse reste une réponse dans la copie', reply && reply.parent_id && head.length === 1 && reply.parent_id === head[0].id);

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
