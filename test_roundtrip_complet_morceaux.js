// Audit robustesse, lot 3 (9/12) -- aller-retour COMPLET d'un morceau de chaque mode, tous réglages remplis :
//   base (JSON) -> relecture du Backstage (loadData) -> enregistrement (buildDataSnapshot) -> comparaison en profondeur.
// Chaque valeur du morceau d'origine doit ressortir à l'identique. Remplace le contrôle « premier niveau seulement » comme
// filet de sécurité : il aurait attrapé les deux pertes trouvées par l'audit (nom d'origine des fichiers des couches/intro/outro
// qui disparaît au rechargement ; niveau harmonisé « gain » des transitions de boucles, de sections et d'embranchements).
// Un champ qui disparaît ici = un réglage perdu en silence au prochain « Sauvegarder / publier ».
const { loadBackstage } = require('./scripts/test-harness.js');

const tr = (label, gain) => ({ label, file: label + '.ogg', originalFileName: label + '_orig.wav', gain, bars: 2, fx: null });
const track = (id, mode, extra) => Object.assign({
  id, title: 'Titre ' + id, description: 'Desc ' + id, tags: 'a, b', mode, loopable: true, implementationNote: 'note',
  noAiOverride: true, bpm: 98, beatsPerBar: 3, loopGridUnit: 'beats', loopInBeat: 2, loopOutBeat: 11, startTrackBeat: 1,
  maxLoops: 3, maxChainLoops: 5, normalizeVolume: true, duration: 12.5, base: '', protected: false,
}, extra);
const D = [
  track('t_static', 'static', {
    layers: [{ label: 'Seule', file: '0-seule.ogg', originalFileName: 'Drums_v3.wav', gain: 0.7, duration: 12.5, fx: null }],
  }),
  track('t_vertical', 'vertical', {
    layers: [
      { label: 'Batterie', file: '0-batterie.ogg', originalFileName: 'Drums_v3.wav', gain: 0.8, duration: 12.5, fx: null },
      { label: 'Basse', file: '1-basse.ogg', originalFileName: 'Bass.wav', gain: 0.8, duration: 12.5, fx: null },
    ],
    intro: { label: 'Intro', bars: 4, file: 'intro.ogg', originalFileName: 'Intro_final.wav', gain: 0.8, descriptionFr: 'fr', descriptionEn: 'en', bpm: 90, beatsPerBar: 4, timingOwn: true, fx: null },
    outro: { label: 'Outro', file: 'outro.ogg', originalFileName: 'Outro_final.wav', gain: 0.8, descriptionFr: 'fr', descriptionEn: 'en', fx: null },
  }),
  track('t_sequentiel', 'sequential', {
    segmentSlots: [{
      id: 's1', label: 'Slot', avoidImmediateRepeat: true, referencesSlotId: null, repeatCount: 2, quantization: 'beat', cutStyle: 'fade',
      bpm: 100, beatsPerBar: 4, descriptionFr: 'fr', descriptionEn: 'en',
      alternatives: [{ label: 'A', bars: 8, file: 'a.ogg', originalFileName: 'A_orig.wav', gain: 0.9, volumeDb: -2 }],
      nextOptions: [{ targetId: 's1', label: 'Suite', transition: Object.assign(tr('trs', 0.6), { descriptionFr: 'd', descriptionEn: 'e', durationUnit: 'bars' }), fxActions: null }],
    }],
    intro: { label: 'Intro', bars: 8, file: 'intro.ogg', originalFileName: 'Intro_orig.wav', gain: 0.9, descriptionFr: '', descriptionEn: '', bpm: null, beatsPerBar: null, timingOwn: false, fx: null },
  }),
  track('t_aleatoire', 'vertical-random', {
    sections: [{
      id: 'sec1', label: 'Sec', referencesSectionId: null, bpm: 110, beatsPerBar: 4, startTrackBeat: 0, loopInBeat: 0, loopOutBeat: 16, maxLoops: 2, duration: 8,
      pools: [{ id: 'p1', label: 'Pool', avoidImmediateRepeat: true, referencesPoolId: null, fx: null,
        alternatives: [{ label: 'Alt', file: 'alt.ogg', originalFileName: 'Alt_orig.wav', gain: 0.5, volumeDb: -3, silence: null, weight: 2 }] }],
    }],
  }),
  track('t_boucles', 'vertical-branching', {
    loops: [
      { id: 'l1', label: 'Boucle 1', bars: 8, isInitial: true, file: 'l1.ogg', originalFileName: 'L1_orig.wav', gain: 0.65, switchQuantize: 'bar',
        autoReturnEnabled: true, autoReturnValue: 2, autoReturnUnit: 'beats', detourMode: 'loop', endLoopButtonLabel: 'Fin',
        startTrackBeat: 1, loopInBeat: 2, loopOutBeat: 30, duration: 16, isDetour: false, bpm: 101, beatsPerBar: 4,
        cutStyle: 'custom', customCutFadeSec: 0.3, transition: Object.assign(tr('tl1', 0.65), { durationUnit: 'bars', durationBeats: 4, durationSeconds: 2, bpm: 101, beatsPerBar: 4, fadeOutBeat: 2, nextInBeat: 1, duration: 3, label: 'tl1' }), fx: null, fxActions: null },
    ],
  }),
  track('t_hybride', 'hybrid-sequential', {
    sections: [{
      id: 'h1', label: 'Partie', trackId: 't_static', maxLoops: 2, switchMode: 'point', transitionPoints: [4, 8], fadeSec: 0.8,
      transition: { file: 'th1.ogg', originalFileName: 'Th1_orig.wav', gain: 0.55, bars: 2 },
      branches: [{ id: 'b1', targetId: 'h1', label: 'Branche', switchMode: 'point', transition: { file: 'tb1.ogg', originalFileName: 'Tb1_orig.wav', gain: 0.45, bars: 3 } }],
      defaultNext: 'h1', keepIntro: true, freeReturn: true,
    }],
  }),
];

let failures = 0;
const check = (label, ok) => { console.log((ok ? 'OK  ' : 'FAIL') + ' - ' + label); if (!ok) failures++; };

// Toute valeur de `want` doit se retrouver dans `got` (même chemin, même valeur). Renvoie les chemins perdus.
function lost(want, got, path, out) {
  if (want && typeof want === 'object') {
    Object.keys(want).forEach(k => lost(want[k], got == null ? undefined : got[k], path + '.' + k, out));
  } else if (want !== null && want !== '' && want !== false && want !== undefined && want !== got) out.push(path + ' (attendu ' + JSON.stringify(want) + ', obtenu ' + JSON.stringify(got) + ')');
  return out;
}

(async () => {
  const dom = await loadBackstage();
  const { window } = dom;
  const ev = c => window.eval(c);
  window.__D = JSON.parse(JSON.stringify(D));
  ev(`fetchSiteData = async () => ({ publishedAt: 1, library: window.__D, packs: [], collections: [], socials: [], adReels: [{ id: 'main', label: 'P', trackIds: [], blocks: [] }] });`);
  await ev('loadData(true)');
  check('chargement terminé', ev('dataLoadOk') === true);

  const snap1 = JSON.parse(JSON.stringify(ev('buildDataSnapshot("pro", 2)')));
  for (const want of D) {
    const got = snap1.library.find(t => t.id === want.id);
    check(`${want.mode} : le morceau ressort`, !!got);
    const l = got ? lost(want, got, want.mode, []) : [];
    l.forEach(x => console.log('       perdu : ' + x));
    check(`${want.mode} : aucun réglage perdu (base -> Backstage -> enregistrement)`, !l.length);
  }

  // Deuxième tour : ce qui vient d'être enregistré, relu puis réenregistré, ne change plus.
  window.__D = JSON.parse(JSON.stringify(snap1.library));
  await ev('loadData(true)');
  const snap2 = JSON.parse(JSON.stringify(ev('buildDataSnapshot("pro", 2)')));
  check('deuxième aller-retour : identique au premier', JSON.stringify(snap1.library) === JSON.stringify(snap2.library));

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est OK');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
