#!/usr/bin/env node
/** Écoute réelle (supabase/migrations/20261203010000_analytics_real_listening.sql). Tout est dans une transaction annulée
 * (la migration y est rejouée) : rien n'est modifié en base. Usage : node scripts/test-analytics-listening.js (SUPABASE_DB_URL). */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
let failed = 0;
const check = (label, ok) => { console.log((ok ? 'OK  ' : 'FAIL') + ' - ' + label); if (!ok) failed++; };
(async () => {
  const c = new Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query(fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261203010000_analytics_real_listening.sql'), 'utf8'));
    const { rows } = await c.query(`select cp.id, cp.profile_id, ar.id as reel from public.composer_profiles cp
      join public.ad_reels ar on ar.owner_id = cp.id where not exists (select 1 from public.admins a where a.profile_id = cp.profile_id) limit 1`);
    const { id, profile_id, reel } = rows[0];
    await c.query('update public.beta_program set full_access = true where id');
    await c.query('delete from public.analytics_events where owner_id = $1', [id]);
    const ev = (sid, name, detail, ago) => c.query(`insert into public.analytics_events (owner_id, entity_type, entity_id, session_id, event_name, detail, tier, created_at)
      values ($1,'adreel',$2,$3,$4,$5::jsonb,'pro', now() - $6::interval)`, [id, reel, sid, name, JSON.stringify(detail), ago]);
    await ev('s1', 'track_play', { trackId: 'A', playId: 'p1' }, '50 minutes');
    await ev('s1', 'track_listen', { trackId: 'A', playId: 'p1', seconds: 60, durationSec: 100 }, '49 minutes');
    await ev('s1', 'track_listen', { trackId: 'A', playId: 'p1', seconds: 35, durationSec: 100 }, '48 minutes');
    await ev('s1', 'track_play', { trackId: 'B', playId: 'p2' }, '47 minutes');
    await ev('s2', 'track_play', { trackId: 'A', playId: 'p3' }, '40 minutes');
    await ev('s2', 'track_listen', { trackId: 'A', playId: 'p3', seconds: 5, durationSec: 100 }, '39 minutes');
    await ev('s2', 'go_to_end_click', { trackId: 'A' }, '38 minutes');
    await ev('s2', 'track_play', { trackId: 'B', playId: 'p4' }, '37 minutes');
    await ev('s3', 'track_play', { trackId: 'A' }, '30 minutes'); // ancienne lecture, non mesurée
    await ev('s3', 'contact_submit', {}, '29 minutes');
    await ev('s3', 'social_click', { platform: 'x' }, '28 minutes');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: profile_id })]);
    const one = async (sql, p) => (await c.query(sql, p)).rows[0].v;
    const e = await one(`select public.get_my_analytics_entity('adreel', $1) v`, [reel]);
    const A = e.tracks.find(t => t.trackId === 'A'), B = e.tracks.find(t => t.trackId === 'B');
    check('A : 3 lectures, 2 mesurées, 1 jusqu\'au bout, 1 sautée', A.plays === 3 && A.completable === 2 && A.reachedEnd === 1 && A.skipped === 1);
    check('A : écoute moyenne 50 s', Number(A.avgSeconds) === 50);
    check('B : sans durée, pas de pourcentage', B.completable === 0);
    check('détail : 1 contact, 1 clic réseau', e.totals.contacts === 1 && e.totals.socialClicks === 1);
    const o = await one(`select public.get_my_analytics_overview() v`);
    check('ensemble : 1 contact, 1 clic réseau', o.totals.contacts === 1 && o.totals.socialClicks === 1);
    const r = await one(`select public.get_my_analytics() v`);
    const s = Object.fromEntries(r.sessions.map(x => [x.sessionId, x.tracks]));
    check('visites : jusqu\'au bout / sautée / non mesurée', s.s1[0].reachedEnd === true && s.s2[0].skipped === true && s.s3[0].seconds === null);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end();
  }
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
