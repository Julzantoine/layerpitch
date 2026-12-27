// Découpe feux-verts-admin.md en notes : une par « ## », plus l'introduction. Pur (sans réseau), testé par test_feature_notes.js.
function slugify(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/`/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'note';
}
// flagKeys : clés connues de feature_flags. Une note est liée à un feu vert si son titre, un « feu vert `clé` » ou un
// set_feature_released('clé') du corps le nomme.
function parseNotes(md, flagKeys) {
  const known = new Set(flagKeys), parts = md.split(/^## /m), notes = [], used = new Set();
  const intro = parts.shift().trim();
  const uniq = (base) => { let s = base, n = 2; while (used.has(s)) s = base + '-' + n++; used.add(s); return s; };
  if (intro) {
    const t = (intro.match(/^# (.+)$/m) || [, 'Introduction'])[1];
    notes.push({ slug: uniq('introduction'), title: t, flag_keys: [], body: intro.replace(/^# .+\n+/, '').trim(), sort: 0 });
  }
  parts.forEach((p, i) => {
    const nl = p.indexOf('\n'), title = (nl < 0 ? p : p.slice(0, nl)).trim(), body = (nl < 0 ? '' : p.slice(nl + 1)).trim();
    const keys = new Set();
    const grab = (re, text) => { let m; while ((m = re.exec(text))) if (known.has(m[1])) keys.add(m[1]); };
    grab(/`([a-z0-9_]+)`/g, title);
    grab(/feu(?:x)? vert[s]? `([a-z0-9_]+)`/g, body);
    grab(/set_feature_released\('([a-z0-9_]+)'/g, body);
    const base = slugify(title.split(/ [(—:–]/)[0]);
    notes.push({ slug: uniq(base), title, flag_keys: [...keys], body, sort: i + 1 });
  });
  return notes;
}
module.exports = { parseNotes, slugify };
