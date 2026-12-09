// Carte de Projet : détecter qu'une autre personne l'a modifiée (audit robustesse I3, migration 20261209010000). Base jetable PGlite.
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
  const fails = async (sql, args, re) => { try { await db.query(sql, args); return false; } catch (e) { return re ? re.test(e.message) : true; } };
  const mk = async (n, email) => { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); };

  await mk(1, 'admin@x.test'); await mk(2, 'membre@x.test');
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(1)]);
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(2)]);
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await q(`update public.feature_flags set released = true where key in ('projects', 'studio_space', 'level_map')`);
  await as(1);
  const pid = await val(`select public.create_project('Hollow Manor')`);
  const inv = await val(`select public.invite_project_member($1, 'membre@x.test')`, [pid]);
  await as(2); await q(`select public.respond_project_invitation($1, true)`, [inv]);

  const one = n => ({ nodes: [{ id: 'n1', type: 'place', label: n, x: 10, y: 10 }], edges: [] });
  const save = (id, title, data, updatedAt) => q(`select public.save_project_map($1, $2::jsonb) as r`, [pid, JSON.stringify(Object.assign({ id, title, data }, updatedAt === undefined ? {} : { updatedAt }))]).then(r => r[0].r);

  await as(1);
  const created = await save(null, 'Niveau 1', one('A'));
  check('création : la réponse donne l’id et la date de modification', !!created.id && !!created.updatedAt);
  const id = created.id;
  const listed = async () => (await q(`select public.list_project_maps($1) as r`, [pid]))[0].r.find(m => m.id === id);
  check('la date renvoyée à l’enregistrement est celle de la liste', (await listed()).updatedAt === created.updatedAt);

  // Deux personnes sur la même carte, chacune avec la date qu'elle a lue
  const seen = created.updatedAt;
  const second = await save(id, 'Niveau 1', one('B'), seen);
  check('enregistrement avec la date lue : accepté, nouvelle date renvoyée', !!second.updatedAt && second.updatedAt !== seen);
  await as(2);
  check('l’autre personne a encore l’ancienne date : refusée (map_conflict)', await fails(`select public.save_project_map($1, $2::jsonb)`, [pid, JSON.stringify({ id, title: 'Niveau 1', data: one('C'), updatedAt: seen })], /map_conflict/));
  const now = await listed();
  check('la carte refusée n’a pas été touchée (le travail de la première personne reste)', now.data.nodes[0].label === 'B' && now.updatedAt === second.updatedAt);
  const third = await save(id, 'Niveau 1', one('C'), second.updatedAt);
  check('après rechargement (date à jour) : accepté', third.updatedAt !== second.updatedAt && (await listed()).data.nodes[0].label === 'C');
  await as(1);
  check('et la première personne, restée sur son ancienne date, est refusée à son tour', await fails(`select public.save_project_map($1, $2::jsonb)`, [pid, JSON.stringify({ id, title: 'x', data: one('D'), updatedAt: second.updatedAt })], /map_conflict/));

  // Réponse perdue : le serveur avait enregistré, la page réessaie avec l'ancienne date et le même contenu
  const before = (await listed()).updatedAt;
  const lost = await save(id, 'Niveau 1', one('G'), before);
  const retried = await save(id, 'Niveau 1', one('G'), before);
  check('réponse perdue : le même contenu réessayé avec l’ancienne date est accepté, sans réécriture', retried.updatedAt === lost.updatedAt && (await listed()).updatedAt === lost.updatedAt);
  check('contenu différent avec l’ancienne date : toujours refusé', await fails(`select public.save_project_map($1, $2::jsonb)`, [pid, JSON.stringify({ id, title: 'Niveau 1', data: one('H'), updatedAt: before })], /map_conflict/));

  // Compatibilité : sans date (ancienne page, import), comportement d'avant
  const legacy = await save(id, 'Niveau 1', one('E'));
  check('sans date (ancienne page) : enregistrement comme avant, dernier gagnant', (await listed()).data.nodes[0].label === 'E' && !!legacy.updatedAt);
  const empty = await save(id, 'Niveau 1', one('F'), null);
  check('date vide (null) : traitée comme absente', (await listed()).data.nodes[0].label === 'F' && !!empty.updatedAt);

  // Autres refus inchangés
  check('carte d’un autre Projet : introuvable', await fails(`select public.save_project_map($1, $2::jsonb)`, [pid, JSON.stringify({ id: '00000000-0000-0000-0000-0000000000ff', title: 'x', data: one('Z'), updatedAt: seen })], /introuvable/));
  check('forme invalide toujours refusée', await fails(`select public.save_project_map($1, $2::jsonb)`, [pid, JSON.stringify({ id, title: 'x', data: { nodes: 3, edges: [] }, updatedAt: empty.updatedAt })], /invalide/));
  check('un refus pour forme invalide ne change pas la date', (await listed()).updatedAt === empty.updatedAt);

  // Côté page : la date lue est renvoyée, un conflit recharge la carte et n'est pas pris pour une erreur ordinaire
  const fs = require('fs');
  const carte = fs.readFileSync(require('path').join(__dirname, 'projet-carte.js'), 'utf8');
  const page = fs.readFileSync(require('path').join(__dirname, 'projet.html'), 'utf8');
  check('l’éditeur garde la date de chaque carte et la renvoie à l’enregistrement', /updatedAt: m\.updatedAt \|\| null/.test(carte) && /updatedAt: m\.isNew \? null : m\.updatedAt/.test(carte));
  check('l’éditeur retient la nouvelle date répondue par le serveur', /if \(r && r\.updatedAt\) m\.updatedAt = r\.updatedAt/.test(carte));
  check('conflit : l’éditeur recharge la carte et ne republie pas à la place d’un autre', /r\.conflict/.test(carte) && /ctx\.reload\(m\.id\)/.test(carte) && /=== 'conflict'\) return/.test(carte));
  check('la page reconnaît map_conflict et recharge la carte à jour', /map_conflict\/\.test\(res\.error\)/.test(page) && /reload: id =>/.test(page));
  check('la page prévient avant de fermer sur une retouche de carte non envoyée', /mapUnsaved/.test(page) && /beforeunload/.test(page));
  const i18n = fs.readFileSync(require('path').join(__dirname, 'layerpitch-i18n.js'), 'utf8');
  check('textes du conflit en français et en anglais', (i18n.match(/map_conflict:/g) || []).length === 2 && (i18n.match(/map_conflictToast:/g) || []).length === 2);

  console.log(failures ? failures + ' échec(s)' : 'Tous les tests passent.');
  process.exit(failures ? 1 : 0);
})();
