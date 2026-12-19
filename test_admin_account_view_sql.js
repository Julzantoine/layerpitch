// admin_account_view (migration 20261219030000) : fiche « Ce que voit ce compte », lecture seule, réservée à l'admin. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const db = await freshDb(); let failures = 0;
  const check = (l, c) => { console.log((c ? 'OK  ' : 'FAIL') + ' - ' + l); if (!c) failures++; };
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const q = async (s, a) => (await db.query(s, a)).rows;
  const val = async (s, a) => Object.values((await q(s, a))[0])[0];
  const fails = async (s, a, re) => { try { await db.query(s, a); return false; } catch (e) { return re ? re.test(e.message) : true; } };
  const mk = async (n, e) => { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), e]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); };
  await mk(1, 'admin@x.test'); await mk(2, 'alexandre@x.test'); await mk(3, 'autre@x.test');
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'free')`, [U(2)]);
  await q(`update public.feature_flags set released = false where key = 'invite_window'`).catch(() => {});
  await as(2);
  check('un compte ordinaire ne peut pas ouvrir la fiche', await fails(`select public.admin_account_view($1)`, [U(2)], /réservé aux admins/));
  await as(1);
  const v = JSON.parse(JSON.stringify(await val(`select public.admin_account_view($1)`, [U(2)])));
  check('identité : adresse, pas admin, palier compositeur lu', v.email === 'alexandre@x.test' && v.isAdmin === false && v.composer && typeof v.composer.plan === 'string');
  check('feux verts listés avec « visible » = ouvert pour un non-admin', Array.isArray(v.flags) && v.flags.length > 0 && v.flags.every(f => f.visible === f.released));
  check('matrice listée : chaque fonction dit accordée ou non', Array.isArray(v.features) && v.features.length > 0 && v.features.every(f => typeof f.allowed === 'boolean'));
  const va = JSON.parse(JSON.stringify(await val(`select public.admin_account_view($1)`, [U(1)])));
  check('un admin voit tous les feux verts', va.isAdmin === true && va.flags.every(f => f.visible === true));
  check('compte inconnu : refusé', await fails(`select public.admin_account_view($1)`, [U(99)], /introuvable/));
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.'); process.exit(failures ? 1 : 0);
})();
