// Durées de conservation annoncées dans la politique de confidentialité (migration 20261209110000) : ce qui est trop vieux part,
// ce qui ne l'est pas reste, et la purge est planifiée chaque jour. Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  const fs = require('fs');
  const path = require('path');
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const db = await freshDb();
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const list = async sql => (await q(sql)).map(r => Object.values(r)[0]).join();
  const U = '00000000-0000-0000-0000-000000000001';
  await q(`insert into auth.users (id, email) values ($1, 'a@x.test')`, [U]);
  await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U]);
  const c = (await q(`insert into public.composer_profiles (profile_id) values ($1) returning id`, [U]))[0].id;

  // Demandes d'accès
  await q(`insert into public.access_requests (email, source, created_at, invited_at) values
    ('vieille@x.test', 'landing', now() - interval '13 months', null),
    ('recente@x.test', 'landing', now() - interval '11 months', null),
    ('invitee-recemment@x.test', 'landing', now() - interval '20 months', now() - interval '2 months'),
    ('invitee-il-y-a-longtemps@x.test', 'landing', now() - interval '20 months', now() - interval '14 months')`);
  const vieille = (await q(`select id from public.access_requests where email = 'vieille@x.test'`))[0].id;
  await q(`insert into public.invites (email, invited_by, access_request_id) values ('vieille@x.test', $1, $2)`, [U, vieille]);
  // Invitations : U est venu (profil compositeur), V s'est connecté sans profil compositeur, les autres jamais.
  const V = '00000000-0000-0000-0000-000000000002';
  await q(`insert into auth.users (id, email, last_sign_in_at) values ($1, 'v@x.test', now())`, [V]);
  await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [V]);
  await q(`insert into public.invites (email, user_id, invited_by, created_at) values
    ('jamais-venue@x.test', null, $1, now() - interval '13 months'),
    ('venue-compositeur@x.test', $1, $1, now() - interval '13 months'),
    ('venue-sans-profil@x.test', $2, $1, now() - interval '13 months'),
    ('pas-encore-venue@x.test', null, $1, now() - interval '11 months')`, [U, V]);
  // Adresses IP des mots de passe erronés
  await q(`insert into public.ad_reel_access_failures (owner_id, ad_reel_id, ip, at) values ($1, 'r1', 'vieille', now() - interval '2 days'), ($1, 'r1', 'fraiche', now() - interval '1 hour')`, [c]);
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('t1', $1, 'T', 'static')`, [c]);
  const lk = (await q(`insert into public.review_links (track_id, slug, salt, iterations, secret_hash) values ('t1', 'lien', 's', 1, 'h') returning id`))[0].id;
  await q(`insert into public.review_access_failures (link_id, ip, at) values ($1, 'vieille', now() - interval '2 days'), ($1, 'fraiche', now() - interval '1 hour')`, [lk]);
  // Statistiques des tutoriels
  await q(`insert into public.tutorial_events (session_id, event_name, created_at) values ('vieux', 'step', now() - interval '14 months'), ('recent', 'step', now() - interval '12 months')`);

  await q(`select public.purge_retention_data()`);

  check('demandes d\'accès : plus de 12 mois sans réponse -> effacées ; récentes ou invitées il y a peu -> gardées',
    (await list(`select email from public.access_requests order by email`)) === 'invitee-recemment@x.test,recente@x.test');
  check('l\'invitation liée à une demande effacée reste (le lien devient vide)', (await q(`select access_request_id from public.invites where email = 'vieille@x.test'`))[0].access_request_id === null);
  check('invitations : jamais suivie d\'une connexion depuis 12 mois -> effacée ; personne venue ou invitation récente -> gardée',
    (await list(`select email from public.invites order by email`)) === 'pas-encore-venue@x.test,venue-compositeur@x.test,venue-sans-profil@x.test,vieille@x.test');
  check('IP après mot de passe erroné (AdReel) : plus d\'un jour -> effacée, récente -> gardée (le frein continue de compter)', (await list(`select ip from public.ad_reel_access_failures`)) === 'fraiche');
  check('IP après mot de passe erroné (relecture) : idem', (await list(`select ip from public.review_access_failures`)) === 'fraiche');
  check('statistiques des tutoriels : plus de 13 mois -> effacées', (await list(`select session_id from public.tutorial_events`)) === 'recent');
  const counts = async () => JSON.stringify(await q(`select (select count(*) from public.access_requests) a, (select count(*) from public.invites) i,
    (select count(*) from public.ad_reel_access_failures) f, (select count(*) from public.review_access_failures) r, (select count(*) from public.tutorial_events) t`));
  const before = await counts();
  await q(`select public.purge_retention_data()`);
  check('relancée, elle n\'efface rien de plus', (await counts()) === before);
  const priv = (await q(`select has_function_privilege('anon', 'public.purge_retention_data()', 'execute') a, has_function_privilege('authenticated', 'public.purge_retention_data()', 'execute') b`))[0];
  check('ni un visiteur ni un compte connecté ne peut la lancer', !priv.a && !priv.b);
  check('planifiée chaque jour', /^select cron\.schedule\('purge-retention-data', '25 3 \* \* \*'/m.test(fs.readFileSync(path.join(__dirname, 'supabase/migrations/20261209110000_retention_purges.sql'), 'utf-8')));
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
