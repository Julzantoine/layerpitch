// Accès des invités aux Projets (migration 20261211010000, 11/12) : une personne invitée retrouve le Projet dans sa liste,
// son Accueil et son menu même quand le feu vert « projects » est fermé pour son compte ; créer ou inviter reste fermé.
// Base jetable PGlite + garde-fous sur les pages.
const fs = require('fs');
const path = require('path');

(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.stack || e)); process.exit(1); });
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const db = await freshDb();
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const one = async (sql, args) => Object.values((await q(sql, args))[0] || { x: null })[0];
  const fails = async (sql, args) => { try { await db.query(sql, args); return false; } catch (e) { return true; } };

  const mk = async (n, email, composer) => {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
    if (composer) await q(`insert into public.composer_profiles (profile_id, handle) values ($1, $2)`, [U(n), email.split('@')[0]]);
  };
  await mk(1, 'compo@x.test', true);   // compositeur, admin de la plateforme (crée le Projet)
  await mk(2, 'studio@x.test', false); // invitée : simple compte, ni compositeur ni studio
  await mk(3, 'autre@x.test', true);   // personne sans lien avec le Projet
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await q(`update public.feature_flags set released = false where key = 'projects'`);

  await as(1);
  const pid = await one(`select public.create_project('Kou de Maître', '', false)`);
  const mid = await one(`select public.invite_project_member($1, 'Studio@x.test')`, [pid]);
  const listed = async n => { await as(n); return (await one(`select public.list_my_projects()`)).map(p => p.id); };
  const flag = async (n, key) => { await as(n); return (await q(`select allowed from public.my_feature_flags() where key = $1`, [key]))[0]?.allowed; };

  check('avant d’accepter : rien dans la liste de l’invitée', (await listed(2)).length === 0);
  check('avant d’accepter : pas de ligne « project_member »', await flag(2, 'project_member') === false);
  await as(2);
  check('l’invitée voit son invitation', (await one(`select public.my_project_invitations()`)).length === 1);
  check('elle accepte', await one(`select public.respond_project_invitation($1, true)`, [mid]) === pid);

  check('feu vert fermé : le Projet est dans sa liste', (await listed(2)).includes(pid));
  check('… avec le rôle membre', (await one(`select public.list_my_projects()`))[0].role === 'member');
  check('« project_member » vrai pour elle', await flag(2, 'project_member') === true);
  check('« projects » reste fermé pour elle', await flag(2, 'projects') === false);
  await as(2);
  check('Accueil : le Projet est dans ses dernières discussions', (await one(`select public.my_projects_latest_messages()`)).some(p => p.id === pid));
  check('elle ouvre le Projet', (await one(`select public.get_project($1)`, [pid])).role === 'member');
  check('elle ne peut pas créer de Projet', await fails(`select public.create_project('Le mien', '', false)`));
  check('elle ne peut pas inviter', await fails(`select public.invite_project_member($1, 'x@x.test')`, [pid]));

  check('une personne sans lien ne voit rien', (await listed(3)).length === 0 && await flag(3, 'project_member') === false);
  check('l’administrateur voit toujours son Projet', (await listed(1)).includes(pid));
  check('« project_member » faux pour l’administrateur seul', await flag(1, 'project_member') === false);

  // Retirée du Projet : plus rien.
  await as(1);
  await q(`select public.remove_project_member($1)`, [mid]);
  check('retirée : le Projet disparaît de sa liste', (await listed(2)).length === 0 && await flag(2, 'project_member') === false);

  // ---- Pages ----
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf-8');
  check('menu commun : Projets pour un invité', /ctx\.flags\.projects \|\| ctx\.flags\.project_member\) common\.push\(\{ id: 'projects'/.test(read('layerpitch-shell.js')));
  check('menu commun : « Inviter » reste derrière le feu vert', /if \(ctx\.flags\.projects\) common\.push\(\{ id: 'inviter'/.test(read('layerpitch-shell.js')));
  check('Backstage : lien Projets pour un invité', /navProjects\.hidden = !\(flagOpen\('projects'\) \|\| flagOpen\('project_member'\)\)/.test(read('src/backstage/14-connexion-abonnement-admin.js')));
  const pj = read('projets.html');
  check('page Projets : ouverte aux invités, sans zone de création', /guestOnly = !!\(flags && !flags\.projects && flags\.project_member\)/.test(pj) && /if \(guestOnly\) \{/.test(pj));

  if (failures) { console.log(`\n${failures} échec(s)`); process.exit(1); }
  console.log('\nTout est OK');
})();
