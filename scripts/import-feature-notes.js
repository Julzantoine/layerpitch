#!/usr/bin/env node
/**
 * Importe layerpitch-docs/feux-verts-admin.md dans la table feature_notes (affichée dans le panneau admin, section « Feux verts »).
 * Rejouable : met à jour par slug, ne supprime rien. Usage : node scripts/import-feature-notes.js [chemin du .md]
 * Identifiants : SUPABASE_DB_URL dans .env (comme apply-migrations.js).
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { parseNotes } = require('./feature-notes-parse');
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
(async () => {
  const file = process.argv[2] || path.join(__dirname, '..', '..', 'layerpitch-docs', 'feux-verts-admin.md');
  if (!process.env.SUPABASE_DB_URL) { console.error('SUPABASE_DB_URL manquant dans .env'); process.exit(1); }
  const md = fs.readFileSync(file, 'utf8');
  const c = new Client({ connectionString: process.env.SUPABASE_DB_URL }); await c.connect();
  try {
    const keys = (await c.query('select key from public.feature_flags')).rows.map(r => r.key);
    const notes = parseNotes(md, keys);
    await c.query('begin');
    for (const n of notes) await c.query(
      `insert into public.feature_notes (slug, title, flag_keys, body, sort) values ($1,$2,$3,$4,$5)
       on conflict (slug) do update set title = excluded.title, flag_keys = excluded.flag_keys, body = excluded.body, sort = excluded.sort, updated_at = now()`,
      [n.slug, n.title, n.flag_keys, n.body, n.sort]);
    await c.query('commit');
    console.log(notes.length + ' notes importées, ' + notes.filter(n => n.flag_keys.length).length + ' reliées à un feu vert.');
  } catch (e) { await c.query('rollback').catch(() => {}); console.error('Échec : ' + e.message); process.exitCode = 1; } finally { await c.end(); }
})();
