// Nettoyage du stockage (migration 20261212020000_storage_cleanup, 12/12) : fichiers remplacés effaçables par leur
// propriétaire, fichiers de vidéos / de Projets effacés sur R2 même si le navigateur ne l'a pas fait. Base jetable PGlite,
// puis le VRAI code de l'Edge Function clean-unused-files, branché sur cette base avec un faux R2.
const fs = require('fs');
const path = require('path');
const { stripTypeScriptTypes } = require('module');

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
  const MB = 1048576;
  const mk = async (n, email) => {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
    return (await q(`insert into public.composer_profiles (profile_id, handle) values ($1, $2) returning id`, [U(n), email.split('@')[0]]))[0].id;
  };
  const c1 = await mk(1, 'jean@x.test'), c2 = await mk(2, 'anne@x.test');
  const reg = (composer, p, size, age = '2 days') => q(`insert into public.media_files (path, owner_composer_id, size_bytes, reserved_at, verified_at) values ($1, $2, $3, now() - $4::interval, now())`, [p, composer, size, age]);
  const unref = (uid, kind = 'composer') => q(`select path from public.media_unreferenced_files($1, $2) order by path`, [kind, U(uid)]).then(r => r.map(x => x.path));

  // ---- Qui est « inutilisé » ----
  await q(`insert into public.tracks (id, owner_id, title, mode, layers) values ('tA', $1, 'Morceau', 'static', $2::jsonb)`, [c1, JSON.stringify([{ file: 'nouveau.ogg' }])]);
  await q(`insert into public.ad_reels (id, owner_id, label, profile, blocks) values ('r1', $1, 'R', '{}'::jsonb, $2::jsonb)`, [c1, JSON.stringify([{ type: 'photo', src: 'fond.png' }])]);
  await reg(c1, 'audio/tA/ancien.ogg', 5 * MB);
  await reg(c1, 'audio/tA/nouveau.ogg', 7 * MB);
  await reg(c1, `images/${c1}/vieux-fond.png`, 3 * MB);
  await reg(c1, `images/${c1}/fond.png`, 2 * MB);
  await reg(c1, 'audio/tA/en-cours.ogg', 4 * MB, '1 hour');
  await reg(c1, 'audio/tA/historique.ogg', 6 * MB);
  await reg(c2, 'audio/tZ/autre.ogg', 9 * MB);
  await q(`insert into public.audio_file_versions (track_id, owner_id, lineage, file) values ('tA', $1, gen_random_uuid(), 'historique.ogg')`, [c1]);
  const mine = await unref(1);
  check('ancien son remplacé et ancienne image : proposés', mine.includes('audio/tA/ancien.ogg') && mine.includes(`images/${c1}/vieux-fond.png`));
  check('son utilisé par un morceau et image utilisée par un AdReel : gardés', !mine.includes('audio/tA/nouveau.ogg') && !mine.includes(`images/${c1}/fond.png`));
  check('envoi de moins d’un jour : jamais proposé', !mine.includes('audio/tA/en-cours.ogg'));
  check('fichier mentionné par l’historique des versions audio : gardé', !mine.includes('audio/tA/historique.ogg'));
  check('le fichier d’un autre compte n’apparaît pas', !mine.includes('audio/tZ/autre.ogg') && (await unref(2)).join() === 'audio/tZ/autre.ogg');
  check('l’écran « Mon compte » ne fait pas la différence entre morceaux : un compte sans fichier reçoit une liste vide', (await unref(9)).length === 0);

  // Règle « gardé pour les fans » : le fichier remplacé d'un morceau dont un fan a gardé une version n'est jamais proposé.
  await q(`insert into public.tracks (id, owner_id, title, mode, layers, retired_at) values ('tR', $1, 'Retiré', 'static', '[]'::jsonb, now())`, [c1]).catch(() => {});
  await reg(c1, 'audio/tR/ancien.ogg', MB);
  check('morceau retiré (gardé pour les fans) : son ancien fichier n’est pas proposé', !(await unref(1)).includes('audio/tR/ancien.ogg'));
  await reg(c1, 'audio/tA/é à.ogg', MB);
  await q(`update public.ad_reels set blocks = $1::jsonb where id = 'r1'`, [JSON.stringify([{ src: 'fond.png', son: 'audio/tA/' + encodeURIComponent('é à.ogg') }])]);
  check('nom cité sous sa forme encodée : gardé', !(await unref(1)).includes('audio/tA/é à.ogg'));
  await q(`delete from public.media_files where path in ('audio/tR/ancien.ogg', 'audio/tA/é à.ogg')`);
  const c3 = await mk(3, 'admin@x.test');
  await q(`insert into public.admins (profile_id) values ($1)`, [U(3)]);
  await reg(c3, `images/${c3}/partage.png`, MB);
  check('compte admin : jamais proposé (ses fichiers servent aussi à la landing et aux démos)', (await unref(3)).length === 0);

  // ---- Droits : rien d'appelable depuis un navigateur ----
  for (const fn of ['media_unreferenced_files(text,uuid)', 'r2_queue_take(integer)', 'r2_queue_done(text[])', 'queue_r2_deletion()']) {
    check(`${fn} : fermée aux visiteurs et aux comptes`, await one(`select not has_function_privilege('anon', 'public.${fn}', 'execute') and not has_function_privilege('authenticated', 'public.${fn}', 'execute')`));
  }
  check('file d’effacement illisible depuis le navigateur', await one(`select not has_table_privilege('authenticated', 'public.r2_deletion_queue', 'select')`));

  // ---- File d'effacement : vidéos et fichiers de Projets ----
  await q(`insert into public.composer_videos (id, owner_id, title, base, file, size_bytes, upload_status) values ('vid1', $1, 'V', 'https://m/', 'a.mp4', $2, 'ready'), ('vid2', $1, 'V2', 'https://m/', 'b.mp4', $2, 'ready')`, [c1, 10 * MB]);
  await q(`delete from public.composer_videos where id = 'vid1'`);
  check('vidéo supprimée en base : son fichier est mis en file', (await q(`select path, bucket from public.r2_deletion_queue`)).map(r => r.bucket + ':' + r.path).join() === 'media:video/vid1/a.mp4');
  const PROJ = '11111111-1111-1111-1111-111111111111';
  await q(`insert into public.projects (id, title, owner_kind, owner_profile_id, created_by) values ($1, 'P', 'composer', $2, $2)`, [PROJ, U(1)]);
  await q(`insert into public.project_files (project_id, path, original_name, mime_type, size_bytes, status) values ($1, 'projects/p/a.png', 'a.png', 'image/png', $2, 'ready'), ($1, 'projects/p/b.png', 'b.png', 'image/png', $2, 'ready')`, [PROJ, MB]);
  await q(`delete from public.projects where id = $1`, [PROJ]);
  check('Projet supprimé (en cascade) : ses fichiers sont mis en file, dans le seau privé', (await q(`select path from public.r2_deletion_queue where bucket = 'projects' order by path`)).map(r => r.path).join() === 'projects/p/a.png,projects/p/b.png');
  await q(`insert into public.composer_videos (id, owner_id, title, base, file, size_bytes, upload_status) values ('vid3', $1, 'V3', 'https://m/', 'a.mp4', $2, 'ready')`, [c1, MB]);
  await q(`insert into public.r2_deletion_queue (path, bucket) values ('video/vid3/a.mp4', 'media')`);
  check('chemin encore référencé par une ligne : retiré de la file, jamais rendu à effacer', !(await q(`select path from public.r2_queue_take(50)`)).some(r => r.path === 'video/vid3/a.mp4') && (await one(`select count(*)::int from public.r2_deletion_queue where path = 'video/vid3/a.mp4'`)) === 0);

  // ---- Les vraies Edge Functions, sur cette base, avec un faux R2 ----
  const r2 = { calls: [], refuse: false };
  class AwsClient { async fetch(url, o = {}) { r2.calls.push((o.method || 'GET') + ' ' + url); return r2.refuse ? { ok: false, status: 500 } : { ok: true, status: 204 }; } }
  let currentUser = null;
  const call = async (fn, args) => {
    const keys = Object.keys(args || {});
    const list = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
    const vals = keys.map(k => (Array.isArray(args[k]) && k === 'p_paths' ? `{${args[k].map(p => '"' + p + '"').join(',')}}` : args[k]));
    try {
      if (['media_unreferenced_files', 'r2_queue_take'].includes(fn)) return { data: await q(`select * from public.${fn}(${list})`, vals), error: null };
      return { data: await one(`select public.${fn}(${list})`, vals), error: null };
    } catch (e) { return { data: null, error: { code: e.code, message: e.message } }; }
  };
  const createClient = () => ({
    auth: { getUser: async () => ({ data: { user: currentUser ? { id: currentUser } : null } }) },
    rpc: (fn, args) => call(fn, args),
    from: table => ({ select: cols => ({ eq: (col, v) => ({ maybeSingle: async () => ({ data: (await q(`select ${cols} from public.${table} where ${col} = $1`, [v]))[0] || null, error: null }) }) }) }),
  });
  const env = { R2_ACCOUNT_ID: 'acc', R2_BUCKET: 'public-bucket', R2_PROJECTS_BUCKET: 'private-bucket', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', SUPABASE_URL: 'u', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 'r' };
  const load = name => {
    const js = stripTypeScriptTypes(fs.readFileSync(path.join(__dirname, 'supabase/functions', name, 'index.ts'), 'utf8')).replace(/^import .*$/gm, '');
    let handler;
    new Function('Deno', 'createClient', 'AwsClient', 'console', js)({ serve: h => { handler = h; }, env: { get: k => env[k] } }, createClient, AwsClient, { error: () => {}, log: () => {} });
    return async (body, jwt = 'jwt') => {
      const res = await handler({ method: 'POST', headers: { get: k => (k === 'Authorization' && jwt ? 'Bearer ' + jwt : '') }, json: async () => body });
      return { status: res.status, body: await res.json() };
    };
  };
  const clean = load('clean-unused-files');
  const deletes = () => r2.calls.filter(c => c.startsWith('DELETE ')).map(c => c.replace(/^DELETE https:\/\/acc\.r2\.cloudflarestorage\.com\//, ''));

  let res = await clean({ action: 'list', kind: 'composer' }, '');
  check('sans jeton : refusé', res.status === 401);
  currentUser = U(1);
  r2.calls = [];
  res = await clean({ action: 'list', kind: 'composer' });
  check('liste : les deux fichiers inutilisés, avec leur taille, sans chemin complet', res.status === 200 && res.body.count === 2 && res.body.bytes === 8 * MB && res.body.files.every(f => !f.name.includes('/')));
  check('lister n’efface RIEN du compte sur R2 (seule la file des vidéos supprimées est vidée au passage)', !deletes().some(d => d.includes('ancien.ogg') || d.includes('vieux-fond')) && Number(await one(`select count(*) from public.media_files where owner_composer_id = $1`, [c1])) === 6);
  r2.calls = []; r2.refuse = true;
  res = await clean({ action: 'erase', kind: 'composer' });
  check('R2 refuse l’effacement : rien n’est retiré du compte, l’échec est annoncé', res.body.erased === 0 && res.body.failed === 2 && Number(await one(`select count(*) from public.media_files where owner_composer_id = $1`, [c1])) === 6);
  r2.calls = []; r2.refuse = false;
  res = await clean({ action: 'erase', kind: 'composer' });
  check('effacement : les deux fichiers inutilisés seulement, le son dans les deux seaux, l’image dans le public', res.body.erased === 2 && res.body.freed === 8 * MB
    && deletes().sort().join() === [`private-bucket/audio/tA/ancien.ogg`, `public-bucket/audio/tA/ancien.ogg`, `public-bucket/images/${c1}/vieux-fond.png`].sort().join());
  check('… la place est rendue, les fichiers utilisés restent comptés', (await q(`select path from public.media_files where owner_composer_id = $1 order by path`, [c1])).map(r => r.path).join() === ['audio/tA/en-cours.ogg', 'audio/tA/historique.ogg', 'audio/tA/nouveau.ogg', `images/${c1}/fond.png`].sort().join());
  currentUser = U(2);
  r2.calls = [];
  res = await clean({ action: 'erase', kind: 'composer' });
  check('un autre compte n’efface que ses propres fichiers', res.body.erased === 1 && deletes().every(d => d.endsWith('audio/tZ/autre.ogg')));
  res = await clean({ action: 'list', kind: 'studio' });
  check('compte sans studio : rien à nettoyer', res.status === 404);
  res = await clean({ action: 'list', kind: 'n-importe-quoi' });
  check('type de compte invalide : refusé', res.status === 400);

  // ---- Filet de sécurité : la file est vidée par la fonction ----
  currentUser = U(1);
  await q(`insert into public.r2_deletion_queue (path, bucket) values ('video/vid1/a.mp4', 'media'), ('projects/p/a.png', 'projects'), ('projects/p/b.png', 'projects') on conflict do nothing`);
  r2.calls = []; r2.refuse = true;
  res = await clean({ action: 'drain' });
  check('R2 refuse : les fichiers restent en file pour la prochaine fois', res.body.drained === 0 && Number(await one(`select count(*) from public.r2_deletion_queue`)) === 3);
  r2.calls = []; r2.refuse = false;
  res = await clean({ action: 'drain' });
  check('vidage : vidéo dans le seau public, fichiers de Projet dans le privé, file vide ensuite', res.body.drained === 3
    && deletes().sort().join() === ['private-bucket/projects/p/a.png', 'private-bucket/projects/p/b.png', 'public-bucket/video/vid1/a.mp4'].join() && Number(await one(`select count(*) from public.r2_deletion_queue`)) === 0);

  if (failures) { console.log(`\n${failures} échec(s).`); process.exit(1); }
  console.log('\nTous les tests passent.');
})();
