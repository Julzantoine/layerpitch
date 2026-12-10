// Suppression des comptes créés par une invitation et jamais utilisés (migration 20261209110000) : un seul cas doit partir,
// tous les cas « au moindre doute » doivent rester. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const db = await freshDb();
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const OLD = '14 months';
  let n = 0;
  // Un compte tel que le laisse une invitation : auth.users (profiles et fan_profiles créés par le déclencheur) + une ligne invites.
  const account = async (name, { age = OLD, inviteAge = age, invite = true, signedIn = false, confirmed = false } = {}) => {
    const id = '00000000-0000-0000-0000-' + String(++n).padStart(12, '0');
    await q(`insert into auth.users (id, email, created_at, last_sign_in_at, email_confirmed_at) values ($1, $2, now() - $3::interval,
      ${signedIn ? 'now()' : 'null'}, ${confirmed ? 'now()' : 'null'})`, [id, name + '@x.test', age]);
    if (invite) await q(`insert into public.invites (email, user_id, invited_by, created_at) values ($1, $2, $3, now() - $4::interval)`, [name + '@x.test', id, ADMIN, inviteAge]);
    return id;
  };
  const ADMIN = '00000000-0000-0000-0000-0000000000aa';
  await q(`insert into auth.users (id, email, last_sign_in_at, email_confirmed_at) values ($1, 'admin@x.test', now(), now())`, [ADMIN]);
  await q(`insert into public.admins (profile_id) values ($1)`, [ADMIN]);

  await account('jamais-utilise');
  await account('Jamais-Utilise-Majuscules');
  await account('connecte', { signedIn: true });
  await account('adresse-confirmee', { confirmed: true });
  await account('invitation-recente', { age: '11 months' });
  const relance = await account('reinvite');
  await q(`insert into public.invites (email, user_id, invited_by) values ('REINVITE@x.test', null, $1)`, [ADMIN]);
  await account('pas-venu-par-invitation', { invite: false });
  await account('compte-recent-vieille-invitation', { age: '2 months', inviteAge: OLD });
  await account('demande-recente');
  await q(`insert into public.access_requests (email, source) values ('demande-recente@x.test', 'landing')`);

  for (const col of ['invited_at', 'confirmation_sent_at', 'recovery_sent_at']) {
    const id = await account('e-mail-recent-' + col);
    await q(`update auth.users set ${col} = now() - interval '1 day' where id = $1`, [id]);
  }
  const compo = await account('a-un-profil-compositeur');
  await q(`insert into public.composer_profiles (profile_id) values ($1)`, [compo]);
  const studio = await account('a-un-studio');
  const studioId = (await q(`insert into public.studio_profiles (profile_id) values ($1) returning id`, [studio]))[0].id;
  const equipier = await account('membre-equipe-par-compte');
  await q(`insert into public.studio_members (studio_id, email, profile_id) values ($1, 'autre-adresse@x.test', $2)`, [studioId, equipier]);
  await account('membre-equipe-par-adresse');
  await q(`insert into public.studio_members (studio_id, email) values ($1, 'Membre-Equipe-Par-Adresse@x.test ')`, [studioId]);
  const adm = await account('est-admin');
  await q(`insert into public.admins (profile_id) values ($1)`, [adm]);
  const projet = (await q(`insert into public.projects (title, owner_kind, owner_profile_id, created_by) values ('P', 'composer', $1, $1) returning id`, [ADMIN]))[0].id;
  const membre = await account('ajoute-a-un-projet');
  await q(`insert into public.project_members (project_id, email, profile_id) values ($1, 'ajoute-a-un-projet@x.test', $2)`, [projet, membre]);
  await account('invite-a-un-projet-par-adresse');
  await q(`insert into public.project_members (project_id, email) values ($1, 'invite-a-un-projet-par-adresse@x.test')`, [projet]);
  const acheteur = await account('a-achete-un-pack');
  const ownerC = (await q(`insert into public.composer_profiles (profile_id) values ($1) returning id`, [ADMIN]))[0].id;
  await q(`insert into public.packs (id, owner_id) values ('p1', $1)`, [ownerC]);
  await q(`insert into public.pack_purchases (studio_id, pack_id, price_paid) values ($1, 'p1', 0)`, [acheteur]);
  await account('contact-d-un-compositeur');
  await q(`insert into public.contact_messages (owner_id, ad_reel_id, ad_reel_label, sender_name, sender_email) values ($1, 'r', 'R', 'N', 'contact-d-un-compositeur@x.test')`, [ownerC]);
  const suspendu = await account('suspendu');
  await q(`update public.profiles set suspended = true where id = $1`, [suspendu]);

  const mails = async () => (await q(`select lower(split_part(email, '@', 1)) m from auth.users order by 1`)).map(r => r.m);
  const before = await mails();
  const found = (await q(`select count(*)::int c from public.unused_invited_accounts()`))[0].c;
  check('deux comptes supprimables repérés, pas un de plus', found === 2);
  await q(`select public.purge_retention_data()`);
  const after = await mails();
  const gone = before.filter(m => !after.includes(m));
  check('seuls les comptes jamais utilisés sont supprimés : ' + gone.join(', '), gone.join() === 'jamais-utilise,jamais-utilise-majuscules');
  const orphan = (await q(`select (select count(*)::int from public.profiles p where not exists (select 1 from auth.users u where u.id = p.id)) p,
    (select count(*)::int from public.invites where lower(email) like 'jamais-utilise%') i`))[0];
  check('leur profil et leur invitation partent avec eux', orphan.p === 0 && orphan.i === 0);
  check('la réinvitation récente protège le compte', after.includes('reinvite') && !!relance);
  await q(`select public.purge_retention_data()`);
  check('relancée, elle ne supprime rien de plus', (await mails()).join() === after.join());
  // Un compte retenu aujourd'hui (demande d'accès récente) et toujours inutilisé 13 mois plus tard finit par partir.
  await q(`update public.access_requests set created_at = now() - interval '13 months' where email = 'demande-recente@x.test'`);
  await q(`select public.purge_retention_data()`);
  check('retenu un temps, il part quand la raison disparaît (son invitation avait été gardée)', !(await mails()).includes('demande-recente'));
  const priv = (await q(`select bool_or(has_function_privilege(r, f, 'execute')) x from unnest(array['anon','authenticated']) r,
    unnest(array['public.unused_invited_accounts()','public.purge_unused_invited_accounts()']) f`))[0].x;
  check('ni un visiteur ni un compte connecté ne peut les appeler', priv === false);
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
