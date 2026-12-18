// Récapitulatif e-mail des ajouts de fichiers d'un Projet (migration 20261218050000) : un seul envoi par personne et par
// Projet, jamais pour ses propres ajouts, rien si déjà vu, feu vert fermé = admins seulement, échec d'envoi = repart. PGlite.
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
  const val = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [U(n)]);
  for (const n of [1, 2, 3]) { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), `u${n}@x.test`]); await q(`insert into public.profiles (id, display_name) values ($1, $2) on conflict (id) do update set display_name = $2`, [U(n), 'Perso ' + n]); await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(n)]); }
  await q(`update public.feature_flags set released = true where key = 'projects'`);
  await q(`update public.feature_flags set released = false where key in ('project_asset_digest')`); // ouverts à tous le 18/12 (migration 20261218110000) : on les referme ici pour tester le feu vert fermé
  await as(1); const p = await val(`select public.create_project('OST')`);
  const inv = await val(`select public.invite_project_member($1, 'u2@x.test')`, [p]);
  await as(2); await q(`select public.respond_project_invitation($1, true)`, [inv]);
  await q(`select public.mark_project_seen($1)`, [p]);
  await as(1); await q(`select public.mark_project_seen($1)`, [p]);
  const claim = async () => val(`select public.claim_due_project_asset_emails()`);
  await new Promise(r => setTimeout(r, 20));
  await as(2);
  await q(`select public.add_project_asset($1, '{"kind":"link","url":"https://youtu.be/a","title":"Trailer"}'::jsonb, false)`, [p]);
  await q(`select public.add_project_asset($1, '{"kind":"link","url":"https://youtu.be/b","title":"Teaser"}'::jsonb, false)`, [p]);
  check('feu vert fermé : rien pour un non-admin', (await claim()).length === 0);
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  const c1 = await claim();
  check('admin : un seul élément (un e-mail) pour le Projet', c1.length === 1 && c1[0].profileId === U(1) && c1[0].projectTitle === 'OST');
  check('regroupe les deux ajouts, avec le nom affiché', c1[0].items.length === 2 && c1[0].items[0].authorName === 'Perso 2' && c1[0].items[0].title === 'Trailer');
  check('jamais prévenir l\'auteur de ses propres ajouts', !c1.some(x => x.profileId === U(2)));
  check('deuxième passage : plus rien', (await claim()).length === 0);
  await q(`select public.release_project_asset_email($1, $2, $3)`, [U(1), p, c1[0].since]);
  check('échec d\'envoi rendu : les ajouts repartent', (await claim())[0].items.length === 2);
  await as(2); await q(`select public.add_project_asset($1, '{"kind":"link","url":"https://youtu.be/c","title":"Nouveau"}'::jsonb, false)`, [p]);
  await as(1); await q(`select public.mark_project_seen($1)`, [p]);
  check('ajout déjà vu dans le Projet : pas d\'e-mail', (await claim()).length === 0);
  await as(1); await q(`select public.add_project_asset($1, '{"kind":"link","url":"https://youtu.be/d","title":"Le mien"}'::jsonb, false)`, [p]);
  check('mes propres ajouts ne me sont pas envoyés', (await claim()).length === 0);
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
