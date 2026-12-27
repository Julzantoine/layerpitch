// Histoire guidée (27/12) : rendu public du bloc d'AdReel (src/reel/37-histoire.js).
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

  const fs = require('fs');
  const script = W.document.createElement('script');
  script.textContent = "var pageLang = 'fr'; var section = window.LayerPlayerCore.section, escapeHtml = window.LayerPlayerCore.escapeHtml;\n" + fs.readFileSync(__dirname + '/reel.js', 'utf8');
  W.document.body.appendChild(script);
  const file = { name: 'a.wav', arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) };
  C.setSfxLibrary({ epee: { id: 'epee', title: 'Épée', alternatives: [{ localFile: file }] } });
  const track = { id: 'st', title: 'st', mode: 'vertical', description: '', duration: 10, base: '', publishedAt: 1, loopable: true, bpm: 120, beatsPerBar: 4,
    layers: [{ label: 'L1', localFile: file }, { label: 'L2', localFile: file }], sfxIds: ['epee'],
    fxTriggers: [{ id: 'LL', label: 'LowLife', target: { type: 'track' }, fx: { highcut: { frequency: 500 } }, visible: true }] };
  const host = W.document.getElementById('host');
  const render = block => W.reelRenderBlocks(host, [block], { profile: {}, tier: 'free', libraryById: { st: track }, trackIds: [] });

  W.resolveImageUrl = f => 'https://img/' + f; // définie par les pages publiques
  render({ type: 'story', trackId: 'st', steps: [{ text: 'a', image: 'u/a.png' }] });
  const pic = host.querySelector('.reel-story-image');
  check('image d\'étape : affichée avec son adresse', !!pic && !pic.hidden && pic.getAttribute('src') === 'https://img/u/a.png');
  host.innerHTML = '';
  render({ type: 'story', trackId: 'absent', steps: [{ text: 'x' }] });
  render({ type: 'story', trackId: 'st', steps: [] });
  check('bloc ignoré : morceau absent ou aucune étape', host.children.length === 0);

  render({ type: 'story', id: 'h', trackId: 'st', steps: [{ text: 'Intro' },
    { text: 'Ennemis', actions: [{ type: 'level', index: 1 }, { type: 'event', eventId: 'LL' }] },
    { text: 'Frappez', button: 'Coup', clicks: 2, actions: [{ type: 'sfx', sfxId: 'epee' }] }] });
  await sleep(300);
  const el = host.querySelector('.reel-story'), btn = el.querySelector('.reel-story-btn'), row = el.querySelector('.track-row-wrapper'), ctl = row.lpControl;
  const text = () => el.querySelector('.reel-story-text').textContent, on = () => el.querySelectorAll('.reel-story-dots i.on').length;
  const press = async () => { btn.click(); await sleep(150); };
  let sfxClicks = 0, blocked = 0;
  const sfxBtn = row.querySelector('.stinger-btn');
  sfxBtn.addEventListener('click', () => sfxClicks++);
  check('départ : première phrase, bouton « Continuer », 3 points, lecteur verrouillé, rien ne joue',
    text() === 'Intro' && btn.textContent === 'Continuer' && el.querySelectorAll('.reel-story-dots i').length === 3 && el.classList.contains('is-locked') && !ctl.isPlaying());
  await press();
  check('1er appui : le son démarre et l\'étape suivante s\'applique', ctl.isPlaying() && text() === 'Ennemis' && ctl.intensityLevel() === 1 && ctl.isEventActive('LL') && on() === 1);
  sfxBtn.click();
  check('lecteur verrouillé : un clic du visiteur sur un Sfx ne passe pas', sfxClicks === 0);
  await press();
  check('étape à 2 appuis : reste affiché, compteur, rien joué à l\'arrivée', text() === 'Frappez' && btn.textContent === 'Coup (2)' && sfxClicks === 0);
  await press();
  check('1er coup : le Sfx part malgré le verrou', sfxClicks === 1 && btn.textContent === 'Coup (1)');
  await press();
  check('fin : phrase de fin, « Rejouer », lecteur libre, points remplis', sfxClicks === 2 && /À vous de jouer/.test(text()) && btn.textContent === 'Rejouer' && !el.classList.contains('is-locked') && on() === 3);
  sfxBtn.click();
  check('lecteur libre : le visiteur déclenche le Sfx', sfxClicks === 3);
  await press();
  check('« Rejouer » : retour au début, son arrêté, niveau et événement remis à zéro', text() === 'Intro' && !ctl.isPlaying() && ctl.intensityLevel() === 0 && !ctl.isEventActive('LL') && el.classList.contains('is-locked'));

  // Le même morceau ailleurs sur la page : un seul des deux lecteurs joue.
  W.reelRenderBlocks(host, [{ type: 'tracks' }], { profile: {}, tier: 'free', libraryById: { st: track }, trackIds: ['st'] });
  await sleep(300);
  const other = host.querySelector('[data-track-id="st"]').lpControl;
  await press(); other.start(1); await sleep(100);
  check('même morceau dans un bloc Musique : il coupe celui de l\'histoire', other.isPlaying() && !ctl.isPlaying());
  other.stop();
  const scrolled = [];
  W.HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this); };
  W.history.replaceState(null, '', '?preview=1&story=h2');
  render({ type: 'story', id: 'h1', trackId: 'st', steps: [{ text: 'a' }] });
  render({ type: 'story', id: 'h2', trackId: 'st', steps: [{ text: 'b' }] });
  await sleep(400);
  check('?story=<id> : la page défile jusqu\'à ce bloc seulement', scrolled.length === 1 && scrolled[0].querySelector('.reel-story-text').textContent === 'b');
  process.exit(failures ? 1 : 0);
})();
