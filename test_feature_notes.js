// Notes des feux verts (migration 20261219120000) : table réservée à l'admin + découpage du doc. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  const { parseNotes } = require('./scripts/feature-notes-parse');
  let failures = 0; const check = (l, c) => { console.log((c ? 'OK  ' : 'FAIL') + ' - ' + l); if (!c) failures++; };
  const md = '# Titre\n\nIntro.\n\n## Suivi des envois (23 novembre) — feu vert `sends_tracking`, OUVERT\nTexte **gras**.\n\n## Autre (1er) : admin seulement\nRien. `set_feature_released(\'pitch\', true)`\n\n## Autre (2e)\nx\n';
  const n = parseNotes(md, ['sends_tracking', 'pitch']);
  check('introduction + une note par « ## »', n.length === 4 && n[0].slug === 'introduction');
  check('feu vert lu dans le titre', JSON.stringify(n[1].flag_keys) === '["sends_tracking"]');
  check('feu vert lu dans set_feature_released', JSON.stringify(n[2].flag_keys) === '["pitch"]');
  check('slugs uniques même pour des titres voisins', n[2].slug !== n[3].slug);
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const db = await freshDb();
  const U = k => `00000000-0000-0000-0000-${String(k).padStart(12, '0')}`;
  const as = k => db.query(`select set_config('test.uid', $1, false)`, [U(k)]);
  const q = async (s, a) => (await db.query(s, a)).rows;
  for (const [k, e] of [[1, 'a@x.test'], [2, 'b@x.test']]) { await q(`insert into auth.users (id, email) values ($1,$2)`, [U(k), e]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(k)]); }
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await q(`insert into public.feature_notes (slug, title, body) values ('t', 'T', 'corps')`);
  // PGlite tourne en superutilisateur : on passe au rôle « authenticated » pour que les policies jouent.
  await db.query('set role authenticated');
  await as(2);
  check('un compte ordinaire ne lit aucune note', (await q(`select * from public.feature_notes`)).length === 0);
  let refused = false; try { await q(`insert into public.feature_notes (slug, title) values ('x','x')`); } catch (e) { refused = true; }
  check('un compte ordinaire ne peut pas écrire', refused);
  await as(1);
  check('l\'admin lit les notes', (await q(`select * from public.feature_notes`)).length === 1);
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.'); process.exit(failures ? 1 : 0);
})();
