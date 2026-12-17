// Lot 8 (17/12, migration 20261218040000) : réponses aux notes (parent_id), feu vert project_note_threads, « résolu » en cascade,
// compteur « non résolues » sur les notes de tête seulement. Base jetable PGlite. Plus des contrôles de page (pastilles, fil, compteur).
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  const fs = require('fs'), path = require('path');
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const page = fs.readFileSync(path.join(__dirname, 'projet.html'), 'utf8');
  check('page : le compteur se remet à jour (refreshOpenNotesCount) à l\'ajout, la résolution et la suppression', (page.match(/refreshOpenNotesCount\(\)/g) || []).length >= 6);
  check('page : pastilles + fil dans la colonne du tchat + lignes « a commenté »', /function pastillesHtml/.test(page) && /function renderThreadChat/.test(page) && /function fileCommentLine/.test(page));
  check('page : tout est derrière S.threads (feu vert fermé = comme avant)', /S\.threads && S\.thread && renderThreadChat/.test(page) && /if \(!S\.threads \|\| !a\) return;/.test(page));
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('FAIL - PGlite absent : ' + e.message); process.exit(1); }
  const db = await freshDb();
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const val = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const fails = async (sql, args, re) => { try { await db.query(sql, args); return false; } catch (e) { return re ? re.test(e.message) : true; } };
  const mk = async (n, email) => { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); };
  await db.query(`update public.beta_program set full_access = false`);
  await db.query(`update public.feature_flags set released = true where key = 'projects'`);
  await db.query(`update public.feature_flags set released = false where key = 'project_note_threads'`);
  await mk(1, 'compo@x.test'); await mk(2, 'studio@x.test'); await mk(5, 'intrus@x.test');
  await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'starter')`, [U(1)]);
  await as(1);
  const pj = await val(`select public.create_project('Kou de Maître', '')`);
  const link = (await val(`select public.add_project_asset($1, '{"kind":"link","url":"https://exemple.com/ref"}'::jsonb, true)`, [pj])).id;
  await as(1); const inv = await val(`select public.invite_project_member($1, $2)`, [pj, 'studio@x.test']);
  await as(2); await q(`select public.respond_project_invitation($1, true)`, [inv]);
  const add = (n, body, at, priv) => { return as(n).then(() => val(`select public.add_project_annotation($1, 'asset', $2, $3, $4, null, null, $5)`, [pj, link, at == null ? null : at, body, !!priv])); };
  const list = async n => { await as(n); return val(`select public.list_project_annotations($1, 'asset', $2)`, [pj, link]); };
  const count = async n => { await as(n); return (await val(`select public.get_project_content($1)`, [pj])).openAnnotations; };

  const n1 = await add(1, 'Trop de basse', 12);
  const n2 = await add(1, 'Commentaire du fichier', null);
  check('feu vert fermé : annoncé fermé', (await (async () => { await as(2); return val(`select public.project_note_threads_open($1)`, [pj]); })()) === false);
  await as(2);
  check('feu vert fermé : réponse refusée', await fails(`select public.add_project_reply($1, 'ok')`, [n1], /pas encore ouvertes/));

  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await as(2);
  check('créateur admin : ouvert pour son invité', (await val(`select public.project_note_threads_open($1)`, [pj])) === true);
  const r1 = await val(`select public.add_project_reply($1, 'Je baisse de 3 dB')`, [n1]);
  const r2 = await val(`select public.add_project_reply($1, 'Merci')`, [n1]);
  let l = await list(1);
  const rep = l.find(x => x.id === r1);
  check('réponse accrochée à la note (parentId), sans instant, même cible', rep && rep.parentId === n1 && rep.atSeconds == null && rep.targetId === link);
  check('la note de tête et le commentaire du fichier n\'ont pas de parent', l.filter(x => !x.parentId).length === 2);
  await as(2);
  check('répondre à une réponse : refusé', await fails(`select public.add_project_reply($1, 'x')`, [r1], /note de tête/));
  check('réponse vide : refusée', await fails(`select public.add_project_reply($1, '  ')`, [n1], /vide/));
  await as(5);
  check('un intrus ne peut pas répondre', await fails(`select public.add_project_reply($1, 'x')`, [n1]));
  check('l\'auteur de la note est prévenu (cloche)', (await q(`select payload from public.project_notifications where profile_id = $1 and project_id = $2`, [U(1), pj])).some(x => x.payload.reply === true));
  check('compteur : seulement les notes de tête (2, pas 4)', (await count(1)) === 2);

  await as(1); await q(`select public.resolve_project_annotation($1, true)`, [n1]);
  l = await list(1);
  check('résoudre la note résout ses réponses (cachées, pas supprimées)', l.filter(x => x.id === n1 || x.parentId === n1).every(x => x.resolved) && l.length === 4);
  check('compteur après résolution : 1', (await count(1)) === 1);
  await as(2); await q(`select public.add_project_reply($1, 'Finalement non')`, [n1]);
  l = await list(1);
  check('répondre rouvre le fil', l.filter(x => x.id === n1 || x.parentId === n1).every(x => !x.resolved));
  check('compteur rouvert : 2', (await count(1)) === 2);

  // note privée : sa réponse reste privée et invisible aux autres
  const p1 = await add(2, 'Idée perso', 30, true);
  await as(2); const pr = await val(`select public.add_project_reply($1, 'Pour moi')`, [p1]);
  l = await list(1);
  check('note privée : ni elle ni sa réponse ne sortent chez un autre membre', !l.some(x => x.id === p1 || x.id === pr));
  await as(1);
  check('note privée : un autre membre ne peut pas y répondre', await fails(`select public.add_project_reply($1, 'x')`, [p1]));

  await as(1); await q(`select public.delete_project_annotation($1)`, [n1]);
  check('supprimer une note supprime ses réponses', !(await list(1)).some(x => x.parentId === n1));
  console.log(failures ? `${failures} échec(s)` : 'Tout est OK');
  process.exit(failures ? 1 : 0);
})();
