// Historique des versions audio (migration 20261205010000) : lignée d'un fichier, réglages gardés, retour à une version, 10 anciennes
// au plus, note, place prise, vidage, droits (admin tant que le feu vert est fermé). Base jetable PGlite.
(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('FAIL - PGlite absent : lancer « npm install » une fois (' + e.message + ')'); process.exit(1); }
  const db = await freshDb();
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const one = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const fails = async (sql, args) => { try { await db.query(sql, args); return false; } catch (e) { return true; } };
  const U = n => '00000000-0000-0000-0000-00000000000' + n;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const owners = [];
  for (const n of [1, 2]) {
    await db.query(`insert into auth.users (id) values ($1)`, [U(n)]);
    await db.query(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
    owners[n] = (await q(`insert into public.composer_profiles (profile_id, handle) values ($1, $2) returning id`, [U(n), 'c' + n]))[0].id;
  }
  await db.query(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await db.query(`insert into public.tracks (id, owner_id, title, mode, layers, loops) values ('t1', $1, 'T', 'vertical',
    '[{"label":"Basse","file":"a.ogg","duration":12,"gain":0.8,"originalFileName":"basse v1.wav"}]',
    '[{"file":"l.ogg","bars":4,"transition":{"file":"tr.ogg","bars":2}}]')`, [owners[1]]);
  await db.query(`insert into public.segment_slots (id, track_id, alternatives) values ('s1', 't1', '[{"file":"alt.ogg","bars":8}]')`);
  await db.query(`insert into public.sfx_library (id, owner_id, title, alternatives) values ('x1', $1, 'S', '[{"file":"p.ogg","volumeDb":-3}]')`, [owners[1]]);
  const rec = (kind, id, oldF, newF) => one(`select public.record_audio_version($1, $2, $3, $4, 'nouveau.wav', 100, 50)`, [kind, id, oldF, newF]);
  const list = (kind, id) => one(`select public.list_audio_versions($1, $2)`, [kind, id]);
  const setLayer = file => db.query(`update public.tracks set layers = jsonb_set(layers, '{0,file}', to_jsonb($1::text)) where id = 't1'`, [file]);

  await as(1);
  await rec('track', 't1', 'a.ogg', 'b.ogg'); await setLayer('b.ogg');
  let v = await list('track', 't1');
  const old = v.find(x => x.file === 'a.ogg'), cur = v.find(x => x.file === 'b.ogg');
  check('remplacement : deux versions d’une même lignée, la nouvelle en place', v.length === 2 && old.lineage === cur.lineage && old.replacedAt && !cur.replacedAt);
  check('ancienne : réglages et nom d’origine lus en base, date de mise en ligne inconnue', old.settings.duration === 12 && old.settings.gain === 0.8 && !old.settings.file && old.originalName === 'basse v1.wav' && old.createdAt === null && Number(old.sizeBytes) === 50);
  check('nouvelle : datée, avec nom et taille', cur.createdAt && cur.originalName === 'nouveau.wav' && Number(cur.sizeBytes) === 100);

  await rec('track', 't1', 'b.ogg', 'a.ogg'); await setLayer('a.ogg');
  v = await list('track', 't1');
  check('retour à la version : a en place, b dans l’historique, rien en double', v.length === 2 && !v.find(x => x.file === 'a.ogg').replacedAt && !!v.find(x => x.file === 'b.ogg').replacedAt);

  await rec('track', 't1', 'tr.ogg', 'tr2.ogg');
  await rec('track', 't1', 'alt.ogg', 'alt2.ogg');
  v = await list('track', 't1');
  check('transition et variation d’emplacement : leurs réglages sont retrouvés, chacune sa lignée', v.find(x => x.file === 'tr.ogg').settings.bars === 2 && v.find(x => x.file === 'alt.ogg').settings.bars === 8 && new Set(v.map(x => x.lineage)).size === 3);
  await rec('sfx', 'x1', 'p.ogg', 'p2.ogg');
  check('Sfx : même chose', (await list('sfx', 'x1')).find(x => x.file === 'p.ogg').settings.volumeDb === -3);

  let prev = 'a.ogg', removed = [];
  for (let i = 0; i < 11; i++) { const r = await rec('track', 't1', prev, `n${i}.ogg`); removed = removed.concat(r.removed); prev = `n${i}.ogg`; }
  v = (await list('track', 't1')).filter(x => x.lineage === old.lineage);
  check('10 anciennes au plus par lignée, les plus vieilles signalées', v.filter(x => x.replacedAt).length === 10 && v.filter(x => !x.replacedAt).length === 1 && removed.join() === 'b.ogg,a.ogg');

  await db.query(`select public.set_audio_version_note($1, '  basse plus forte ')`, [v[0].id]);
  check('note facultative', (await list('track', 't1')).find(x => x.id === v[0].id).note === 'basse plus forte');
  const usage = await one(`select public.my_audio_history_usage()`);
  check('place prise : anciennes versions seulement', usage.count === 13 && Number(usage.bytes) > 0);

  await as(2);
  check('autre compte, feu vert fermé : rien enregistré, rien listé', (await rec('track', 't1', prev, 'z.ogg')).removed.length === 0 && (await list('track', 't1')).length === 0);
  await db.query(`update public.feature_flags set released = true where key = 'audio_history'`);
  check('feu vert ouvert : le morceau d’un autre reste refusé', await fails(`select public.record_audio_version('track', 't1', $1, 'z.ogg')`, [prev]) && (await list('track', 't1')).length === 0 && await fails(`select public.set_audio_version_note($1, 'x')`, [v[0].id]));
  await as(0);
  let anon = false;
  try { await db.exec('set role anon'); await db.query(`select public.clear_audio_history()`); anon = true; } catch (e) { /* attendu */ } finally { await db.exec('reset role'); }
  check('sans compte : aucun accès', !anon);

  await as(1);
  const cl = await one(`select public.clear_audio_history()`);
  check('vider : anciennes retirées avec leur chemin, versions en place gardées', cl.removed.length === 13 && cl.removed.some(r => r.path === 'audio/sfx-x1/p.ogg') && (await one(`select count(*)::int from public.audio_file_versions where replaced_at is not null`)) === 0 && (await one(`select count(*)::int from public.audio_file_versions`)) === 4);
  await db.query(`delete from public.tracks where id = 't1'`);
  check('morceau supprimé : son historique part avec lui', (await one(`select count(*)::int from public.audio_file_versions where track_id = 't1'`)) === 0);

  console.log(failures ? failures + ' échec(s)' : 'Tout est OK');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.log('FAIL - ' + e.message); process.exit(1); });
