// Relecture du lot 1 robustesse (9/12), défauts 2 et 3 -- règles en base, sur une base jetable PGlite (toutes les migrations).
//
// Défaut 2 -- claim_my_publication réserve la publication au début : la date en base passe de celle du chargement à celle de
//   la publication en UNE opération, ou rien ne change. Deux onglets partis de la même version : le second est refusé, même
//   si le premier échoue ensuite. Fonction security definer, search_path fixé, fermée à anon, limitée au compte connecté.
// Défaut 3 -- remove_my_examples garde un pack d'exemple utilisé par un projet vidéo (avec ses morceaux et Sfx d'exemple, et
//   leurs dossiers), retire le reste comme avant, et change la date de publication (un onglet ouvert avant est bloqué).
// Côté navigateur : api/settings.js (claimPublication) et le Backstage (repli si la fonction manque, message des packs gardés).
const fs = require('fs'), path = require('path');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf-8');

(async () => {
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); } catch (e) { console.log('FAIL - PGlite absent : npm install (' + e.message + ')'); process.exit(1); }
  const db = await freshDb();
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const tryErr = async (sql, args) => { try { await q(sql, args); return null; } catch (e) { return e; } };
  const count = async (table, where, args) => Number((await q(`select count(*)::int as n from public.${table} where ${where}`, args))[0].n);
  for (const n of [1, 2]) { await q(`insert into auth.users (id) values ($1)`, [U(n)]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); }
  const c1 = (await q(`insert into public.composer_profiles (profile_id, plan, handle) values ($1, 'pro', 'jean') returning id`, [U(1)]))[0].id;
  const c2 = (await q(`insert into public.composer_profiles (profile_id, plan, handle) values ($1, 'pro', 'ana') returning id`, [U(2)]))[0].id;
  const claim = async (expected, at) => (await q(`select public.claim_my_publication($1, $2) as r`, [expected, at]))[0].r;
  const dateOf = async c => { const r = await q(`select published_at from public.settings where owner_id = $1`, [c]); return r.length ? Number(r[0].published_at) : undefined; };

  // ================= Défaut 2 =================
  const fn = (await q(`select prosecdef, proconfig from pg_proc where proname = 'claim_my_publication'`))[0];
  check('RPC : security definer et search_path fixé', fn && fn.prosecdef === true && (fn.proconfig || []).some(c => /^search_path=public$/.test(c)));
  check('RPC : fermée aux visiteurs (anon), ouverte aux comptes',
    (await q(`select has_function_privilege('anon', 'public.claim_my_publication(bigint, bigint)', 'execute') as a`))[0].a === false
    && (await q(`select has_function_privilege('authenticated', 'public.claim_my_publication(bigint, bigint)', 'execute') as a`))[0].a === true);
  await as(0);
  check('RPC : sans compte, refusée', /Non autorisé/.test((await tryErr(`select public.claim_my_publication(null, 1)`) || {}).message || ''));

  await as(1);
  let r = await claim(null, 1000);
  check('premier enregistrement du compte : réservé, date posée', r.ok === true && await dateOf(c1) === 1000);
  r = await claim(null, 1500);
  check('2e onglet parti de la même version (rien en base) : refusé, date inchangée', r.ok === false && Number(r.livePublishedAt) === 1000 && await dateOf(c1) === 1000);
  r = await claim(1000, 2000);
  check('version à jour : réservé, date avancée', r.ok === true && await dateOf(c1) === 2000);
  r = await claim(1000, 2100);
  check('onglet resté sur l\'ancienne version (l\'autre a réservé, même s\'il échoue ensuite) : refusé', r.ok === false && Number(r.livePublishedAt) === 2000);
  r = await claim(2000, 3000);
  check('le même onglet réessaie après un échec avec la date qu\'il a réservée : accepté', r.ok === true && await dateOf(c1) === 3000);
  await q(`update public.settings set seq_map_theme = 'dark' where owner_id = $1`, [c1]);
  await claim(3000, 3100);
  check('la réservation ne touche qu\'à la date (autres réglages intacts)', (await q(`select seq_map_theme from public.settings where owner_id = $1`, [c1]))[0].seq_map_theme === 'dark');
  await as(2);
  r = await claim(3100, 9999);
  check('autre compte : sa propre ligne seulement (ne voit ni ne change celle du 1er)', r.ok === false && r.livePublishedAt == null && await dateOf(c1) === 3100 && await dateOf(c2) === undefined);
  check('autre compte : une attente non nulle sans ligne ne crée rien', await count('settings', `owner_id = $1`, [c2]) === 0);
  check('RPC : date manquante refusée', /manquante/.test((await tryErr(`select public.claim_my_publication(null, null)`) || {}).message || ''));

  // ================= Défaut 3 =================
  await as(0);
  await q(`insert into public.track_folders (id, owner_id, label, example_source_id) values ('fold-ex', $1, 'Exemples', 'example-folder'), ('fold-ex2', $1, 'Exemples 2', 'example-folder')`, [c1]);
  await q(`insert into public.tracks (id, owner_id, title, mode, example_source_id, folder_id) values
           ('t-video', $1, 'Morceau du montage', 'vertical', 'src-1', 'fold-ex'),
           ('t-seul', $1, 'Morceau seul', 'vertical', 'src-2', 'fold-ex2'),
           ('t-moi', $1, 'Mon morceau', 'vertical', null, null)`, [c1]);
  await q(`insert into public.sfx_library (id, owner_id, title, example_source_id) values ('s-attache', $1, 'Sfx attaché', 'src-s1'), ('s-seul', $1, 'Sfx seul', 'src-s2')`, [c1]);
  await q(`insert into public.track_sfx (track_id, sfx_id) values ('t-video', 's-attache')`);
  await q(`insert into public.packs (id, owner_id, title, example_source_id) values ('pk-ex-video', $1, 'Pack d''exemple', 'example-pack'), ('pk-ex-libre', $1, 'Autre exemple', 'example-pack')`, [c1]);
  await q(`insert into public.pack_tracks (pack_id, track_id) values ('pk-ex-video', 't-video'), ('pk-ex-libre', 't-seul')`);
  await q(`insert into public.video_captures (id, owner_id, pack_id, title) values ('vc-ex', $1, 'pk-ex-video', 'Mon montage')`, [c1]);
  await as(1);
  const before = await dateOf(c1);
  const out = (await q(`select public.remove_my_examples() as r`))[0].r;
  check('exemples : le pack utilisé par un projet vidéo est gardé, avec son projet', await count('packs', `id = 'pk-ex-video'`) === 1 && await count('video_captures', `id = 'vc-ex'`) === 1);
  check('exemples : son morceau, le Sfx attaché et leur dossier sont gardés', await count('tracks', `id = 't-video'`) === 1 && await count('sfx_library', `id = 's-attache'`) === 1 && await count('track_folders', `id = 'fold-ex'`) === 1);
  check('exemples : le reste est retiré comme avant', await count('packs', `id = 'pk-ex-libre'`) === 0 && await count('tracks', `id = 't-seul'`) === 0
    && await count('sfx_library', `id = 's-seul'`) === 0 && await count('track_folders', `id = 'fold-ex2'`) === 0);
  check('exemples : mes vrais morceaux ne sont pas touchés', await count('tracks', `id = 't-moi'`) === 1);
  check('exemples : la date de publication change', (await dateOf(c1)) > 0 && (await dateOf(c1)) !== before);
  check('exemples : le retour cite le pack gardé', Array.isArray(out.keptPacks) && out.keptPacks.join() === "Pack d'exemple" && out.packs === 1);
  r = await claim(before, before + 1);
  check('exemples : un onglet chargé avant le retrait est bloqué', r.ok === false);
  const fn3 = (await q(`select prosecdef, proconfig from pg_proc where proname = 'remove_my_examples'`))[0];
  check('remove_my_examples : security definer, search_path fixé, fermée à anon', fn3.prosecdef === true && (fn3.proconfig || []).some(c => /^search_path=public$/.test(c))
    && (await q(`select has_function_privilege('anon', 'public.remove_my_examples()', 'execute') as a`))[0].a === false);

  // ================= Navigateur =================
  const win = {};
  let rpcAnswer = null, rpcArgs = null;
  win.LayerPitchSupabaseClient = { getClient: () => ({ rpc: async (name, args) => { rpcArgs = { name, args }; return rpcAnswer; } }) };
  new Function('window', read('api/settings.js'))(win);
  rpcAnswer = { data: { ok: true, livePublishedAt: 5 }, error: null };
  let c = await win.LayerPitchSettings.claimPublication(4, 5);
  check('api : réservation acceptée, bons paramètres', c.claimed === true && rpcArgs.name === 'claim_my_publication' && rpcArgs.args.p_expected === 4 && rpcArgs.args.p_new === 5);
  rpcAnswer = { data: { ok: false, livePublishedAt: 9 }, error: null };
  c = await win.LayerPitchSettings.claimPublication(4, 5);
  check('api : refus lu comme « onglet périmé »', c.claimed === false && !c.missing && !c.error);
  rpcAnswer = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.claim_my_publication(p_expected, p_new) in the schema cache' } };
  c = await win.LayerPitchSettings.claimPublication(4, 5);
  check('api : fonction absente (migration pas appliquée) -> repli', c.missing === true);
  rpcAnswer = { data: null, error: { message: 'réseau coupé' } };
  c = await win.LayerPitchSettings.claimPublication(4, 5);
  check('api : vraie panne -> erreur, pas de repli', c.missing === false && c.error === 'réseau coupé');
  const i18n = read('layerpitch-i18n.js');
  check('texte FR/EN des packs d\'exemple gardés', (i18n.match(/removeExamplesKeptPacks: ".*\{list\}"/g) || []).length === 2);

  console.log('\n' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'));
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
