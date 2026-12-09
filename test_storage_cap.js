// Plafond de stockage total par compte (migration 20261209100000_storage_cap, 9/12) : le serveur refuse l'envoi qui
// dépasse, laisse passer l'envoi légitime, ne supprime jamais rien. Base jetable PGlite, puis le VRAI code des Edge
// Functions create-media-signed-url et copy-track-files, branché sur cette base avec un faux R2.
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
  const fails = async (sql, args, re) => { try { await db.query(sql, args); return false; } catch (e) { return re ? re.test(e.message) : true; } };
  const GB = 1073741824, MB = 1048576;
  const FULL = /\[storage_full\|\d+\|\d+\]/;

  const mk = async (n, email) => {
    await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]);
    await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]);
    return (await q(`insert into public.composer_profiles (profile_id, handle) values ($1, $2) returning id`, [U(n), email.split('@')[0]]))[0].id;
  };
  const c1 = await mk(1, 'jean@x.test'), c2 = await mk(2, 'anne@x.test'), cAdmin = await mk(5, 'admin@x.test');
  await q(`insert into public.admins (profile_id) values ($1)`, [U(5)]);
  await q(`update public.composer_profiles set trial_ends_at = null`);
  const reserve = (composer, p, size) => one(`select public.reserve_media_files($1, null, $2::jsonb)`, [composer, JSON.stringify([{ path: p, size }])]);
  const used = n => one(`select public.storage_total_used('composer', $1)::bigint`, [U(n)]).then(Number);
  const limit = n => one(`select public.storage_limit_bytes($1, 'composer')`, [U(n)]).then(v => (v == null ? null : Number(v)));
  const beta = on => q(`update public.beta_program set full_access = $1`, [on]);
  const flag = on => q(`update public.feature_flags set released = $1 where key = 'storage_cap'`, [on]);

  // ---- Feu vert fermé : tout est compté, rien n'est refusé ----
  await beta(true);
  check('feu vert fermé : un envoi de 50 Go passe', await reserve(c2, `images/${c2}/enorme.png`, 50 * GB) === null);
  check('… et il est quand même inscrit au registre', await used(2) === 50 * GB);
  await q(`delete from public.media_files`);
  await flag(true);

  // ---- Plafonds ----
  check('bêta : plafond de 5 Go', await limit(1) === 5 * GB);
  check('admin : sans limite', await limit(5) === null);
  await beta(false);
  for (const [plan, gb] of [['free', 1], ['starter', 20], ['pro', 100]]) {
    await q(`update public.composer_profiles set plan = $1 where id = $2`, [plan, c1]);
    check(`hors bêta : ${plan} = ${gb} Go`, await limit(1) === gb * GB);
  }
  await q(`update public.composer_profiles set plan = 'starter', student_tier_declared = true where id = $1`, [c1]);
  check('Warrior étudiant : 10 Go', await limit(1) === 10 * GB);
  await q(`update public.composer_profiles set plan = 'free', student_tier_declared = false where id = $1`, [c1]);
  await q(`update public.plan_entitlements set amount = 2 where feature = 'storage_total_gb' and plan = 'free'`);
  check('une valeur se change avec une seule ligne', await limit(1) === 2 * GB);
  await q(`update public.plan_entitlements set amount = 1 where feature = 'storage_total_gb' and plan = 'free'`);
  await beta(true);
  await q(`insert into public.account_entitlement_overrides (profile_id, feature, allowed, amount) values ($1, 'storage_total_gb', true, 50)`, [U(1)]);
  check('exception pour un compte : passe avant le plafond bêta', await limit(1) === 50 * GB);
  await q(`delete from public.account_entitlement_overrides`);

  // ---- Refus et envoi légitime (free, hors bêta : 1 Go) ----
  await beta(false);
  check('envoi légitime : accepté', await reserve(c1, 'audio/t1/a.ogg', 900 * MB) === null);
  check('envoi qui arrive pile au plafond : accepté', await reserve(c1, `images/${c1}/pile.png`, GB - 900 * MB) === null);
  const refusal = await reserve(c1, 'audio/t1/b.ogg', 1);
  check('un octet de plus : refusé, avec un message lisible et le marqueur', /Plus assez de place : 1,0 Go utilisés sur 1,0 Go/.test(refusal) && FULL.test(refusal));
  check('un refus n’inscrit rien', await used(1) === GB);
  check('renvoyer un fichier déjà là (même taille) : accepté même plein', await reserve(c1, 'audio/t1/a.ogg', 900 * MB) === null);
  check('le remplacer par plus petit : accepté', await reserve(c1, 'audio/t1/a.ogg', 800 * MB) === null);
  check('… mais « réserver un octet » par-dessus ne fait pas oublier le gros fichier', await reserve(c1, 'audio/t1/a.ogg', 1) === null && await used(1) === GB);
  check('le plafond d’un compte ne touche pas un autre', await reserve(c2, 'audio/t2/a.ogg', 500 * MB) === null);
  check('admin : 500 Go acceptés', await reserve(cAdmin, `images/${cAdmin}/x.png`, 500 * GB) === null);
  await q(`update public.media_files set size_bytes = $1 where path = 'audio/t1/a.ogg'`, [3 * GB]);
  check('compte déjà au-delà (plafond baissé) : rien n’est supprimé', await used(1) > 3 * GB && await one(`select count(*)::int from public.media_files where owner_composer_id = $1`, [c1]) === 2);
  check('… et seul un nouvel envoi est refusé', FULL.test(await reserve(c1, 'audio/t1/c.ogg', 10)));
  check('plusieurs fichiers d’un coup : tout ou rien', FULL.test(await one(`select public.reserve_media_files($1, null, $2::jsonb)`, [c2, JSON.stringify([{ path: 'audio/t3/a.ogg', size: 300 * MB }, { path: 'audio/t3/b.ogg', size: 300 * MB }])])) && await used(2) === 500 * MB);
  check('chemin vidéo refusé par le registre (jamais compté deux fois)', await reserve(c2, 'video/v/a.mp4', 10) === 'Fichier invalide.');
  await q(`delete from public.media_files`);

  // ---- Vidéo et fichiers de Projets : même total ----
  await q(`update public.composer_profiles set plan = 'starter' where id = $1`, [c1]); // 20 Go au total, 5 Go de vidéo
  await q(`update public.feature_flags set released = true where key in ('video_upload', 'projects')`);
  await reserve(c1, 'audio/t1/gros.ogg', 19 * GB);
  const video = size => one(`select public.reserve_video_upload($1, 'video/vid1/export.mp4', $2)`, [c1, size]);
  check('vidéo qui tient dans le total : acceptée', await video(GB / 2) === null);
  check('la même vidéo renvoyée : acceptée (on ne la compte pas deux fois)', await video(GB / 2) === null);
  check('vidéo qui dépasse le total (mais pas le quota vidéo) : refusée par la base', await fails(`select public.reserve_video_upload($1, 'video/vid2/export.mp4', $2)`, [c1, 2 * GB], FULL));
  await video(1);
  check('vidéo : réserver « un octet » par-dessus ne fait pas baisser le total', Number(await one(`select size_bytes from public.composer_videos where id = 'vid1'`)) === GB / 2);
  check('… et aucune ligne vidéo n’est créée', await one(`select count(*)::int from public.composer_videos where id = 'vid2'`) === 0);
  const PROJ = '11111111-1111-1111-1111-111111111111';
  await q(`insert into public.projects (id, title, owner_kind, owner_profile_id, created_by) values ($1, 'P', 'composer', $2, $2)`, [PROJ, U(1)]);
  await as(1);
  check('fichier de Projet qui tient : accepté', !!(await one(`select public.reserve_project_file($1, 'a.png', $2)`, [PROJ, MB])));
  await q(`update public.media_files set size_bytes = $1 where path = 'audio/t1/gros.ogg'`, [20 * GB]);
  check('fichier de Projet quand c’est plein : refusé', await fails(`select public.reserve_project_file($1, 'b.png', $2)`, [PROJ, MB], FULL));
  check('compléter une vidéo existante reste possible quand c’est plein', !(await fails(`update public.composer_videos set title = 'x', upload_status = 'ready' where id = 'vid1'`)));
  await q(`delete from public.media_files`);

  // ---- Droits : rien n'est appelable depuis le navigateur sauf my_storage_usage ----
  for (const fn of ['reserve_media_files(uuid,uuid,jsonb)', 'release_media_file(text)', 'settle_media_file(text,bigint)', 'media_files_to_recheck(uuid,uuid)', 'storage_total_used(text,uuid)', 'storage_limit_bytes(uuid,text,boolean)', 'storage_items(text,uuid)', 'storage_refusal(text,uuid,uuid,bigint)']) {
    check(`${fn} : fermée aux visiteurs et aux comptes`, await one(`select not has_function_privilege('anon', 'public.${fn}', 'execute') and not has_function_privilege('authenticated', 'public.${fn}', 'execute')`));
  }
  check('registre illisible depuis le navigateur', await one(`select not has_table_privilege('authenticated', 'public.media_files', 'select') and not has_table_privilege('anon', 'public.media_files', 'delete')`));
  check('le serveur peut réserver', await one(`select has_function_privilege('service_role', 'public.reserve_media_files(uuid,uuid,jsonb)', 'execute')`));

  // ---- Effacement ----
  await reserve(c1, 'audio/t1/vieux.ogg', 100);
  await q(`update public.media_files set reserved_at = now() - interval '1 hour'`);
  await q(`select public.release_media_file('audio/t1/vieux.ogg')`);
  check('effacer un fichier envoyé depuis longtemps libère la place', await used(1) === await one(`select public.owner_storage_used('composer', $1)::bigint`, [U(1)]).then(Number));
  await reserve(c1, 'audio/t1/neuf.ogg', 100);
  await q(`select public.release_media_file('audio/t1/neuf.ogg')`);
  check('effacé pendant que l’URL d’envoi vit encore : reste compté, à revérifier', await one(`select delete_requested_at is not null from public.media_files where path = 'audio/t1/neuf.ogg'`));
  await q(`update public.media_files set reserved_at = now() - interval '1 hour'`);
  check('… puis proposé à la revérification', (await q(`select * from public.media_files_to_recheck($1, null)`, [c1])).length === 1);
  await q(`select public.settle_media_file('audio/t1/neuf.ogg', null)`);
  check('fichier vraiment absent : retiré du compte', await one(`select count(*)::int from public.media_files`) === 0);
  await reserve(c1, 'audio/t1/rate.ogg', 100);
  check('envoi tout juste autorisé : pas encore revérifié', (await q(`select * from public.media_files_to_recheck($1, null)`, [c1])).length === 0);
  await q(`select public.settle_media_file('audio/t1/rate.ogg', null)`);
  check('… et impossible à retirer tant que son URL vit', await one(`select count(*)::int from public.media_files`) === 1);
  await q(`update public.media_files set reserved_at = now() - interval '2 hours'`);
  check('une heure après, un envoi jamais confirmé est revérifié', (await q(`select * from public.media_files_to_recheck($1, null)`, [c1])).length === 1);
  await q(`select public.settle_media_file('audio/t1/rate.ogg', 40)`);
  check('fichier présent : sa vraie taille est retenue, et on ne le revérifie plus', Number(await one(`select size_bytes from public.media_files`)) === 40 && (await q(`select * from public.media_files_to_recheck($1, null)`, [c1])).length === 0);
  await q(`delete from public.media_files`);

  // ---- « Place utilisée » ----
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('tA', $1, 'Gros morceau', 'static'), ('tB', $1, 'Petit', 'static')`, [c1]);
  await q(`insert into public.ad_reels (id, owner_id, label, profile, blocks) values ('r1', $1, 'R', '{}'::jsonb, '[]'::jsonb)`, [c1]);
  await q(`insert into public.ad_reel_tracks (ad_reel_id, track_id, position, owner_id) values ('r1', 'tA', 0, $1)`, [c1]);
  await reserve(c1, 'audio/tA/0.ogg', 300 * MB);
  await reserve(c1, 'audio/tB/0.ogg', 2 * MB);
  await reserve(c1, `images/${c1}/photo.png`, 5 * MB);
  await flag(false);
  await as(1);
  check('feu vert fermé : un compte ordinaire ne voit pas la jauge', (await one(`select public.my_storage_usage()`)).visible === false);
  await as(5);
  const adminView = await one(`select public.my_storage_usage()`);
  check('… l’admin la voit, sans limite', adminView.visible === true && adminView.active === false && adminView.accounts[0].limitBytes === null);
  await flag(true);
  await as(1);
  const view = await one(`select public.my_storage_usage(true)`);
  const items = view.accounts[0].items;
  check('liste du plus lourd au plus léger', items.length >= 4 && items.every((x, i) => !i || items[i - 1].bytes >= x.bytes));
  const big = items.find(x => x.id === 'tA');
  check('morceau sur un AdReel signalé « page publique », pas « vendu »', big && big.title === 'Gros morceau' && big.onPublicPage === true && big.sold === false);
  check('images regroupées, vidéo et fichiers de Projet présents', ['images', 'video', 'project'].every(t => items.some(x => x.type === t)));
  await as(0);
  check('visiteur sans compte : rien', (await one(`select public.my_storage_usage()`)).visible === false);

  // ---- Suppression de compte : le registre suit la file d'effacement ----
  await q(`insert into public.account_deletion_files (profile_id, bucket, prefix, keep_keys) values ($1, 'public', 'audio/tA/', '{}'), ($1, 'public', 'audio/tB/', '{audio/tB/0.ogg}')`, [U(1)]);
  check('fichiers effacés avec le compte retirés du registre, fichiers gardés conservés', (await q(`select path from public.media_files where path like 'audio/%' order by path`)).map(r => r.path).join() === 'audio/tB/0.ogg');

  // ---- Les vraies Edge Functions, sur cette base, avec un faux R2 ----
  await q(`delete from public.media_files`);
  await q(`update public.composer_profiles set plan = 'free' where id = $1`, [c2]);
  const r2 = { calls: [], listing: '', present: new Map() };
  class AwsClient {
    async sign(url, o) { return { url: url + '&sig=1', method: o.method }; }
    async fetch(url, o = {}) {
      r2.calls.push((o.method || 'GET') + ' ' + url);
      if (url.includes('list-type=2')) return { ok: true, status: 200, text: async () => r2.listing };
      if (o.method === 'HEAD') {
        const hit = [...r2.present].find(([p]) => url.endsWith('/' + p));
        return hit ? { ok: true, status: 200, headers: { get: () => String(hit[1]) } } : { ok: false, status: 404 };
      }
      return { ok: true, status: 204 };
    }
  }
  let currentUser = null, currentComposer = null, rpcMissing = false;
  const call = async (fn, args) => {
    if (rpcMissing && fn === 'reserve_media_files') return { data: null, error: { code: 'PGRST202', message: 'introuvable' } };
    const keys = Object.keys(args || {});
    const list = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
    const vals = keys.map(k => (Array.isArray(args[k]) && k === 'p_files' ? JSON.stringify(args[k]) : args[k]));
    try {
      if (fn === 'media_files_to_recheck') return { data: (await q(`select * from public.${fn}(${list}) as t(p)`, vals)).map(r => r.p), error: null };
      return { data: await one(`select public.${fn}(${list})`, vals), error: null };
    } catch (e) { return { data: null, error: { code: e.code, message: e.message } }; }
  };
  const createClient = () => ({
    auth: { getUser: async () => ({ data: { user: { id: currentUser } } }) },
    rpc: (fn, args) => (fn === 'ensure_composer_profile' ? Promise.resolve({ data: currentComposer, error: null }) : call(fn, args)),
    from: table => ({ select: cols => ({ eq: (col, v) => ({ maybeSingle: async () => ({ data: (await q(`select ${cols} from public.${table} where ${col} = $1`, [v]))[0] || null, error: null }) }) }) }),
  });
  const env = { R2_ACCOUNT_ID: 'acc', R2_BUCKET: 'public-bucket', R2_PROJECTS_BUCKET: 'private-bucket', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', SUPABASE_URL: 'u', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 'r' };
  const load = name => {
    const js = stripTypeScriptTypes(fs.readFileSync(path.join(__dirname, 'supabase/functions', name, 'index.ts'), 'utf8')).replace(/^import .*$/gm, '');
    let handler;
    new Function('Deno', 'createClient', 'AwsClient', 'console', js)({ serve: h => { handler = h; }, env: { get: k => env[k] } }, createClient, AwsClient, { error: () => {}, log: () => {} });
    return async body => {
      const res = await handler({ method: 'POST', headers: { get: k => (k === 'Authorization' ? 'Bearer jwt' : '') }, json: async () => body });
      return { status: res.status, body: await res.json() };
    };
  };
  const sign = load('create-media-signed-url');
  currentUser = U(2); currentComposer = c2; await as(2);

  let res = await sign({ path: 'audio/neuf/0.ogg', method: 'PUT', size: 100 * MB });
  check('fonction : envoi légitime signé', res.status === 200 && !!res.body.url);
  check('… et inscrit au registre avec sa taille', Number(await one(`select size_bytes from public.media_files where path = 'audio/neuf/0.ogg'`)) === 100 * MB);
  await reserve(c2, `images/${c2}/plein.png`, GB - 100 * MB);
  res = await sign({ path: 'audio/neuf/1.ogg', method: 'PUT', size: MB });
  check('fonction : envoi au-delà du plafond refusé (403), aucune URL', res.status === 403 && res.body.code === 'storage_full' && FULL.test(res.body.error) && !res.body.url);
  res = await sign({ path: `images/${c2}/autre.png`, method: 'PUT', size: MB });
  check('fonction : refusé aussi pour une image', res.status === 403);
  res = await sign({ path: `fonts/${c2}/f.woff2`, method: 'PUT', size: MB });
  check('fonction : refusé aussi pour une police', res.status === 403);
  await q(`insert into public.account_entitlement_overrides (profile_id, feature, allowed, amount) values ($1, 'video_storage_gb', true, 5)`, [U(2)]); // un compte gratuit n'a pas la vidéo
  res = await sign({ path: 'video/vidX/a.mp4', method: 'PUT', size: MB });
  check('fonction : refusé aussi pour une vidéo, avec le même code', res.status === 403 && FULL.test(res.body.error));

  await q(`update public.media_files set reserved_at = now() - interval '1 hour'`);
  r2.calls = [];
  res = await sign({ path: 'audio/neuf/0.ogg', method: 'DELETE' });
  check('effacement : fait par le serveur dans les deux seaux', ['public-bucket', 'private-bucket'].every(b => r2.calls.some(c => c.startsWith('DELETE ') && c.includes(`/${b}/audio/neuf/0.ogg`))));
  check('… la place est rendue, et le navigateur reçoit toujours son URL', res.status === 200 && !!res.body.url && await one(`select count(*)::int from public.media_files where path = 'audio/neuf/0.ogg'`) === 0);
  res = await sign({ path: 'audio/neuf/1.ogg', method: 'PUT', size: MB });
  check('après avoir libéré de la place, l’envoi repasse', res.status === 200);

  // Un envoi autorisé mais jamais arrivé ne reste pas compté ; un fichier bien arrivé, si.
  await q(`delete from public.media_files`);
  await reserve(c2, 'audio/neuf/rate.ogg', 900 * MB);
  await reserve(c2, `images/${c2}/arrive.png`, 100 * MB);
  r2.present.set(`images/${c2}/arrive.png`, 100 * MB);
  await q(`update public.media_files set reserved_at = now() - interval '2 hours'`);
  res = await sign({ path: 'audio/neuf/3.ogg', method: 'PUT', size: 150 * MB });
  check('fonction : un envoi raté d’il y a une heure ne bloque plus les suivants', res.status === 200 && await one(`select count(*)::int from public.media_files where path = 'audio/neuf/rate.ogg'`) === 0);
  check('… et le fichier réellement présent reste compté', await one(`select count(*)::int from public.media_files where path like 'images/%'`) === 1);

  rpcMissing = true;
  res = await sign({ path: 'audio/neuf/2.ogg', method: 'PUT', size: MB });
  check('fonction déployée avant la migration : les envois passent comme avant', res.status === 200);
  rpcMissing = false;

  const copy = load('copy-track-files');
  await q(`delete from public.media_files`);
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('src', $1, 'Source', 'static')`, [c2]);
  const listing = size => `<R><Contents><Key>audio/src/0.ogg</Key><Size>${size}</Size></Contents><Contents><Key>audio/src/1.ogg</Key><Size>${size}</Size></Contents></R>`;
  r2.listing = listing(10 * MB);
  res = await copy({ fromTrackId: 'src', toTrackId: 'copie1' });
  check('copie d’un morceau : acceptée et comptée', res.status === 200 && Number(await one(`select sum(size_bytes) from public.media_files where path like 'audio/copie1/%'`)) === 20 * MB);
  r2.listing = listing(600 * MB); r2.calls = [];
  res = await copy({ fromTrackId: 'src', toTrackId: 'copie2' });
  check('copie qui dépasserait : refusée avant de copier quoi que ce soit', res.status === 403 && res.body.code === 'storage_full' && !r2.calls.some(c => c.startsWith('PUT ')));

  // ---- Reprise de l'existant : à qui revient chaque fichier ----
  const { attribute } = require('./scripts/backfill-media-files.js');
  const owners = { tracks: new Map([['t', 'C1']]), sfx: new Map([['s', 'C2']]), composers: new Set(['C1']), studios: new Set(['S1']), claims: new Map([['tracks/brouillon', { composer: 'C3', studio: null }]]) };
  const { rows, orphans } = attribute([
    { path: 'audio/t/a.ogg', size: 1 }, { path: 'audio/t/a.ogg', size: 1 }, { path: 'audio/sfx-s/a.ogg', size: 2 }, { path: 'audio/brouillon/a.ogg', size: 3 },
    { path: 'images/C1/p.png', size: 4 }, { path: 'images/S1/p.png', size: 5 }, { path: 'images/photo-main.jpg', size: 6 }, { path: 'tuto/x.mp4', size: 7 }, { path: 'video/v/a.mp4', size: 8 },
  ], owners);
  check('reprise : morceau, Sfx, brouillon, dossiers compositeur et studio attribués, sans doublon', rows.map(r => r.composer || r.studio).join() === 'C1,C2,C3,C1,S1');
  check('reprise : ancienne image à plat comptée à personne, tutos et vidéos ignorés', orphans.length === 1 && orphans[0].size === 6);

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est vert');
  process.exit(failures ? 1 : 0);
})();
