// Atelier vidéo, confort (reprise du 09/12 d'une idée du 13/11) : boutons lisibles, poignée de colonne, menu des versions grisé avec
// explication, fenêtre détachée (listes + ↻), boutons M/S/⇄/✕ des Sfx. Tests de lecture des sources + du plan de rendu.
const fs = require('fs');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const r = f => fs.readFileSync(f, 'utf8');
const frise = r('src/atelier/15-frise-edition.js'), panneau = r('src/atelier/18-panneau-de-capture.js'), css = r('src/atelier/02b-styles-atelier.css'), i18n = r('layerpitch-i18n.js');

// Lot A
check('boutons de piste plus lisibles (12 px, 20 px de haut)', /\.vct-cbtn \{[^}]*font-size: 12px;[^}]*line-height: 20px/.test(css));
check('poignée de colonne posée sur le coin de la règle (admin seulement)', /vct-ruler-corner\[data-grip\]::after/.test(css) && /vct-ruler-corner"\$\{adminHdr \? ' data-grip'/.test(frise));
check('menu des versions grisé + info-bulle qui dit pourquoi', /altSelect\.title = altSelect\.disabled \? \(videoCaptureState \? tr\('altBlockedTake'\) : tr\('altBlockedBusy'\)\)/.test(panneau) && /\.video-alt-select:disabled/.test(css));
check('textes d’explication en français ET en anglais', (i18n.match(/altBlockedTake:/g) || []).length === 2 && (i18n.match(/altBlockedBusy:/g) || []).length === 2);
// La règle collante de la frise (09a7b783) n'est pas touchée
check('règle des temps collante : toujours là', /\.vct-ruler, \.vct-ruler-corner, \.vct-marker-flag \{ transform: translateY\(var\(--vct-stick/.test(css));

// Lot B : fenêtre détachée
const demarrage = r('src/atelier/20-demarrage-atelier.js');
check('détaché : les listes déroulantes sont dessinées dans la page', /installDetachedSelectMenus\(win\);/.test(panneau));
check('détaché : le ↻ est écouté dans la fenêtre détachée', /win\.document\.addEventListener\('click', atelierRefreshClick\)/.test(panneau) && /async function atelierRefreshClick\(ev\)/.test(demarrage));
check('↻ : la fenêtre détachée est fermée avant de recharger la page', /function atelierReloadPage\(\)[^}]*capturePanelDetachedWindow\.close\(\)/.test(demarrage) && !/[^.]location\.reload\(\); return;/.test(demarrage.split('async function atelierRefreshClick')[1].split('document.addEventListener')[0]));
{
  // Le menu dessiné : choisir une ligne pose la valeur sur le <select> et émet « change » (rien à réécrire côté gestionnaires).
  const { JSDOM } = require('jsdom');
  const a = panneau.indexOf('function openDomSelectMenu'), b = panneau.indexOf('// Déplace le VRAI contenu');
  const dom = new JSDOM('<body><select id="s"><option value="a">A</option><option value="b">B</option><option disabled>--</option><option value="c">C</option></select></body>', { runScripts: 'outside-only' });
  const win = dom.window;
  win.eval(panneau.slice(a, b) + '\nwindow.__t = { openDomSelectMenu, installDetachedSelectMenus };');
  win.__t.installDetachedSelectMenus(win);
  const sel = win.document.getElementById('s');
  let changed = null; sel.addEventListener('change', () => { changed = sel.value; });
  sel.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  const items = win.document.querySelectorAll('.lp-selmenu > *');
  check('détaché : un clic sur la liste ouvre le menu dessiné (une ligne par option)', items.length === 4 && items[2].tagName === 'DIV');
  items[3].click();
  check('détaché : choisir une ligne change la valeur et émet « change »', changed === 'c' && sel.value === 'c' && !win.document.querySelector('.lp-selmenu'));
  sel.disabled = true; changed = null;
  sel.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  check('détaché : une liste grisée ne s’ouvre pas', !win.document.querySelector('.lp-selmenu'));
}

// Lot C : M / S / ⇄ / ✕ sur les Sfx — le mix s'applique à l'écoute ET à l'export (même plan, même rendu).
check('Sfx : boutons M / S / ⇄ / ✕ dans l’en-tête (clé « sfx:<id> », admin seulement)', /isSfx && adminHdr/.test(frise) && /async function removeSfxById/.test(frise) && /async function replaceSfx/.test(frise));
check('Sfx : ✕ / ⇄ gardent le muet (un Sfx d’événement ne revient pas à pleine voix) mais lâchent le solo', /setMix\(key, \{ solo: false \}\)/.test(frise) && /setMix\(srcKey, \{ solo: false \}\)/.test(frise));
check('Sfx : le mix fait partie de la signature du son (changer M/S coupe l’écoute et jette la musique calculée)', /JSON\.stringify\(lastEvents\) \+ '\|' \+ JSON\.stringify\(\(laneLayout && laneLayout\.mix\)/.test(panneau));
(async () => {
  const { JSDOM } = require('jsdom');
  const path = require('path');
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf-8').replace(/<\/script/gi, '<\\/script');
  const sources = [];            // une entrée par source jouée : { url, gain (produit des gains jusqu'à la sortie) }
  const dom = new JSDOM(`<!DOCTYPE html><body><script>${read('layerpitch-i18n.js')}</script><script>${read('player.js')}</script><script>${read('capture-render.js')}</script><script>${read('capture-plan.js')}</script></body>`, {
    url: 'http://localhost/test.html', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(win) {
      const P = v => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {}, exponentialRampToValueAtTime() {} });
      class Node { constructor() { this.out = []; this.gain = P(1); } connect(n) { this.out.push(n); return n; } disconnect() {} }
      class Src extends Node { start() { sources.push(this); } stop() {} }
      function Ctx() { this.destination = new Node(); this.destination.isDest = true; this.sampleRate = 44100; this.listener = {}; }
      Ctx.prototype.createGain = () => new Node();
      Ctx.prototype.createBufferSource = () => new Src();
      Ctx.prototype.startRendering = async () => ({});
      win.OfflineAudioContext = Ctx; win.AudioContext = Ctx;
      win.ResizeObserver = function () { return { observe() {}, disconnect() {} }; };
    }
  });
  await new Promise(r => setTimeout(r, 50));
  const w = dom.window, CP = w.LayerCapturePlan, CR = w.LayerCaptureRender;
  w.LayerPlayerCore.decodeAudioCompat = async () => ({ duration: 1 });
  const mkSfx = id => ({ id, base: 'https://m/' + id + '/', alternatives: [{ file: id + '1.ogg' }, { file: id + '2.ogg' }] });
  const lib = { x: mkSfx('x'), y: mkSfx('y') };
  const track = { id: 'v', mode: 'vertical', base: 'https://m/v/', duration: 8, layers: [{ file: 'a.ogg' }], fxTriggers: [], fxSliders: [] };
  const hit = (t, sfxId, variationIndex) => ({ t, name: 'stinger_play', detail: { trackId: 'v', sfxId, variationIndex, fileDuration: 1 } });
  // Deux Sfx sur la même piste de musique ; x joué deux fois (deux variations RR1 / RR2), y une fois.
  const events = [hit(1, 'x', 0), hit(2, 'y', 0), hit(3, 'x', 1)];
  // Chemin de l'écoute ET de l'export : buildPlan(events, { trackMix }) puis LayerCaptureRender.render(plan).
  const run = async mix => {
    sources.length = 0;
    const plan = CP.buildPlan(events, { findTrack: () => track, findSfx: id => lib[id], trackMix: mix }).plan;
    await CR.render(plan, { fetchBytes: async () => new Uint8Array(4) });
    return sources.map(src => { let g = 1, cur = src.out[0]; while (cur && !cur.isDest) { g *= cur.gain.value; cur = cur.out[0]; } return g; }); // gain cumulé jusqu'à la sortie
  };
  const none = await run({});
  check('Sfx : sans réglage, les trois déclenchements jouent à pleine voix', none.length === 3 && none.every(g => g === 1));
  const muteX = await run({ 'sfx:x': { mute: true } });
  check('Sfx : muet sur x coupe TOUS ses déclenchements (les deux variations) et laisse y', muteX.length === 1);
  const soloY = await run({ 'sfx:y': { solo: true } });
  check('Sfx : solo sur y fait taire x (même piste)', soloY.length === 1);
  const soloBoth = await run({ 'sfx:x': { solo: true }, 'sfx:y': { solo: true } });
  check('Sfx : deux solos jouent ensemble', soloBoth.length === 3);
  const volX = await run({ 'sfx:x': { vol: 0.5 } });
  check('Sfx : volume 50 % sur x seulement (2 sur 3 à moitié)', volX.length === 3 && volX.filter(g => g === 0.5).length === 2 && volX.filter(g => g === 1).length === 1);
  const soloTrack = await run({ v: { solo: true } });
  check('Sfx : le solo d’un morceau fait taire les Sfx (même règle que pour la musique)', soloTrack.length === 0);
  // Plan : un Sfx coupé ne fait plus « duck » la musique
  const duckEvents = [{ t: 1, name: 'stinger_play', detail: { trackId: 'v', sfxId: 'x', variationIndex: 0, fileDuration: 1, duck: true } }];
  const duckOf = mix => CP.buildPlan(duckEvents, { findTrack: () => track, findSfx: id => lib[id], trackMix: mix }).plan.duckHits.length;
  check('Sfx : coupé, il ne fait plus baisser la musique', duckOf({}) === 1 && duckOf({ 'sfx:x': { mute: true } }) === 0);
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est OK');
  process.exit(failures ? 1 : 0);
})();
