// Notes de morceau entre membres d'un Projet (11/12, migration 20261211070000) : état du lecteur gardé avec la note, feu vert
// « project_track_notes » (ouvert pour soi OU pour le créateur du Projet), propriétaire du morceau prévenu, notes dans le
// Backstage du propriétaire, e-mail récapitulatif groupé (claim/release). Base jetable PGlite.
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
  await db.query(`update public.beta_program set full_access = false`);
  await db.query(`update public.feature_flags set released = true where key = 'projects'`);
  await db.query(`update public.feature_flags set released = false where key = 'project_track_notes'`);

  await mk(1, 'compo@x.test'); await mk(2, 'studio@x.test'); await mk(3, 'autre@x.test'); await mk(5, 'intrus@x.test');
  const c1 = (await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'starter') returning id`, [U(1)]))[0].id;
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('t1', $1, 'Thème combat', 'vertical')`, [c1]);
  await as(1);
  const pj = await val(`select public.create_project('Kou de Maître', '')`);
  const track = (await val(`select public.add_project_asset($1, '{"kind":"track","trackId":"t1","title":"Combat"}'::jsonb, true)`, [pj])).id;
  const link = (await val(`select public.add_project_asset($1, '{"kind":"link","url":"https://exemple.com/ref"}'::jsonb, true)`, [pj])).id;
  for (const [n, email] of [[2, 'studio@x.test'], [3, 'autre@x.test']]) {
    await as(1); const inv = await val(`select public.invite_project_member($1, $2)`, [pj, email]);
    await as(n); await q(`select public.respond_project_invitation($1, true)`, [inv]);
  }
  const state = { t: 42.5, where: 'Combat', level: 1, levelCount: 3, muted: ['piano'] };
  const add = (args) => val(`select public.add_project_annotation($1, 'asset', $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [pj, args.target || track, args.at == null ? null : args.at, args.body, args.to || null, args.part || null, !!args.priv, args.state ? JSON.stringify(args.state) : null]);
  const notifs = async n => q(`select kind, payload, read_at, emailed_at from public.project_notifications where profile_id = $1 and project_id = $2 order by id`, [U(n), pj]);

  // ---- Feu vert fermé pour tout le monde : comme avant ----
  await as(2);
  check('fermé : fonction annoncée fermée', (await val(`select public.project_track_notes_open($1)`, [pj])) === false);
  check('fermé : note avec état du lecteur refusée', await fails(`select public.add_project_annotation($1, 'asset', $2, 1, 'x', null, null, false, '{"t":1}'::jsonb)`, [pj, track], /pas encore ouvertes/));
  await add({ at: 10, body: 'Sans état, comme avant' });
  check('fermé : note sans état acceptée', (await val(`select public.list_project_annotations($1, 'asset', $2)`, [pj, track])).length === 1);
  check('fermé : le propriétaire du morceau n\'est pas prévenu', (await notifs(1)).length === 0);
  await add({ at: 11, body: 'Adressée', to: U(3) });
  check('fermé : note adressée prévenue sans récapitulatif (e-mail immédiat)', (await notifs(3)).length === 1 && (await notifs(3))[0].payload.recap === false);

  // ---- Le créateur du Projet est admin : la fonction suit le créateur ----
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await as(2);
  check('créateur admin : ouvert pour son invité', (await val(`select public.project_track_notes_open($1)`, [pj])) === true);
  const n1 = await add({ at: 42.5, part: 'Combat', body: 'La basse est trop forte ici', state });
  const listed = (await val(`select public.list_project_annotations($1, 'asset', $2)`, [pj, track])).find(n => n.id === n1);
  check('état du lecteur gardé et rendu par la liste', listed && listed.state && listed.state.where === 'Combat' && listed.state.muted[0] === 'piano');
  const owner = await notifs(1);
  check('propriétaire du morceau prévenu (cloche), note marquée « sur ton morceau »', owner.length === 1 && owner[0].payload.onYourTrack === true && owner[0].payload.recap === true);
  check('état sur autre chose qu\'un morceau : refusé', await fails(`select public.add_project_annotation($1, 'asset', $2, 1, 'x', null, null, false, '{"t":1}'::jsonb)`, [pj, link], /que sur un morceau/));
  check('état qui n\'est pas un objet : refusé', await fails(`select public.add_project_annotation($1, 'asset', $2, 1, 'x', null, null, false, '[1]'::jsonb)`, [pj, track], /invalide/));
  await add({ at: 50, body: 'Idée perso', priv: true, state });
  check('note privée : le propriétaire n\'est pas prévenu', (await notifs(1)).length === 1);
  await add({ at: 60, body: 'Pour toi', to: U(1), state });
  check('propriétaire destinataire : prévenu une seule fois', (await notifs(1)).length === 2);
  await as(1); await add({ at: 70, body: 'Ma propre note', state });
  check('le propriétaire n\'est pas prévenu de ses propres notes', (await notifs(1)).length === 2);
  check('un non-membre ne lit pas l\'état', await (async () => { await as(5); return fails(`select public.list_project_annotations($1)`, [pj]); })());

  // ---- Backstage du propriétaire ----
  await as(1);
  const sum = await val(`select public.list_my_track_project_notes(null)`);
  check('Backstage : résumé par morceau (notes visibles, sans la note privée de l\'autre)', sum.t1 && sum.t1.total === 5);
  const bs = await val(`select public.list_my_track_project_notes('t1')`);
  check('Backstage : notes du morceau avec le Projet et l\'état', bs.length === 5 && bs.every(n => n.projectTitle === 'Kou de Maître') && bs.some(n => n.state && n.state.where === 'Combat'));
  check('Backstage : la note privée de l\'invité n\'y est pas', !bs.some(n => n.body === 'Idée perso'));
  await as(2);
  check('Backstage : un membre qui ne possède pas le morceau ne voit rien', (await val(`select public.list_my_track_project_notes('t1')`)).length === 0);
  await as(3);
  check('Backstage : un compte sans profil compositeur ne voit rien', Object.keys(await val(`select public.list_my_track_project_notes(null)`)).length === 0);

  // ---- E-mail récapitulatif (envoyé par le serveur, 12/12) ----
  await as(null);
  const claim = () => val(`select public.claim_due_project_note_emails()`);
  const hour = ts => val(`select public.project_note_digest_hour($1::timestamptz)`, [ts]);
  check('heures d\'envoi : 8 h et 13 h à Paris en hiver (UTC+1)', await hour('2026-12-14 07:00:00+00') && await hour('2026-12-14 12:00:00+00'));
  check('heures d\'envoi : 8 h et 13 h à Paris en été (UTC+2)', await hour('2027-07-14 06:00:00+00') && await hour('2027-07-14 11:00:00+00'));
  check('heures d\'envoi : rien à 9 h, 12 h, minuit ni 7 h', !(await hour('2026-12-14 08:00:00+00')) && !(await hour('2026-12-14 11:00:00+00'))
    && !(await hour('2026-12-14 23:00:00+00')) && !(await hour('2026-12-14 06:00:00+00')));
  const first = await claim();
  const forOwner = first.find(r => r.profileId === U(1));
  check('récapitulatif : les notes du propriétaire groupées dans un seul envoi', forOwner && forOwner.notices.length === 2 && forOwner.projectTitle === 'Kou de Maître' && forOwner.projectId === pj);
  check('récapitulatif : un seul élément par destinataire', new Set(first.map(r => r.profileId + r.projectId)).size === first.length);
  check('récapitulatif : la note adressée avant l\'ouverture (e-mail immédiat) n\'y est pas', !first.some(r => r.profileId === U(3)));
  check('récapitulatif : rien de neuf, rien ne part', (await claim()).length === 0);
  await as(2); await add({ at: 80, body: 'Encore une', state });
  await as(3); await add({ at: 85, body: 'Et une autre personne', state }); await as(null);
  const second = await claim();
  const own2 = second.filter(r => r.profileId === U(1));
  check('récapitulatif : deux auteurs, un seul e-mail au propriétaire', own2.length === 1 && own2[0].notices.length === 2);
  await q(`select public.release_project_note_emails($1::bigint[])`, [own2[0].notices.map(n => n.id)]);
  check('échec d\'envoi : les notes sont rendues pour le prochain e-mail', (await claim()).filter(r => r.profileId === U(1)).length === 1);
  await as(2); await add({ at: 95, body: 'Vue avant envoi', state });
  await as(1); await q(`select public.mark_project_notifications_read($1)`, [pj]);
  await as(null);
  check('récapitulatif : une note déjà vue ne part jamais', (await claim()).every(r => r.profileId !== U(1)));
  check('tâche programmée : passe sans erreur', await (async () => { await q(`select public.project_note_digest_tick()`); return true; })());
  check('tâche programmée : à chaque heure pile', /cron\.schedule\('project-notes-digest', '0 \* \* \* \*'/.test(require('fs').readFileSync(require('path').join(__dirname, 'supabase/migrations/20261212090000_project_note_digest.sql'), 'utf8')));
  check('récapitulatif : réservé au serveur (ni anon ni authenticated)', (await val(`select bool_or(has_function_privilege(r, f, 'execute')) from unnest(array['anon','authenticated']) r,
    unnest(array['public.claim_due_project_note_emails()', 'public.release_project_note_emails(bigint[])', 'public.project_note_digest_tick()', 'public.project_note_digest_due()']) f`)) === false);

  console.log(failures ? `${failures} échec(s)` : 'Tout est OK');
  process.exit(failures ? 1 : 0);
})();
