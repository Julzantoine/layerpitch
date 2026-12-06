// Tableau « Accueil » de l'admin (02/12, migration 20261202010000) : écriture sans compte (validation, limite de débit), lecture
// réservée aux admins, comptage par visite, provenance, filtre de période, effacement à 13 mois (base jetable PGlite).
const fs = require('fs');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK   ' : 'FAIL ') + label); if (!cond) failures++; };

(async () => {
  const { freshDb } = await import('./scripts/pglite-db.mjs');
  const db = await freshDb();
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const val = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  for (const n of [1, 2]) { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), `u${n}@x.test`]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); }
  await q(`insert into public.admins (profile_id) values ($1)`, [U(1)]);
  const log = (sid, name, d) => q(`select public.log_landing_event($1, $2, $3::jsonb)`, [sid, name, JSON.stringify(d || {})]);

  await as(0);
  const a = { lang: 'fr', device: 'desktop', origin: 'linkedin / post' };
  await log('A', 'visit', a); await log('A', 'demo_sound', a); await log('A', 'read', { ...a, target: '1-importer' }); await log('A', 'read', { ...a, target: '1-importer' }); await log('A', 'signup', a);
  await log('B', 'visit', { lang: 'en', device: 'mobile' });
  await log('', 'visit', {}); await log('C', 'pirate', {});
  check('entrées inconnues ou sans visite : ignorées', (await val(`select count(*)::int from public.landing_events`)) === 6);

  await as(2);
  let refused = false; try { await q(`select public.admin_landing_stats(30)`); } catch (e) { refused = /administrateurs/.test(e.message); }
  check('lecture refusée à un non-admin', refused);
  await as(1);
  const st = await val(`select public.admin_landing_stats(30)`);
  check('2 visites, 1 inscription', st.visits === 2 && st.signups === 1);
  check('une visite comptée une fois même si elle repasse', st.events.find(e => e.name === 'read' && e.target === '1-importer').visits === 1);
  const src = st.sources.find(s => s.origin === 'linkedin / post');
  check('provenance : visites et inscriptions par étiquette', src && src.visits === 1 && src.signups === 1);
  check('langue et appareil', st.langs.fr === 1 && st.langs.en === 1 && st.devices.mobile === 1);

  await q(`update public.landing_events set created_at = now() - interval '40 days' where session_id = 'B'`);
  check('période 30 jours : la visite ancienne est exclue', (await val(`select public.admin_landing_stats(30)`)).visits === 1);
  check('depuis le début : elle est comprise', (await val(`select public.admin_landing_stats(0)`)).visits === 2);
  await q(`update public.landing_events set created_at = now() - interval '14 months' where session_id = 'B'`);
  await q(`select public.purge_old_landing_events()`);
  check('effacement au-delà de 13 mois', (await val(`select count(distinct session_id)::int from public.landing_events`)) === 1);

  await as(0);
  for (let i = 0; i < 70; i++) await log('SPAM', 'visit', {});
  check('limite de débit : 60 sur 70', (await val(`select count(*)::int from public.landing_events where session_id = 'SPAM'`)) === 60);

  for (const f of ['nouvelle-landing/index.html', 'nouvelle-landing/en/index.html']) {
    const s = fs.readFileSync(f, 'utf8');
    check(f + ' : envoie à la base (visite et inscription), site public seulement', s.includes('rpc/log_landing_event') && s.includes("log('visit')") && s.includes("lpLog('signup')") && s.includes('if(!live) return;'));
  }
  process.exit(failures ? 1 : 0);
})();
