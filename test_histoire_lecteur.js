// Histoire guidée (27/12) : format du bloc et commandes du lecteur (événements, Sfx) pilotées par programme.
const { JSDOM } = require('jsdom');

(async () => {
  const { playerPageHtml } = require('./scripts/test-harness.js');
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const dom = new JSDOM(playerPageHtml(), { url: 'http://localhost/t.html', runScripts: 'dangerously', pretendToBeVisual: true, beforeParse(win) {
    const P = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
    const node = () => ({ gain: P(), frequency: P(), Q: P(), detune: P(), playbackRate: P(), pan: P(), delayTime: P(), connect() {}, disconnect() {}, start() {}, stop() {}, addEventListener() {} });
    function Ctx() { this.destination = {}; this.sampleRate = 44100; this.currentTime = 0; }
    ['createGain', 'createBufferSource', 'createBiquadFilter', 'createDelay', 'createStereoPanner'].forEach(n => { Ctx.prototype[n] = node; });
    Ctx.prototype.resume = () => Promise.resolve();
    Ctx.prototype.decodeAudioData = () => Promise.resolve({ duration: 0.4, length: 100, numberOfChannels: 1, sampleRate: 44100, getChannelData: () => new Float32Array(100) });
    win.AudioContext = Ctx;
    win.ResizeObserver = function () { return { observe() {}, disconnect() {} }; };
  } });
  await sleep(50);
  const W = dom.window, C = W.LayerPlayerCore;

  const b = C.normalizeStoryBlock({ id: 'b1', trackId: 't', steps: [null,
    { text: 'x', clicks: 99, actions: [{ type: 'level', index: '2' }, { type: 'event', eventId: 'LL' }, { type: 'sfx' }, { type: 'autre' }] }, { clicks: 0 }] });
  check('bloc : type story, identifiant conservé, étapes vides écartées', b.type === 'story' && b.id === 'b1' && b.steps.length === 2);
  check('bloc : clics bornés à 1-10, actions incomplètes ou inconnues écartées', b.steps[0].clicks === 10 && b.steps[1].clicks === 1
    && JSON.stringify(b.steps[0].actions) === JSON.stringify([{ type: 'level', index: 2 }, { type: 'event', eventId: 'LL', on: true }]));
  check('bloc absent : forme complète et vide', C.normalizeStoryBlock(null).steps.length === 0 && C.normalizeStoryBlock(null).trackId === null);

  const calls = [], fake = {};
  ['setIntensity', 'setEvent', 'playSfx', 'goToSequence'].forEach(n => { fake[n] = (...a) => calls.push([n, ...a]); });
  C.runStoryStep({ actions: [{ type: 'level', index: 1 }, { type: 'event', eventId: 'LL', on: false }, { type: 'sfx', sfxId: 'p' }, { type: 'sequence', index: 3 }] }, fake);
  check('étape : chaque action appelle sa commande', JSON.stringify(calls) === JSON.stringify([['setIntensity', 1], ['setEvent', 'LL', false], ['playSfx', 'p'], ['goToSequence', 3]]));

  const hyb = C.normalizeStoryBlock({ steps: [{ actions: [{ type: 'level', index: 2, section: '1' }, { type: 'section', index: 1 }] }] }).steps[0];
  check('hybride : la section est conservée', hyb.actions[0].section === 1 && hyb.actions[1].type === 'section');
  calls.length = 0; fake.goToSection = i => calls.push(['goToSection', i]);
  C.runStoryStep(hyb, fake);
  check('hybride : le changement de section passe d\'abord', JSON.stringify(calls) === JSON.stringify([['goToSection', 1], ['setIntensity', 2, 1]]));

  const img = C.normalizeStoryBlock({ steps: [{ image: 'u/a.png' }, {}] }).steps;
  check('image d\'étape gardée, absente sinon', img[0].image === 'u/a.png' && !('image' in img[1]));

  const file = { name: 'a.wav', arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) };
  C.setSfxLibrary({ potion: { id: 'potion', title: 'Potion', alternatives: [{ localFile: file }] } });
  const track = { id: 'st', title: 'st', mode: 'vertical', description: '', duration: 10, base: '', publishedAt: 1, loopable: true, bpm: 120, beatsPerBar: 4,
    layers: [{ label: 'L1', localFile: file }], sfxIds: ['potion'],
    fxTriggers: [{ id: 'LL', label: 'LowLife', target: { type: 'track' }, fx: { highcut: { frequency: 500 } }, visible: true }] };
  const row = C.buildTrackRow(track, null, false); W.document.getElementById('host').appendChild(row); C.initTrackPlayer(track, row, null);
  await sleep(300);
  const ctl = row.lpControl;
  check('lecteur : liste les événements et les Sfx du morceau', ctl.eventList().map(e => e.id).join() === 'LL' && ctl.sfxList().map(s => s.id).join() === 'potion');
  check('morceau à l\'arrêt : le Sfx est refusé', ctl.playSfx('potion') === false && ctl.playSfx('inconnu') === false);
  ctl.start(1); await sleep(100);
  check('morceau en lecture : le Sfx part', ctl.playSfx('potion') === true);
  ctl.setEvent('LL', true);
  const on = ctl.isEventActive('LL');
  ctl.setEvent('LL', false);
  check('événement activé puis coupé par programme', on === true && ctl.isEventActive('LL') === false);
  check('événement inconnu : sans effet', ctl.setEvent('rien', true) === false);
  ctl.stop();
  process.exit(failures ? 1 : 0);
})();
