// Audit robustesse, lot 1 (23/11) -- règles en base, sur une base jetable PGlite (toutes les migrations rejouées).
//
// B2 (décision de Jules-Antoine : BLOQUER) -- video_captures.pack_id est en « on delete cascade » : supprimer un pack
//   emportait ses projets vidéo (versions, historique d'export, liens de relecture, commentaires des clients). Désormais
//   delete_my_pack refuse (hint 'blocked_montages', titres des projets dans detail) ; api/packs.js le lit comme un refus
//   (pas une panne), le Backstage cite le projet et demande confirmation au clic.
// I1 (garde-fou serveur) -- avec les noms de fichiers neufs, l'ancien fichier d'un morceau SOURCE d'exemple aurait été effacé
//   alors que les copies d'exemple des bêta-testeurs le lisent encore : media_path_kept_for_fans le garde.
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
  for (const n of [1, 2]) { await q(`insert into auth.users (id) values ($1)`, [U(n)]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); }
  const c1 = (await q(`insert into public.composer_profiles (profile_id, plan, handle) values ($1, 'pro', 'jean') returning id`, [U(1)]))[0].id;
  const c2 = (await q(`insert into public.composer_profiles (profile_id, plan, handle) values ($1, 'pro', 'ana') returning id`, [U(2)]))[0].id;
  const tryErr = async (sql, args) => { try { await q(sql, args); return null; } catch (e) { return e; } };
  const count = async (table, where, args) => Number((await q(`select count(*)::int as n from public.${table} where ${where}`, args))[0].n);

  // ---------------- B2 ----------------
  await q(`insert into public.packs (id, owner_id, title) values ('pk-video', $1, 'Pack vidéo'), ('pk-libre', $1, 'Pack libre')`, [c1]);
  await q(`insert into public.video_captures (id, owner_id, pack_id, title) values ('vc1', $1, 'pk-video', 'Pub Barque'), ('vc2', $1, 'pk-video', '')`, [c1]);
  await as(1);
  const err = await tryErr(`select public.delete_my_pack('pk-video')`);
  check('pack utilisé par un projet vidéo : suppression refusée', !!err && err.hint === 'blocked_montages');
  check('refus : les projets vidéo sont cités (titre, ou identifiant si sans titre)', err && /Pub Barque/.test(err.detail || '') && /vc2/.test(err.detail || ''));
  check('refus : pack et projets vidéo intacts', await count('packs', `id = 'pk-video'`) === 1 && await count('video_captures', `pack_id = 'pk-video'`) === 2);
  check('pack sans projet vidéo : supprimé normalement', !(await tryErr(`select public.delete_my_pack('pk-libre')`)) && await count('packs', `id = 'pk-libre'`) === 0);
  await q(`insert into public.pack_purchases (studio_id, pack_id) values ($1, 'pk-video')`, [U(2)]);
  const sold = await tryErr(`select public.delete_my_pack('pk-video')`);
  check('pack déjà acheté : toujours refusé comme avant (blocked_sold)', sold && sold.hint === 'blocked_sold');
  await as(2);
  check('pack d\'un autre compositeur : toujours refusé', /autre compositeur/.test((await tryErr(`select public.delete_my_pack('pk-video')`) || {}).message || ''));
  await as(0);
  // Suppression d'un COMPTE : la cascade voulue n'est pas bloquée.
  await q(`insert into public.packs (id, owner_id, title) values ('pk-ana', $1, 'Pack Ana')`, [c2]);
  await q(`insert into public.video_captures (id, owner_id, pack_id, title) values ('vc-ana', $1, 'pk-ana', 'Montage Ana')`, [c2]);
  check('suppression d\'un compte : pack et projets vidéo partent ensemble (pas de blocage)',
    !(await tryErr(`delete from public.composer_profiles where id = $1`, [c2])) && await count('video_captures', `id = 'vc-ana'`) === 0);

  // api/packs.js : vrai deletePack, client Supabase simulé.
  const api = read('api/packs.js');
  const win = {};
  let rpcError = null;
  win.LayerPitchSupabaseClient = { getClient: () => ({ rpc: async () => ({ error: rpcError }) }) };
  new Function('window', api)(win);
  rpcError = { message: err.message, hint: err.hint, details: err.detail };
  let r = await win.LayerPitchPacks.deletePack('pk-video');
  check('api : blocked_montages lu comme un refus (pas une panne), avec les titres', r.ok === false && r.blocked === true && r.blockedReason === 'montages' && /Pub Barque/.test(r.detail));
  rpcError = { message: 'déjà acheté', hint: 'blocked_sold' };
  r = await win.LayerPitchPacks.deletePack('x');
  check('api : blocked_sold inchangé', r.blocked === true && r.blockedReason === 'sold');
  rpcError = { message: 'réseau coupé' };
  r = await win.LayerPitchPacks.deletePack('x');
  check('api : une vraie panne reste une panne', r.blocked === false && r.ok === false);

  // Backstage : message qui cite le projet, confirmation au clic avec les nombres.
  const cat = read('src/backstage/14c-catalogue-et-suppressions.js');
  check('Backstage : la raison « montages » choisit le message qui cite le projet vidéo',
    /blockedKeys: \{ montages: 'deleteBlockedPackMontages' \}/.test(cat) && /tr\(key, \{ title: item\.title, detail: detail \|\| '' \}\)/.test(cat));
  const packsSrc = read('src/backstage/30-packs.js');
  check('Backstage : confirmation au clic avec le nombre d\'AdReels et de collections',
    /tr\('deletePackConfirm', \{ title: packTitle, adreels: nAdReels, collections: nCollections \}\)/.test(packsSrc) && /\{ danger: true \}/.test(packsSrc));
  const i18n = read('layerpitch-i18n.js');
  check('textes FR/EN : refus qui cite le projet vidéo + confirmation', (i18n.match(/deleteBlockedPackMontages: .*\{detail\}/g) || []).length === 2
    && (i18n.match(/deletePackConfirm: .*\{adreels\}.*\{collections\}/g) || []).length === 2);

  // ---------------- I1 : fichiers des morceaux d'exemple gardés ----------------
  const kept = async p => (await q(`select public.media_path_kept_for_fans($1::text[]) as k`, [[p]]))[0].k;
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('src-ex', $1, 'Source', 'vertical'), ('ordinaire', $1, 'Ordinaire', 'vertical')`, [c1]);
  await q(`insert into public.sfx_library (id, owner_id, title) values ('sfx-src', $1, 'Sfx source'), ('sfx-ord', $1, 'Sfx')`, [c1]);
  check('morceau ordinaire : son ancien fichier peut être effacé', await kept('audio/ordinaire/0-piste.ogg') === false);
  check('Sfx ordinaire : son ancien fichier peut être effacé', await kept('audio/sfx-sfx-ord/0-x.ogg') === false);
  const u3 = U(3); await q(`insert into auth.users (id) values ($1)`, [u3]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [u3]);
  const c3 = (await q(`insert into public.composer_profiles (profile_id, plan, handle) values ($1, 'free', 'testeur') returning id`, [u3]))[0].id;
  await q(`insert into public.tracks (id, owner_id, title, mode, example_source_id) values ('copie-ex', $1, 'Copie', 'vertical', 'src-ex')`, [c3]);
  await q(`insert into public.sfx_library (id, owner_id, title, example_source_id) values ('copie-sfx', $1, 'Copie', 'sfx-src')`, [c3]);
  check('morceau source d\'exemple (copies chez des testeurs) : ancien fichier gardé', await kept('audio/src-ex/0-piste.ogg') === true);
  check('Sfx source d\'exemple : ancien fichier gardé', await kept('audio/sfx-sfx-src/0-x.ogg') === true);
  check('la règle reste réservée au serveur (service_role)', /grant execute on function public\.media_path_kept_for_fans\(text\[\]\) to service_role/.test(read('supabase/migrations/20261123020000_example_source_files_kept.sql')));

  console.log('\n' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'));
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('TEST THREW:', e); process.exit(1); });
