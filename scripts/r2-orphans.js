#!/usr/bin/env node
// scripts/r2-orphans.js — fichiers R2 que plus rien ne référence en base (lot « nettoyage », 12/12).
//   set -a; . ./.env; set +a
//   node scripts/r2-orphans.js                        # LISTE seulement (écrit r2-orphans.json) : n'efface RIEN
//   node scripts/r2-orphans.js --delete r2-orphans.json   # efface EXACTEMENT les fichiers de cette liste, après une nouvelle
//                                                       # vérification qu'aucune table ne les référence encore
// Un fichier est « référencé » si son nom (audio, images, fonts) ou son dossier d'identifiant (video/<id>/…, projects/<id>/…)
// apparaît dans le texte d'UNE ligne de n'importe quelle table publique (hors le registre media_files et la file d'effacement,
// qui ne font que recopier les chemins). Au moindre doute on garde. Le dossier tuto/ (vidéos de LayerPitch) n'est jamais touché.
// Les adresses de la base et les clés ne sont jamais affichées.
const fs = require('fs');
const { listBucket, deleteObject } = require('./lib-r2');

const SELF = new Set(['media_files', 'r2_deletion_queue']);
const key = (p) => { const s = p.split('/'); return s[0] === 'video' || s[0] === 'projects' ? s[1] : s[s.length - 1]; };

async function referencedKeys(db, keys) {
  const tabs = (await db.query("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'")).rows
    .map((r) => r.table_name).filter((t) => !SELF.has(t));
  const found = new Set();
  for (const t of tabs) {
    const left = keys.filter((k) => !found.has(k));
    if (!left.length) break;
    // une seule requête par table : quelles clés apparaissent dans au moins une ligne
    // Une table illisible fait échouer tout le script : jamais « ne référence rien » par défaut.
    const r = await db.query(`select distinct k from (select x::text as t from public."${t}" x) r, unnest($1::text[]) k where strpos(r.t, k) > 0`, [left]);
    for (const row of r.rows) found.add(row.k);
  }
  // Le code du site (pages, démos, scripts) peut citer un fichier en dur : on garde aussi tout ce que le dépôt mentionne.
  const { execFileSync } = require('child_process');
  for (const k of keys.filter((x) => !found.has(x))) {
    try { if (execFileSync('git', ['grep', '-lF', '--', k], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()) found.add(k); } catch (e) {
      if (e.status !== 1) throw new Error('git grep a échoué (lancer le script depuis le dépôt) : ' + (e.message || e)); // 1 = aucune mention ; le reste = on ne sait pas
    }
  }
  return found;
}

async function main() {
  const env = process.env;
  const missing = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'SUPABASE_DB_URL'].filter((k) => !env[k]);
  if (missing.length) throw new Error('variables manquantes : ' + missing.join(', ') + ' (charger le .env)');
  const { Client } = require('pg');
  const db = new Client({ connectionString: env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const buckets = [env.R2_BUCKET, env.R2_PROJECTS_BUCKET || 'layerpitch-projects'];
  try {
    const di = process.argv.indexOf('--delete');
    if (di > 0) {
      const list = JSON.parse(fs.readFileSync(process.argv[di + 1], 'utf8'));
      const still = await referencedKeys(db, [...new Set(list.map((x) => key(x.path)))]);
      let n = 0;
      for (const x of list) {
        if (!buckets.includes(x.bucket)) { console.log('IGNORÉ (seau inconnu) :', x.path); continue; }
        if (x.path.startsWith('tuto/') || still.has(key(x.path))) { console.log('GARDÉ (référencé ou protégé) :', x.path); continue; }
        await deleteObject(env, x.bucket, x.path); n++;
      }
      console.log(`${n} fichiers effacés sur ${list.length}.`);
      return;
    }
    const objects = [];
    for (const b of buckets) for (const o of await listBucket(env, b)) if (!o.path.startsWith('tuto/') && !o.path.startsWith('incoming/') && !(o.modified && Date.now() - Date.parse(o.modified) < 86400000)) objects.push({ ...o, bucket: b });
    const refs = await referencedKeys(db, [...new Set(objects.map((o) => key(o.path)))]);
    const orphans = objects.filter((o) => !refs.has(key(o.path)));
    fs.writeFileSync('r2-orphans.json', JSON.stringify(orphans, null, 1));
    const mo = (l) => (l.reduce((a, o) => a + o.size, 0) / 1048576).toFixed(1) + ' Mo';
    console.log(`${orphans.length} fichiers non référencés sur ${objects.length} (${mo(orphans)}). Liste écrite dans r2-orphans.json ; rien effacé.`);
    for (const o of orphans) console.log(`  ${o.bucket === buckets[0] ? 'public ' : 'privé  '} ${o.path}  ${(o.size / 1048576).toFixed(1)} Mo`);
  } finally { await db.end(); }
}
module.exports = { key };
if (require.main === module) main().catch((e) => { console.error('Échec :', String(e.message).replace(/postgres(ql)?:\/\/\S+/g, '***')); process.exit(1); });
