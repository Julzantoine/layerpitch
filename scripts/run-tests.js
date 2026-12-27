#!/usr/bin/env node
// scripts/run-tests.js — lance tous les tests hors base de données (test_*.js et test-*.js à la racine) et résume.
//   npm test                 (6 fichiers en parallèle au plus, moins sur une petite machine ; plus chargé, des tests
//                             basés sur des délais ratent)
//   npm test -- --jobs=1     (un par un, comme avant)
//   npm test -- --slow       (affiche aussi les 10 fichiers les plus lents)
//   npm test -- motif        (ne lance que les fichiers dont le nom contient « motif »)
// Les tests de scripts/test-*.js interrogent la VRAIE base (connexion .env) : ils ne sont pas lancés ici.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const jobsArg = args.find(a => a.startsWith('--jobs='));
const jobs = Math.max(1, jobsArg ? parseInt(jobsArg.slice(7), 10) || 1 : Math.max(1, Math.min(6, os.cpus().length - 1)));
const showSlow = args.includes('--slow');
const filters = args.filter(a => !a.startsWith('--'));
const files = fs.readdirSync(root)
  .filter(f => /^test[_-].*\.js$/.test(f))
  .filter(f => !filters.length || filters.some(p => f.includes(p)))
  .sort();

const results = [];
let next = 0, running = 0;

function runOne(f) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [f], { cwd: root });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { out += d; });
    const timer = setTimeout(() => { out += '\n(délai de 120 s dépassé)'; p.kill('SIGKILL'); }, 120000);
    p.on('close', code => { clearTimeout(timer); resolve({ f, ok: code === 0, out, ms: Date.now() - t0 }); });
    p.on('error', e => { clearTimeout(timer); resolve({ f, ok: false, out: String(e), ms: Date.now() - t0 }); });
  });
}

function pump(done) {
  while (running < jobs && next < files.length) {
    const f = files[next++];
    running++;
    runOne(f).then(r => {
      running--;
      results.push(r);
      process.stdout.write(r.ok ? '.' : 'F');
      if (next >= files.length && running === 0) done(); else pump(done);
    });
  }
  if (!files.length) done();
}

const start = Date.now();
pump(() => {
  const failed = results.filter(r => !r.ok).sort((a, b) => a.f.localeCompare(b.f)).map(r => {
    // Les lignes « FAIL » d'abord (elles peuvent être loin du bas de la sortie), puis les dernières lignes.
    const lines = r.out.trim().split('\n');
    const fails = lines.filter(l => /^FAIL\b/.test(l));
    const out = fails.concat(fails.length ? ['…'] : [], lines.slice(-6)).join('\n    ');
    return `${r.f}\n    ${out}`;
  });
  console.log(`\n${files.length - failed.length}/${files.length} fichiers de test OK en ${((Date.now() - start) / 1000).toFixed(1)} s (${jobs} en parallèle)`);
  if (showSlow) {
    console.log('\nLes plus lents :');
    results.sort((a, b) => b.ms - a.ms).slice(0, 10).forEach(r => console.log(`  ${(r.ms / 1000).toFixed(1).padStart(6)} s  ${r.f}`));
  }
  if (failed.length) { console.log('\nÉchecs :\n  ' + failed.join('\n  ')); process.exit(1); }
});
