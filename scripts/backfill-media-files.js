#!/usr/bin/env node
// scripts/backfill-media-files.js — reprise de l'existant dans le registre media_files (plafond de stockage, 9/12).
//   set -a; . ./.env; set +a
//   node scripts/backfill-media-files.js            # montre ce qui serait inscrit, n'écrit RIEN
//   node scripts/backfill-media-files.js --apply    # inscrit (ne remplace jamais une ligne déjà là : relançable sans risque)
// Lit les deux seaux R2 (liste seulement, aucun fichier n'est touché) : audio/, images/<id>/, fonts/<id>/. Un fichier
// dont on ne retrouve pas le propriétaire (anciennes images à plat, essais) n'est compté à personne. Les vidéos et les
// fichiers de Projets ont déjà leur taille en base. N'affiche jamais l'adresse de la base ni les clés.
const crypto = require('crypto');

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

async function listBucket(env, bucket) {
  const host = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
  const out = [];
  let token = null;
  do {
    const params = { 'list-type': '2', ...(token ? { 'continuation-token': token } : {}) };
    const query = Object.keys(params).sort().map((k) => enc(k) + '=' + enc(params[k])).join('&');
    const amz = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
    const day = amz.slice(0, 8), empty = sha(''), scope = `${day}/auto/s3/aws4_request`;
    const canonical = `GET\n/${bucket}\n${query}\nhost:${host}\nx-amz-content-sha256:${empty}\nx-amz-date:${amz}\n\nhost;x-amz-content-sha256;x-amz-date\n${empty}`;
    const key = hmac(hmac(hmac(hmac('AWS4' + env.R2_SECRET_ACCESS_KEY, day), 'auto'), 's3'), 'aws4_request');
    const signature = hmac(key, `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${sha(canonical)}`).toString('hex');
    const res = await fetch(`https://${host}/${bucket}?${query}`, { headers: {
      'x-amz-content-sha256': empty, 'x-amz-date': amz,
      Authorization: `AWS4-HMAC-SHA256 Credential=${env.R2_ACCESS_KEY_ID}/${scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${signature}`,
    } });
    if (!res.ok) throw new Error(`lecture du seau ${bucket} refusée (${res.status})`);
    const xml = await res.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      out.push({ path: unxml(m[1].match(/<Key>([^<]*)<\/Key>/)[1]), size: Number(m[1].match(/<Size>(\d+)<\/Size>/)[1]) });
    }
    const next = xml.match(/<NextContinuationToken>([^<]+)</);
    token = next ? next[1] : null;
  } while (token);
  return out;
}

// owners : { tracks: Map(id -> composer), sfx: Map(id -> composer), composers: Set, studios: Set, claims: Map('kind/id' -> {composer, studio}) }
// Renvoie { rows: [{path, composer, studio, size}], orphans: [...] }.
function attribute(objects, owners) {
  const rows = new Map(), orphans = [];
  for (const o of objects) {
    const parts = o.path.split('/');
    let who = null;
    if (parts[0] === 'audio' && parts.length > 2) {
      const sfx = parts[1].startsWith('sfx-');
      const id = sfx ? parts[1].slice(4) : parts[1];
      const composer = (sfx ? owners.sfx : owners.tracks).get(id);
      who = composer ? { composer, studio: null }
        : owners.claims.get(`${sfx ? 'sfx_library' : 'tracks'}/${id}`) || (sfx ? owners.claims.get(`tracks/${parts[1]}`) : null) || null;
    } else if ((parts[0] === 'images' || parts[0] === 'fonts') && parts.length > 2) {
      if (owners.composers.has(parts[1])) who = { composer: parts[1], studio: null };
      else if (owners.studios.has(parts[1])) who = { composer: null, studio: parts[1] };
    } else if (!['audio', 'images', 'fonts'].includes(parts[0])) continue;
    if (!who) { orphans.push(o); continue; }
    rows.set(o.path, { path: o.path, composer: who.composer, studio: who.studio, size: o.size }); // même chemin dans les deux seaux : compté une fois
  }
  return { rows: [...rows.values()], orphans };
}

async function main() {
  const env = process.env;
  const missing = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'SUPABASE_DB_URL'].filter((k) => !env[k]);
  if (missing.length) throw new Error('variables manquantes : ' + missing.join(', ') + ' (charger le .env)');
  const apply = process.argv.includes('--apply');
  const { Client } = require('pg');
  const db = new Client({ connectionString: env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    const q = async (sql) => (await db.query(sql)).rows;
    const owners = {
      tracks: new Map((await q('select id, owner_id from public.tracks')).map((r) => [r.id, r.owner_id])),
      sfx: new Map((await q('select id, owner_id from public.sfx_library')).map((r) => [r.id, r.owner_id])),
      composers: new Set((await q('select id from public.composer_profiles')).map((r) => r.id)),
      studios: new Set((await q('select id from public.studio_profiles')).map((r) => r.id)),
      claims: new Map((await q('select kind, entity_id, composer_id, studio_id from public.media_prefix_claims')).map((r) => [`${r.kind}/${r.entity_id}`, { composer: r.composer_id, studio: r.studio_id }])),
    };
    const objects = [...await listBucket(env, env.R2_BUCKET), ...await listBucket(env, env.R2_PROJECTS_BUCKET || 'layerpitch-projects')];
    const { rows, orphans } = attribute(objects, owners);
    const mo = (list) => (list.reduce((a, r) => a + r.size, 0) / 1048576).toFixed(1) + ' Mo';
    console.log(`${rows.length} fichiers attribués à un compte (${mo(rows)}), ${new Set(rows.map((r) => r.composer || r.studio)).size} comptes.`);
    console.log(`${orphans.length} fichiers sans propriétaire retrouvé (${mo(orphans)}) : comptés à personne.`);
    if (!apply) { console.log('Rien écrit (relancer avec --apply).'); return; }
    // Date de réservation dans le passé : un fichier repris peut être effacé et libéré tout de suite.
    const res = await db.query(`insert into public.media_files (path, owner_composer_id, owner_studio_id, size_bytes, reserved_at, verified_at)
      select path, composer, studio, size, now() - interval '1 day', now() from jsonb_to_recordset($1::jsonb) r(path text, composer uuid, studio uuid, size bigint)
      on conflict (path) do nothing`, [JSON.stringify(rows)]);
    console.log(`${res.rowCount} lignes ajoutées au registre.`);
  } finally {
    await db.end();
  }
}

module.exports = { attribute };
if (require.main === module) main().catch((e) => { console.error('Échec :', String(e.message).replace(/postgres(ql)?:\/\/\S+/g, '***')); process.exit(1); });
