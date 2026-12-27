// Onglet « Jeu » d'un Projet (migration 20261227020000, projet-jeu.js) : feu vert, clé, droits, lignes, journal, cadence
// (base jetable PGlite), règles de lecture (fausses voix) et dessin de l'onglet (jsdom).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { JSDOM } = require('jsdom');
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.stack)); process.exit(1); });
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const src = fs.readFileSync(path.join(__dirname, 'projet-jeu.js'), 'utf8');

  // ---- Base ----
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const db = await freshDb();
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const val = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const fails = async (sql, args, re) => { try { await db.query(sql, args); return false; } catch (e) { return re ? re.test(e.message) : true; } };
  const mk = async (n, email) => { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); };
  await mk(1, 'admin@x.test'); await mk(2, 'dev@x.test'); await mk(3, 'intrus@x.test');
  for (const n of [1, 2]) await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(n)]);
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  await q(`update public.feature_flags set released = true where key in ('projects', 'studio_space')`);
  await as(1);
  const pid = await val(`select public.create_project('Kou')`);
  const other = await val(`select public.create_project('Autre')`);
  const inv = await val(`select public.invite_project_member($1, $2)`, [pid, 'dev@x.test']);
  await as(2); await q(`select public.respond_project_invitation($1, true)`, [inv]); await as(1);
  const file = async p => val(`insert into public.project_files (project_id, path, original_name, mime_type, size_bytes, status) values ($1, $2, 'a.wav', 'audio/wav', 10, 'ready') returning id`, [p, 'projects/' + crypto.randomUUID()]);
  const asset = async (p, fileId) => val(`insert into public.project_assets (project_id, kind, origin, title, file_id) values ($1, 'audio', 'own', 'Choc', $2) returning id`, [p, fileId]);
  const audio = await asset(pid, await file(pid));
  const foreign = await asset(other, await file(other));
  const game = async () => val(`select public.get_project_game($1)`, [pid]);
  const save = obj => val(`select public.save_project_game_line($1, $2::jsonb)`, [pid, JSON.stringify(obj)]);
  const saveFails = (obj, re) => fails(`select public.save_project_game_line($1, $2::jsonb)`, [pid, JSON.stringify(obj)], re);
  const hash = k => crypto.createHash('sha256').update(k).digest('hex');
  const send = (k, m, v) => val(`select public.record_game_signal($1, $2, $3)`, [hash(k), m, v == null ? null : v]);

  await as(2);
  check('feu vert fermé : un membre n\'a pas l\'onglet', await fails(`select public.get_project_game($1)`, [pid], /pas encore ouvert/));
  await as(1);
  check('admin LayerPitch : onglet ouvert malgré le feu vert fermé', (await game()).canManageKey === true);
  await q(`update public.feature_flags set released = true where key = 'project_game'`);
  await as(3);
  check('un non-membre n\'entre pas', await fails(`select public.get_project_game($1)`, [pid], /introuvable/));
  await as(2);
  check('un membre ne crée pas de clé', await fails(`select public.create_project_game_key($1)`, [pid], /administrateur/));
  check('un membre ne coupe pas l\'accès', await fails(`select public.revoke_project_game_key($1)`, [pid], /administrateur/));

  // Lignes
  const id = await save({ message: 'Echec_au_roi', label: 'Échec', kind: 'action', command: 'play', assetId: audio });
  let l = (await game()).lines[0];
  check('un membre crée une ligne en version 1.0, message en minuscules', l.id === id && l.message === 'echec_au_roi' && l.version === '1.0' && l.assetId === audio);
  check('message déjà pris : refusé', await saveFails({ message: 'echec_au_roi', kind: 'action', command: 'stop' }, /déjà utilisé/));
  check('message avec accent ou espace : refusé', await saveFails({ message: 'échec roi', kind: 'action', command: 'stop' }, /Message/));
  check('geste qui ne convient pas au type : refusé', await saveFails({ message: 'x', kind: 'value', command: 'play', assetId: audio }, /geste/));
  check('type absent : refusé', await saveFails({ message: 'x', command: 'play', assetId: audio }, /geste/));
  check('son d\'un autre Projet : refusé', await saveFails({ message: 'x', kind: 'action', command: 'play', assetId: foreign }, /son de ce Projet/));
  await save({ id, message: 'echec_au_roi', kind: 'action', command: 'stop', assetId: audio });
  l = (await game()).lines[0];
  check('modification : même ligne, geste changé, son retiré', l.command === 'stop' && l.assetId === null && (await game()).lines.length === 1);
  await save({ message: 'tension', kind: 'value', command: 'intensity' });
  check('nouvelle ligne en tête', (await game()).lines[0].message === 'tension');

  // Clé, messages
  await as(1);
  const key = await val(`select public.create_project_game_key($1)`, [pid]);
  check('clé au format attendu, seule son empreinte est gardée', /^lpg_[0-9a-f]{64}$/.test(key) && (await val(`select key_hash from public.project_game_access`)) === hash(key));
  check('la page ne reçoit que les 4 derniers caractères', (await game()).key.hint === key.slice(-4) && !JSON.stringify(await game()).includes(key.slice(4, 30)));
  let r = await send(key, 'echec_au_roi');
  check('message du jeu accepté, reconnu', r.ok && r.known === true && r.projectId === pid);
  r = await send(key, 'inconnu');
  check('message sans ligne : accepté et signalé inconnu', r.ok && r.known === false);
  await send(key, 'tension', 0.5); await send(key, 'tension', 0.5);
  let j = (await game()).journal;
  check('répétitions regroupées', j[0].message === 'tension' && j[0].count === 2 && j[0].source === 'game' && j.length === 3);
  check('mauvaise clé : refusée', (await send('lpg_' + '0'.repeat(64), 'tension')).error === 'key');
  check('message invalide : refusé', (await send(key, 'Pas Bon')).error === 'message' && (await send(key, 'tension', 'NaN')).error === 'message');
  let last; for (let i = 0; i < 100; i++) last = await send(key, 'tension', 0.5);
  check('cadence : au-delà de 100 messages en 10 s, refusé', last.error === 'rate');
  await q(`update public.project_game_access set window_start = now() - interval '1 minute'`);
  check('la fenêtre suivante repart', (await send(key, 'tension', 0.5)).ok);
  for (let i = 0; i < 210; i++) await q(`select public.simulate_game_signal($1, $2, null)`, [pid, 'm' + i]);
  await q(`update public.project_game_access set day_count = 20000, window_start = now() - interval '1 minute'`);
  check('quota du jour atteint : refusé', (await send(key, 'tension')).error === 'quota');
  await q(`update public.project_game_access set day_start = current_date - 1`);
  check('le lendemain, ça repart', (await send(key, 'tension')).ok);
  await send(key, 'Pas Bon');
  check('un message invalide compte aussi', (await val(`select day_count from public.project_game_access`)) === 2);
  await q(`update public.project_game_access set created_by = $1`, [U(2)]);
  check('clé d\'une personne qui n\'administre plus : refusée et signalée', (await send(key, 'tension')).error === 'key' && (await game()).key.active === false);
  await q(`update public.project_game_access set created_by = $1`, [U(1)]);
  check('journal borné à 200 entrées', (await game()).journal.length === 200);
  const key2 = await val(`select public.create_project_game_key($1)`, [pid]);
  check('nouvelle clé : l\'ancienne ne marche plus', (await send(key, 'tension')).error === 'key' && (await send(key2, 'tension')).ok);
  await q(`update public.feature_flags set released = false where key = 'project_game'`);
  check('feu vert refermé : une clé d\'admin marche encore', (await send(key2, 'tension')).ok);
  await q(`update public.projects set archived_at = now() where id = $1`, [pid]);
  check('Projet archivé : plus rien n\'entre', (await send(key2, 'tension')).error === 'key');
  await q(`update public.projects set archived_at = null where id = $1`, [pid]);
  await q(`select public.revoke_project_game_key($1)`, [pid]);
  check('accès coupé', (await send(key2, 'tension')).error === 'key');
  check('les tables sont fermées aux comptes connectés', !(await val(`select has_table_privilege('authenticated', 'public.project_game_access', 'select')`)));
  check('record_game_signal réservé au serveur', !(await val(`select has_function_privilege('authenticated', 'public.record_game_signal(text,text,double precision)', 'execute')`)));
  await q(`update public.feature_flags set released = true where key = 'project_game'`);
  await as(2); await q(`select public.delete_project_game_line($1)`, [id]);
  check('suppression de la ligne et de sa version', (await val(`select count(*)::int from public.project_game_line_versions`)) === 1);

  // ---- Frein de la fonction serveur ----
  const { createLimiter } = await import('./supabase/functions/game-signal/limits.mjs');
  let time = 0;
  const lim = createLimiter({ perWindow: 3, windowMs: 1000, refusalMs: 5000, maxEntries: 2, now: () => time });
  check('une adresse trop bavarde est freinée, pas sa voisine', lim.allow('a') && lim.allow('a') && lim.allow('a') && !lim.allow('a') && lim.allow('b'));
  time = 1000;
  check('la fenêtre suivante repart', lim.allow('a'));
  lim.refuse('h', 'quota');
  check('refus retenu sans redemander à la base', lim.refusal('h') === 'quota' && lim.refusal('autre') === null);
  time = 6001;
  check('puis oublié', lim.refusal('h') === null);
  lim.allow('c'); lim.allow('d');
  check('mémoire bornée : la plus ancienne adresse est oubliée', lim.allow('a') && lim.allow('a') && lim.allow('a'));

  // ---- Règles de lecture ----
  const dom = new JSDOM('<div id="host"></div>', { runScripts: 'outside-only' });
  dom.window.eval(src);
  const G = dom.window.LayerPitchProjetJeu;
  const log = [], timers = [];
  const voice = (name, layers) => { let playing = false; return { name,
    start: v => { playing = true; log.push(name + ':start:' + v); }, stop: () => { playing = false; log.push(name + ':stop'); },
    setLevel: v => log.push(name + ':level:' + v), isPlaying: () => playing, layerCount: () => layers || 0, setIntensity: i => log.push(name + ':layer:' + i) }; };
  const voices = { a: voice('a', 4), b: voice('b'), s: voice('s') };
  const c = G.createConductor({ voiceFactory: async ref => voices[ref.id] || null, schedule: fn => { const t = { fn }; timers.push(t); return () => { t.fn = () => {}; }; } });
  const flush = () => timers.splice(0).forEach(t => t.fn());
  const play = id => c.handle({ command: 'play', assetId: id });
  check('valeur reçue avant la musique : retenue', await c.handle({ command: 'intensity' }, 1) === 'stored');
  check('musique lancée à l\'intensité retenue', await play('a') === 'played' && log.join() === 'a:start:1,a:layer:3');
  check('la redemander pendant qu\'elle joue est ignoré', await play('a') === 'ignored');
  log.length = 0;
  await c.handle({ command: 'sfx', assetId: 's' });
  check('un Sfx ne coupe pas la musique', log.join() === 's:start:1' && voices.a.isPlaying());
  log.length = 0;
  await play('b'); await play('a'); flush();
  check('la dernière musique gagne, l\'arrêt différé de la précédente relancée est annulé', voices.a.isPlaying() && !voices.b.isPlaying());
  check('partie hors limites : signalée', await c.handle({ command: 'part', params: { index: 9 } }) === 'nopart');
  log.length = 0;
  check('arrêt de la musique', await c.handle({ command: 'stop' }) === 'stopped'); flush();
  check('après arrêt, plus rien ne joue et on peut relancer', !voices.a.isPlaying() && await play('a') === 'played');
  const [first, second] = await Promise.all([play('b'), play('a')]);
  check('deux demandes pendant le chargement : seule la dernière joue', first === 'replaced' && second !== 'replaced' && !voices.b.isPlaying());
  let ready = false;
  voices.slow = Object.assign(voice('slow'), { isReady: () => ready });
  await play('a'); log.length = 0;
  const waiting = play('slow'); await new Promise(r => setImmediate(r));
  check('morceau en chargement : l\'ancienne musique continue, la redemande est ignorée', voices.a.isPlaying() && !log.length && await play('slow') === 'ignored');
  ready = true; flush();
  check('chargé : on passe à la nouvelle', await waiting === 'played' && voices.slow.isPlaying());
  check('son introuvable : la redemande est retentée', await play('zz') === 'nosound' && await play('zz') === 'nosound' && voices.slow.isPlaying());
  delete voices.s; voices.s = voice('s'); log.length = 0;
  const late = c.handle({ command: 'sfx', assetId: 's' });
  c.stopAll();
  check('un Sfx en chargement ne part pas après l\'arrêt', await late === 'off' && !log.includes('s:start:1'));
  check('arrêter l\'écoute coupe tout', !voices.a.isPlaying() && !voices.s.isPlaying());
  check('son introuvable : signalé', await play('zz') === 'nosound');

  // ---- Onglet ----
  const data = { canManageKey: true, key: null, journal: [{ id: 1, message: '<img>', value: null, source: 'game', count: 1, at: new Date().toISOString() }],
    lines: [{ id: 'l1', message: 'tension', label: '<b>x', kind: 'value', command: 'intensity', params: {}, assetId: null }] };
  const host = dom.window.document.getElementById('host');
  await G.mount(host, { projectId: 'p', lang: 'fr', endpoint: 'https://x/functions/v1/game-signal', assets: () => [{ id: 'a', kind: 'audio', title: 'Choc' }], rpc: async () => ({ data, error: null }), notify: {}, audioEnv: () => null });
  check('onglet dessiné, textes du jeu échappés', !host.querySelector('img') && !host.querySelector('.gm-line b b') && host.textContent.includes('<b>x'));
  check('message sans ligne signalé dans le journal', host.querySelector('#gmJournal').textContent.includes('aucune ligne'));
  let calls = 0;
  await G.mount(host, { projectId: 'p2', lang: 'fr', endpoint: 'x', assets: () => [{ id: 'a', kind: 'audio', title: 'Choc' }, { id: 'r', kind: 'audio', title: 'Vieux', retired: true }], rpc: async () => { calls++; return { data, error: null }; }, notify: {}, audioEnv: () => null });
  for (let i = 0; i < 50; i++) G.signal({ message: 'tension', value: 0.5 });
  await new Promise(r => setTimeout(r, 350));
  check('50 messages : aucun rechargement, une seule ligne comptée', calls === 1 && host.querySelector('#gmJournal').textContent.includes('× 50'));
  const form = host.querySelector('#gmLineForm');
  form.elements.kind.value = 'value'; form.elements.kind.onchange();
  check('type « valeur » : seul le geste intensité, sans son', form.elements.command.options.length === 1 && form.elements.command.value === 'intensity' && !form.elements.assetId.required);
  form.elements.kind.value = 'stinger'; form.elements.kind.onchange();
  check('type « stinger » : un audio du Projet est demandé', form.elements.command.value === 'sfx' && form.elements.assetId.required && form.elements.assetId.options.length === 2);

  console.log(failures ? failures + ' échec(s)' : 'Tout est bon.');
  process.exit(failures ? 1 : 0);
})();
