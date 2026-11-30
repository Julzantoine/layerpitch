// Couches libres (rubato), 30/11 : section.freeLayers du layering vertical randomisé -- chaque pool tire et enchaîne ses
// fichiers à son propre rythme (durées réelles), sans cycle commun. Même infrastructure jsdom que test_seq_map_random.js.
const { JSDOM } = require('jsdom');

(async () => {
  const { playerPageHtml, installTimedFakeAudio } = require('./scripts/test-harness.js');
  const started = [];
  const dom = new JSDOM(playerPageHtml(), {
    url: 'http://localhost/test.html', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(win) {
      installTimedFakeAudio(win);
      const proto = win.AudioContext.prototype;
      proto.decodeAudioData = ab => Promise.resolve({ duration: ab.byteLength / 100 }); // durée voulue par fichier
      const make = proto.createBufferSource;
      proto.createBufferSource = function () {
        const node = make.call(this), start = node.start, ctxRef = this;
        node.start = (when, offset) => {
          started.push({ dur: node.buffer.duration, when, offset: offset || 0, asked: ctxRef.currentTime });
          start(when, offset);
        };
        return node;
      };
    }
  });
  const { window } = dom;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  await sleep(50);
  const doc = window.document, Core = window.LayerPlayerCore;
  let failures = 0;
  function check(label, cond) { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; }
  const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const file = (name, sec) => ({ name, arrayBuffer: () => Promise.resolve(new window.ArrayBuffer(Math.round(sec * 100))) });
  const alt = (label, sec) => ({ label, localFile: file(label + '.wav', sec) });
  const pool = (id, alts) => ({ id, label: id, avoidImmediateRepeat: true, alternatives: alts });

  const track = { id: 'free-1', title: 'Rubato', mode: 'vertical-random', description: '', duration: 8, base: '', publishedAt: 1, sfxIds: [], sections: [
    { id: 'a', label: 'A', freeLayers: true, maxLoops: 1, pools: [pool('drone', [alt('d1', 8), alt('d2', 8)]), pool('guitare', [alt('g1', 0.8), alt('g2', 0.8)])] },
    { id: 'b', label: 'B', freeLayers: true, pools: [pool('nappe', [alt('n1', 6)])] },
  ] };
  const row = Core.buildTrackRow(track, null, false);
  doc.getElementById('host').appendChild(row);
  Core.initTrackPlayer(track, row);
  const play = row.querySelector('[data-role="play"]') || row.querySelector('.play-btn');
  await sleep(200);
  click(play);
  await sleep(2000);
  const drones = () => started.filter(s => s.dur === 8), guitars = () => started.filter(s => s.dur === 0.8);
  check('le drone (8 s) n\'est lancé qu\'une fois', drones().length === 1);
  check('la guitare (0,8 s) s\'enchaîne plusieurs fois pendant ce temps', guitars().length >= 3);
  const gaps = guitars().slice(1).map((g, i) => g.when - guitars()[i].when);
  check('chaque tirage commence exactement à la fin du précédent', gaps.every(g => Math.abs(g - 0.8) < 0.001));
  check('un seul pool bouclé 1 fois ne fait pas quitter la section', row.querySelector('[data-role="sectionCurrent"]').textContent === 'A');
  check('le nombre de boucles de la section libre est grisé', row.querySelector('[data-role="vrSectionLoop-0"]').disabled);

  // Pause puis reprise : même fichier de drone, là où il en était
  click(play);
  const before = started.length;
  await sleep(400);
  check('en pause, plus rien n\'est lancé', started.length === before);
  click(play);
  await sleep(300);
  const resumed = started.slice(before).find(s => s.dur === 8);
  check('la reprise repart au milieu du drone', !!resumed && resumed.offset > 1.5 && resumed.offset < 3);

  // Section suivante : tout de suite, sans attendre la fin du drone
  const beforeNext = started.length;
  click(row.querySelector('[data-role="goToNextSectionBtn"]'));
  await sleep(400);
  check('"Section suivante" lance la section B tout de suite', started.slice(beforeNext).some(s => s.dur === 6));
  check('le libellé suit', row.querySelector('[data-role="sectionCurrent"]').textContent === 'B');
  const beforeB = started.length;
  await sleep(900);
  check('les pools de la section A ne sont plus relancés', started.slice(beforeB).every(s => s.dur === 6));

  // Nouveau tirage : la section en cours redémarre
  const beforeReroll = started.length;
  click(row.querySelector('[data-role="refreshPool"]'));
  await sleep(200);
  check('"Nouveau tirage" relance les pools maintenant', started.slice(beforeReroll).some(s => s.dur === 6 && s.offset === 0));

  // Aller vers la fin, sans outro : fondu puis arrêt
  click(row.querySelector('[data-role="goToEndBtn"]'));
  await sleep(2600);
  const beforeEnd = started.length;
  await sleep(500);
  check('après la fin, plus rien ne démarre', started.length === beforeEnd);
  check('le lecteur est revenu à l\'arrêt', row.querySelector('[data-role="goToNextSectionBtn"]').disabled);

  // Variations vides : durée précise, ou tirée entre deux valeurs. Anti-répétition : le fichier et le silence alternent.
  const silent = silence => ({ label: '', silence });
  const gapsOf = async (id, silence, ms) => {
    const tr2 = { id, title: id, mode: 'vertical-random', description: '', duration: 1, base: '', publishedAt: 1, sfxIds: [],
      sections: [{ id: 's', label: 'S', freeLayers: true, pools: [pool(id + 'p', [alt(id, 0.3), silent(silence)])] }] };
    const r = Core.buildTrackRow(tr2, null, false);
    doc.getElementById('host').appendChild(r);
    Core.initTrackPlayer(tr2, r);
    await sleep(150);
    const from = started.length;
    click(r.querySelector('[data-role="play"]') || r.querySelector('.play-btn'));
    await sleep(ms);
    click(r.querySelector('.play-btn'));
    const mine = started.slice(from).filter(x => x.dur === 0.3);
    return mine.slice(1).map((x, i) => x.when - mine[i].when - 0.3); // silence entre deux passages du fichier
  };
  const fixed = await gapsOf('fixe', { mode: 'fixed', min: 0.7 }, 2500);
  check('silence précis : 0,7 s exactement', fixed.length >= 2 && fixed.every(g => Math.abs(g - 0.7) < 0.001));
  const ranged = await gapsOf('plage', { mode: 'range', min: 0.2, max: 0.6 }, 3000);
  check('silence entre deux valeurs : toujours dans la plage', ranged.length >= 3 && ranged.every(g => g >= 0.199 && g <= 0.601));
  check('silence entre deux valeurs : la durée change d\'un passage à l\'autre', new Set(ranged.map(g => g.toFixed(3))).size > 1);
  const auto = await gapsOf('auto', null, 1800);
  check('silence sans réglage : durée moyenne des fichiers du pool', auto.length >= 1 && auto.every(g => Math.abs(g - 0.3) < 0.001));

  // Poids par variation : 1 à 100, 50 si vide ; l'anti-répétition écarte d'abord la dernière tirée.
  let seed = 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const count = (alts, skip) => { const n = alts.map(() => 0); for (let k = 0; k < 6000; k++) n[Core.pickPoolIndex(alts, alts.length, skip, rand)]++; return n; };
  const w = count([{ weight: 20 }, { weight: 60 }, { weight: 20 }]);
  check('poids 20 / 60 / 20 : environ un cinquième, trois cinquièmes, un cinquième', Math.abs(w[1] / 6000 - 0.6) < 0.03 && Math.abs(w[0] / 6000 - 0.2) < 0.03);
  const empty = count([{}, { weight: 100 }]);
  check('poids vide = 50 : deux fois moins souvent qu\'un poids de 100', Math.abs(empty[0] / 6000 - 1 / 3) < 0.03);
  const skipped = count([{ weight: 100 }, { weight: 1 }, { weight: 1 }], 0);
  check('anti-répétition : la dernière tirée est écartée, quel que soit son poids', skipped[0] === 0 && skipped[1] > 2500 && skipped[2] > 2500);

  window.close();
  if (failures) { console.log(failures + ' échec(s)'); process.exit(1); }
  console.log('Tout est bon.');
  process.exit(0);
})();
