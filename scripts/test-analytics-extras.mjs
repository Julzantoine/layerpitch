// Pays et vidéos dans les statistiques (20261208010000), sur une base jetable PGlite. Usage : node scripts/test-analytics-extras.mjs
import { freshDb } from './pglite-db.mjs';
let failed = 0;
const check = (label, ok) => { console.log((ok ? 'OK  ' : 'FAIL') + ' - ' + label); if (!ok) failed++; };
const db = await freshDb();
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const uid = '00000000-0000-0000-0000-000000000001';
await db.query(`insert into auth.users (id, email) values ($1, 'a@example.test')`, [uid]);
await db.query(`insert into public.profiles (id) values ($1) on conflict do nothing`, [uid]);
let cp = (await db.query('select id from public.composer_profiles where profile_id = $1', [uid])).rows[0];
if (!cp) cp = await one('insert into public.composer_profiles (profile_id) values ($1) returning id', [uid]);
await db.query(`insert into public.ad_reels (owner_id, id, label) values ($1, 'r1', 'R1')`, [cp.id]);

const headers = h => db.query(`select set_config('request.headers', $1, false)`, [h]);
const log = (sid, name, detail) => db.query(`select public.log_analytics_event('adreel', 'r1', $1, $2, $3::jsonb, 'desktop', $4)`, [sid, name, JSON.stringify(detail), cp.id]);
await headers(JSON.stringify({ 'cf-ipcountry': 'GB', 'x-forwarded-for': '1.2.3.4' }));
await log('s1', 'page_open', {});
await log('s1', 'video_play', { video: 'Demo' });
await log('s1', 'video_watch', { video: 'Demo', seconds: 15 });
await log('s1', 'video_watch', { video: 'Demo', seconds: 5 });
await headers(JSON.stringify({ 'cf-ipcountry': 'XX' }));
await log('s2', 'page_open', {});
await headers('{}');
await log('s3', 'page_open', {});

const rows = (await db.query('select session_id, country from public.analytics_events order by session_id')).rows;
check('évènements enregistrés', rows.length === 6);
check('pays GB posé, XX et absence ignorés', rows.every(r => r.country === (r.session_id === 's1' ? 'GB' : null)));

const extras = async () => (await one(`select public.get_my_analytics_extras('adreel', 'r1') v`)).v;
await db.query(`select set_config('test.uid', $1, false)`, [uid]);
check('non admin : verrouillé', (await extras()).locked === true);
await db.query('insert into public.admins (profile_id) values ($1)', [uid]);
const e = await extras();
check('1 visite GB, 2 sans pays', e.countries.find(c => c.country === 'GB').visits === 1 && e.countries.find(c => c.country === null).visits === 2);
check('visite s1 reliée à GB', e.sessionCountries.s1 === 'GB');
check('vidéo : 1 visite, 20 s', e.videos.length === 1 && e.videos[0].visits === 1 && Number(e.videos[0].avgSeconds) === 20);
process.exit(failed ? 1 : 0);
