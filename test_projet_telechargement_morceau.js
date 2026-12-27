// Télécharger un morceau d'un Projet (19/12, migration 20261219120000) : le compositeur autorise l'équipe, morceau par morceau. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  const fs = require('fs');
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
  await db.query(`update public.beta_program set full_access = false`);
  await db.query(`update public.feature_flags set released = true where key = 'projects'`);
  await db.query(`update public.feature_flags set released = true where key = 'project_track_download'`);

  await mk(1, 'compo@x.test'); await mk(2, 'membre@x.test'); await mk(5, 'intrus@x.test');
  const c1 = (await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'starter') returning id`, [U(1)]))[0].id;
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'starter')`, [U(2)]);
  await q(`insert into public.tracks (id, owner_id, title, mode, protected) values ('t1', $1, 'Nuit de velours', 'vertical', true)`, [c1]);
  await as(1);
  const pj = await val(`select public.create_project('Kou de Maître', '')`);
  const asset = (await val(`select public.add_project_asset($1, '{"kind":"track","trackId":"t1","title":"Nuit de velours"}'::jsonb, true)`, [pj])).id;
  const inv = await val(`select public.invite_project_member($1, 'membre@x.test')`, [pj]);
  await as(2); await q(`select public.respond_project_invitation($1, true)`, [inv]);
  const content = async () => (await val(`select public.get_project_content($1)`, [pj])).assets.find(a => a.id === asset);

  await as(2);
  check('par défaut, personne n\'a le droit de télécharger (membre)', (await val(`select public.can_download_track_in_project('t1')`)) === false);
  check('le contenu du Projet dit : non autorisé, morceau protégé, pas le mien', (await content()).teamDownload === false && (await content()).trackProtected === true && (await content()).trackMine === false);
  check('un membre qui n\'est pas le compositeur ne peut pas autoriser', await fails(`select public.set_track_team_download($1, true)`, [asset], /Seul le compositeur/));

  await as(1);
  check('le compositeur voit trackMine', (await content()).trackMine === true);
  await q(`select public.set_track_team_download($1, true)`, [asset]);
  check('le compositeur autorise l\'équipe', (await content()).teamDownload === true);
  await as(2);
  check('un membre peut alors télécharger', (await val(`select public.can_download_track_in_project('t1')`)) === true);
  await as(5);
  check('un intrus (hors Projet) ne le peut pas', (await val(`select public.can_download_track_in_project('t1')`)) === false);
  await as(null);
  check('sans compte : non', (await val(`select public.can_download_track_in_project('t1')`)) === false);
  check('le morceau reste protégé ailleurs (can_hear_track inchangé pour un intrus)', await (async () => { await as(5); return (await val(`select public.can_hear_track('t1')`)) === false; })());

  await as(1);
  await q(`select public.set_track_team_download($1, false)`, [asset]);
  await as(2);
  check('retirer l\'autorisation referme le droit', (await val(`select public.can_download_track_in_project('t1')`)) === false);

  await as(1);
  await db.query(`update public.feature_flags set released = false where key = 'project_track_download'`);
  check('feu vert fermé : autoriser est refusé', await fails(`select public.set_track_team_download($1, true)`, [asset], /pas encore ouverte/));
  check('feu vert fermé : retirer reste possible', !(await fails(`select public.set_track_team_download($1, false)`, [asset])));

  const ef = fs.readFileSync('supabase/functions/track-audio-url/index.ts', 'utf8');
  check('track-audio-url demande le droit de téléchargement du Projet', /can_download_track_in_project/.test(ef));
  const html = fs.readFileSync('projet.html', 'utf8');
  check('projet.html : bouton Télécharger et interrupteur dans les menus', /data-trackdl/.test(html) && /data-teamdl/.test(html) && /downloadTracksAsZip/.test(html));

  console.log(failures ? failures + ' échec(s)' : 'Tout est bon');
  process.exit(failures ? 1 : 0);
})();
