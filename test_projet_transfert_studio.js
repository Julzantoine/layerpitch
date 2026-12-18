// Transfert d'un Projet du compositeur à un studio (migration 20261211030000, 11/12) et studios au plus gros plan en bêta
// (20261211020000). Les feux verts s'appliquent sans contournement (« projects », « studio_space »). Base jetable PGlite : proposer, refuser, accepter, quotas, rôles après transfert, stockage qui suit.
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
  const err = async (sql, args) => { try { await db.query(sql, args); return ''; } catch (e) { return e.message; } };
  const GB = 1073741824;

  const mk = async (n, email, composer) => {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
    if (composer) await q(`insert into public.composer_profiles (profile_id, handle) values ($1, $2)`, [U(n), email.split('@')[0]]);
  };
  await mk(1, 'compo@x.test', true);    // compositeur admin LayerPitch : crée le Projet
  await mk(2, 'studio@x.test', false);  // invitée, sans studio au départ
  await mk(3, 'equipe@x.test', false);  // membre de l'équipe d'un autre studio (pas propriétaire)
  await mk(4, 'chef@x.test', false);    // propriétaire de ce studio-là
  await mk(5, 'compo2@x.test', true);   // compositeur ordinaire (pour comparer les plafonds de bêta)
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await q(`update public.feature_flags set released = false where key = 'project_transfer'`);
  await q(`update public.feature_flags set released = true where key in ('projects', 'studio_space')`);
  const otherStudio = await one(`insert into public.studio_profiles (profile_id) values ($1) returning id`, [U(4)]);
  await q(`insert into public.studio_members (studio_id, email, profile_id, status) values ($1, 'equipe@x.test', $2, 'active')`, [otherStudio, U(3)]);

  // ---- Bêta : studios au plus gros plan ----
  await q(`update public.beta_program set full_access = true`);
  check('bêta : un studio est au palier AAA', await one(`select plan from public.profile_plan($1, 'studio', false)`, [U(4)]) === 'aaa');
  check('bêta : Projets de studio illimités', await one(`select amount from public.entitlement($1, 'studio_projects', false)`, [U(4)]) === null);
  check('bêta : fichiers du studio à 5 Go (palier), pas « sans limite »', Number(await one(`select amount from public.entitlement($1, 'studio_storage_gb', false)`, [U(4)])) === 5);
  check('bêta : plafond total de 5 Go, le même pour un studio et un compositeur', Number(await one(`select public.storage_limit_bytes($1, 'studio')`, [U(4)])) === 5 * GB
    && Number(await one(`select public.storage_limit_bytes($1, 'composer')`, [U(5)])) === 5 * GB);
  check('bêta : un compositeur reste Pro', await one(`select plan from public.profile_plan($1, 'composer', false)`, [U(1)]) === 'pro');

  // ---- Mise en place : Projet, invitations, un fichier ----
  await as(1);
  const pid = await one(`select public.create_project('Kou de Maître', '', false)`);
  for (const e of ['studio@x.test', 'equipe@x.test']) await q(`select public.invite_project_member($1, $2)`, [pid, e]);
  for (const n of [2, 3]) {
    await as(n);
    const inv = (await one(`select public.my_project_invitations()`))[0];
    await q(`select public.respond_project_invitation($1, true)`, [inv.id]);
  }
  await q(`insert into public.project_files (project_id, path, mime_type, size_bytes, status) values ($1, 'projects/x/a.png', 'image/png', $2, 'ready')`, [pid, 2 * GB]);
  const used = (kind, owner) => one(`select public.owner_storage_used($1, $2)::bigint`, [kind, owner]).then(Number);
  check('avant : le fichier compte sur le compositeur', await used('composer', U(1)) === 2 * GB);

  // ---- Proposer ----
  await as(2);
  check('un invité ne peut pas proposer', /propriétaire|administrateur/.test(await err(`select public.offer_project_transfer($1, $2)`, [pid, U(2)])));
  const st2 = await one(`select public.project_transfer_state($1)`, [pid]);
  check('invitée : rien à proposer, pas d’offre', st2.canOffer === false && st2.pending === null);
  await as(1);
  const st1 = await one(`select public.project_transfer_state($1)`, [pid]);
  check('compositeur (admin) : peut proposer, deux personnes possibles', st1.canOffer === true && st1.candidates.length === 2);
  check('refusé : un membre d’équipe non propriétaire', /propriétaire du studio/.test(await err(`select public.offer_project_transfer($1, $2)`, [pid, U(3)])));
  check('refusé : quelqu’un hors du Projet', /pas membre/.test(await err(`select public.offer_project_transfer($1, $2)`, [pid, U(4)])));
  await q(`select public.offer_project_transfer($1, $2)`, [pid, U(2)]);
  await as(2);
  const st3 = await one(`select public.project_transfer_state($1)`, [pid]);
  check('invitée : l’offre lui est adressée', st3.pending && st3.pending.mine === true && /^Membre · \d{4}$/.test(st3.pending.fromName) && st3.pending.fromEmail === undefined);
  await as(3);
  check('un autre membre ne peut pas l’accepter', /Aucun transfert/.test(await err(`select public.respond_project_transfer($1, true)`, [pid])));

  // ---- Refuser puis re-proposer ----
  await as(2);
  check('refus : rien ne change', await one(`select public.respond_project_transfer($1, false)`, [pid]) === null
    && await one(`select owner_kind from public.projects where id = $1`, [pid]) === 'composer');
  await as(1);
  await q(`select public.offer_project_transfer($1, $2)`, [pid, U(2)]);
  await q(`select public.cancel_project_transfer($1)`, [pid]);
  check('annulation : plus d’offre', (await one(`select public.project_transfer_state($1)`, [pid])).pending === null);
  await q(`select public.offer_project_transfer($1, $2)`, [pid, U(2)]);

  // ---- Quotas hors bêta (studio Solodev : pas de Projet) ----
  await q(`update public.beta_program set full_access = false`);
  await as(2);
  check('hors bêta, studio sans palier : refusé avec un message clair', /ne comprend pas les Projets/.test(await err(`select public.respond_project_transfer($1, true)`, [pid])));
  check('… et rien n’a bougé (pas même un studio créé à moitié)', await one(`select owner_kind from public.projects where id = $1`, [pid]) === 'composer'
    && await one(`select count(*)::int from public.studio_profiles where profile_id = $1`, [U(2)]) === 0);
  await q(`update public.beta_program set full_access = true`);

  // ---- Feu vert « studio_space » fermé : le stockage du studio est fermé, le transfert d'un Projet avec fichiers aussi ----
  await q(`update public.feature_flags set released = false where key = 'studio_space'`);
  check('studio_space fermé : transfert refusé (pas de stockage pour les fichiers), sans contournement', /ne comprend pas de stockage/.test(await err(`select public.respond_project_transfer($1, true)`, [pid])));
  await q(`update public.feature_flags set released = true where key = 'studio_space'`);

  // ---- Accepter ----
  const sid = await one(`select public.respond_project_transfer($1, true)`, [pid]);
  const proj = (await q(`select * from public.projects where id = $1`, [pid]))[0];
  check('accepté : le Projet appartient au studio de l’invitée, créé pour l’occasion', !!sid && proj.owner_kind === 'studio' && proj.owner_studio_id === sid && proj.owner_profile_id === null
    && await one(`select profile_id from public.studio_profiles where id = $1`, [sid]) === U(2));
  check('le fichier compte maintenant sur le studio, plus sur le compositeur', await used('studio', sid) === 2 * GB && await used('composer', U(1)) === 0);
  check('l’invitée est administratrice', await one(`select public.project_role($1, $2)`, [pid, U(2)]) === 'admin');
  check('le compositeur reste administrateur', await one(`select public.project_role($1, $2)`, [pid, U(1)]) === 'admin');
  check('l’autre membre garde son accès', await one(`select public.project_role($1, $2)`, [pid, U(3)]) === 'member');
  await as(2);
  check('elle entre dans le Projet reçu en administratrice', (await one(`select public.get_project($1)`, [pid])).role === 'admin');
  check('… et le voit dans sa liste', (await one(`select public.list_my_projects()`)).some(p => p.id === pid));
  check('… et, administratrice du Projet reçu, peut y inviter son équipe (choix assumé)', !(await err(`select public.invite_project_member($1, 'collegue@x.test')`, [pid])));
  check('… et peut déposer un fichier dans le Projet reçu', !(await err(`select public.reserve_project_file($1, 'a.png', 1000)`, [pid])));
  await q(`update public.feature_flags set released = true where key = 'storage_cap'`);
  check('plafond de bêta ouvert : au-delà de 5 Go pour le studio, l’envoi est refusé', /storage_full|place/i.test(await err(`insert into public.project_files (project_id, path, mime_type, size_bytes, status) values ($1, 'projects/x/b.png', 'image/png', $2, 'ready')`, [pid, 4 * GB])));
  await q(`update public.feature_flags set released = false where key = 'storage_cap'`);
  await as(1);
  check('après transfert : plus rien à proposer', (await one(`select public.project_transfer_state($1)`, [pid])).canOffer === false);
  check('le quota du compositeur est libéré', await one(`select count(*)::int from public.projects where owner_kind = 'composer' and owner_profile_id = $1`, [U(1)]) === 0);
  check('l’activité raconte le transfert', (await q(`select kind from public.project_activity where project_id = $1`, [pid])).map(r => r.kind).join(',').includes('project_transferred'));
  check('journal du transfert : aucune adresse gardée', !(await q(`select payload from public.project_activity where project_id = $1 and kind = 'project_transferred'`, [pid])).some(r => JSON.stringify(r.payload).includes('@')));

  // ---- Corrections du 12/12 (20261212010000) : ancien propriétaire visible et retirable ----
  const mem = async n => { await as(n); return (await one(`select public.get_project($1)`, [pid])).members; };
  let ms = await mem(2);
  check('membres : le compositeur apparaît comme ancien propriétaire, administrateur', ms.some(m => m.source === 'former_owner' && m.profileId === U(1) && m.role === 'admin'));
  check('membres : la personne qui a reçu n’apparaît plus aussi comme invitée', !ms.some(m => m.source === 'guest' && m.profileId === U(2)));
  await as(3);
  check('un simple membre ne peut pas retirer l’ancien propriétaire', /Réservé/.test(await err(`select public.remove_project_former_owner($1)`, [pid])));
  await as(2);
  await q(`select public.remove_project_former_owner($1)`, [pid]);
  check('le studio retire l’ancien propriétaire : il n’a plus aucun rôle (son statut de créateur ne compte plus)', await one(`select public.project_role($1, $2)`, [pid, U(1)]) === null);
  ms = await mem(2);
  check('… et il disparaît de la liste', !ms.some(m => m.profileId === U(1)));
  await q(`update public.projects set former_owner_id = $2 where id = $1`, [pid, U(1)]);
  await as(1); await q(`select public.remove_project_former_owner($1)`, [pid]);
  check('l’ancien propriétaire peut aussi partir de lui-même', await one(`select former_owner_id from public.projects where id = $1`, [pid]) === null);
  await q(`update public.projects set former_owner_id = $2 where id = $1`, [pid, U(1)]);
  await q(`update public.profiles set deleted_at = now() where id = $1`, [U(1)]);
  check('ancien propriétaire dont le compte est supprimé : plus administrateur', await one(`select public.project_role($1, $2)`, [pid, U(1)]) === null);
  await as(2);
  check('… et il n’est plus affiché dans les membres', !(await one(`select public.get_project($1)`, [pid])).members.some(m => m.source === 'former_owner'));
  await q(`update public.profiles set deleted_at = null where id = $1`, [U(1)]);

  // ---- Copie de démo : jamais transférable, jamais effacée chez quelqu'un d'autre ----
  await as(1);
  const pd = await one(`select public.create_project('Démo', '', false)`);
  const md = await one(`select public.invite_project_member($1, 'chef@x.test')`, [pd]);
  await as(4); await q(`select public.respond_project_invitation($1, true)`, [md]);
  await q(`update public.projects set demo_source_id = $1 where id = $2`, [pid, pd]);
  await as(1);
  check('copie de démo : on ne peut pas la proposer', /démonstration/.test(await err(`select public.offer_project_transfer($1, $2)`, [pd, U(4)])) && (await one(`select public.project_transfer_state($1)`, [pd])).canOffer === false);
  await q(`update public.projects set transfer_to = $2 where id = $1`, [pd, U(4)]); // offre faite avant cette correction
  await as(4);
  check('copie de démo : une ancienne offre ne peut pas être acceptée', /démonstration/.test(await err(`select public.respond_project_transfer($1, true)`, [pd])));
  await q(`update public.projects set owner_kind = 'studio', owner_studio_id = $2, owner_profile_id = null, transfer_to = null where id = $1`, [pd, otherStudio]);
  await as(1);
  const rm = await one(`select public.remove_my_demo_project()`);
  check('« Supprimer la démo » n’efface pas une copie qui appartient à un studio', rm.removed === 0 && await one(`select count(*)::int from public.projects where id = $1`, [pd]) === 1);
  check('« Supprimer la démo » rend la liste des fichiers à effacer', Array.isArray(rm.filePaths));
  check('mise à jour de la démo : la copie du studio n’est pas visée', /owner_kind = 'composer' and owner_profile_id = v_uid/.test(fs.readFileSync(path.join(__dirname, 'supabase/migrations/20261212010000_project_transfer_fixes.sql'), 'utf-8')));

  // ---- Projet transmis après une suppression de compte ----
  await as(1);
  const ph = await one(`select public.create_project('Héritage', '', false)`);
  const mh = await one(`select public.invite_project_member($1, 'compo2@x.test')`, [ph]);
  await as(5); await q(`select public.respond_project_invitation($1, true)`, [mh]);
  await as(1); const mc = await one(`select public.invite_project_member($1, 'chef@x.test')`, [ph]);
  await as(4); await q(`select public.respond_project_invitation($1, true)`, [mc]);
  await as(1); await q(`select public.offer_project_transfer($1, $2)`, [ph, U(4)]);
  // Ce que fait la suppression de compte (20260929070000) : le Projet passe au premier membre actif, sa ligne de membre est retirée.
  await q(`update public.projects set owner_profile_id = $2 where id = $1`, [ph, U(5)]);
  await q(`delete from public.project_members where project_id = $1 and profile_id = $2`, [ph, U(5)]);
  check('héritier : administrateur du Projet reçu', await one(`select public.project_role($1, $2)`, [ph, U(5)]) === 'admin');
  check('héritier : l’offre de l’ancien propriétaire est tombée', await one(`select transfer_to from public.projects where id = $1`, [ph]) === null);
  await as(5);
  check('héritier : la liste des membres le montre comme propriétaire', (await one(`select public.get_project($1)`, [ph])).members.some(m => m.source === 'owner' && m.profileId === U(5)));
  await q(`update public.feature_flags set released = true where key = 'project_transfer'`);
  await q(`select public.offer_project_transfer($1, $2)`, [ph, U(4)]);
  await as(4); await q(`select public.respond_project_transfer($1, true)`, [ph]);
  check('héritier qui transfère : il reste administrateur (ancien propriétaire)', await one(`select public.project_role($1, $2)`, [ph, U(5)]) === 'admin');
  await q(`update public.feature_flags set released = false where key = 'project_transfer'`);

  // ---- Retirer la personne visée efface l'offre ----
  await as(1);
  const p2 = await one(`select public.create_project('Deux', '', false)`);
  const m2 = await one(`select public.invite_project_member($1, 'chef@x.test')`, [p2]);
  await as(4); await q(`select public.respond_project_invitation($1, true)`, [m2]);
  await as(1); await q(`select public.offer_project_transfer($1, $2)`, [p2, U(4)]);
  await q(`select public.remove_project_member($1)`, [m2]);
  check('personne retirée du Projet : son offre disparaît', await one(`select transfer_to from public.projects where id = $1`, [p2]) === null);

  // ---- Feu vert : un compositeur non admin ne peut pas proposer ----
  await q(`delete from public.admins`);
  await as(1);
  const p3 = (await q(`select id from public.projects where id = $1`, [p2]))[0].id;
  check('feu vert fermé, compte non admin : proposer est refusé', /pas encore ouvert/.test(await err(`select public.offer_project_transfer($1, $2)`, [p3, U(4)])));

  // ---- Page ----
  const page = fs.readFileSync(path.join(__dirname, 'projet.html'), 'utf-8');
  check('page : bloc de transfert sous les Membres', /<div id="transferBox"><\/div>/.test(page) && /async function renderTransfer\(\)/.test(page));
  check('page : ancien propriétaire retirable (bouton + appel serveur)', /data-former-owner/.test(page) && /PJ\.removeFormerOwner\(projectId\)/.test(page) && /remove_project_former_owner/.test(fs.readFileSync(path.join(__dirname, 'api/projects.js'), 'utf-8')));
  const notify = fs.readFileSync(path.join(__dirname, 'supabase/functions/project-notify/index.ts'), 'utf-8');
  check('e-mail d’invitation raté : aucun lien renvoyé à l’administrateur', !/json\(\{[^}]*actionLink/.test(notify) && !/r\.actionLink|data\.actionLink/.test(page));
  check('… ni par les invitations d’équipe, d’album et d’ayants droit', ['invite-team-member', 'invite-album-contributor', 'invite-rights-holder']
    .every(f => !/json\(\{[^}]*actionLink/.test(fs.readFileSync(path.join(__dirname, 'supabase/functions', f, 'index.ts'), 'utf-8'))));
  check('« Supprimer la démo » efface aussi les fichiers déposés', /async removeDemoCopy\(\)[\s\S]{0,200}eraseStoredFile/.test(fs.readFileSync(path.join(__dirname, 'api/projects.js'), 'utf-8')));
  const I = {}; const vm = require('vm'); const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf-8'), ctx);
  const keys = [...new Set([...page.matchAll(/tr\('(transfer\w+)'/g)].map(m => m[1]))];
  for (const lang of ['fr', 'en']) {
    const miss = keys.filter(k => !(ctx.window.LAYERPITCH_I18N[lang].projects || {})[k]);
    check(`${lang} : textes du transfert présents` + (miss.length ? ' — manquent : ' + miss.join(', ') : ''), keys.length > 5 && !miss.length);
  }

  if (failures) { console.log(`\n${failures} échec(s)`); process.exit(1); }
  console.log('\nTout est OK');
})();
