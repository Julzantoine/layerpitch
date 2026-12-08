// Sfx liés à un événement (06/12) : « Low life » lance un battement de cœur en boucle, la potion de soin coupe l'événement (et donc le
// battement). Règles pures (mêmes fonctions pour le lecteur et l'export), plan d'export (coupure par un Sfx, plages de boucle) et
// éditeur du Backstage (cases, sauvegarde, admin seulement).
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const { loadBackstage } = require('./scripts/test-harness.js');

(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const near = (a, b) => Math.abs(a - b) < 1e-6;

  // ---- règles pures + plan d'export ----
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf-8').replace(/<\/script/gi, '<\\/script');
  const html = `<!DOCTYPE html><html><body><script>${read('layerpitch-i18n.js')}</script><script>${read('player.js')}</script>
    <script>${read('capture-render.js')}</script><script>${read('capture-plan.js')}</script></body></html>`;
  const dom = new JSDOM(html, { url: 'http://localhost/t.html', runScripts: 'dangerously', pretendToBeVisual: true, beforeParse(win) {
    function P(v) { return { value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} }; }
    function Ctx() { this.destination = {}; this.sampleRate = 44100; this.currentTime = 0; }
    Ctx.prototype.createGain = () => ({ gain: P(1), connect() {} });
    Ctx.prototype.resume = () => Promise.resolve();
    win.AudioContext = Ctx; win.ResizeObserver = function () { return { observe() {}, disconnect() {} }; };
  } });
  await new Promise(r => setTimeout(r, 50));
  const W = dom.window, C = W.LayerPlayerCore, R = W.LayerCaptureRender, CP = W.LayerCapturePlan;

  const lowLife = { id: 'LL', label: 'LowLife', target: { type: 'track' }, fx: { highcut: { frequency: 1500, slope: 24 } }, visible: true, fadeSec: 1,
    relations: { loopsSfx: ['hb'], cutBySfx: ['potion'] } };
  const other = { id: 'O', label: 'Autre', target: { type: 'track' }, fx: {}, visible: true };
  check('triggerLoopedSfxIds lit les Sfx en boucle', JSON.stringify(C.triggerLoopedSfxIds(lowLife)) === '["hb"]' && C.triggerLoopedSfxIds(other).length === 0 && C.triggerLoopedSfxIds(null).length === 0);
  check('triggersCutBySfx : la potion coupe LowLife, pas l\'autre ; un autre Sfx ne coupe rien', JSON.stringify(C.triggersCutBySfx([lowLife, other], 'potion')) === '["LL"]' && C.triggersCutBySfx([lowLife, other], 'sword').length === 0);
  check('les relations survivent au développement en étapes', C.triggerLoopedSfxIds(C.expandTriggerSteps([Object.assign({}, lowLife, { targets: [{ type: 'track' }, { type: 'layer', li: 0 }] })])[0]).length === 1);

  // Plages : activé à 2 s, coupé à 9 s ; réactivé à 12 s, jamais coupé (fin 20 s) ; arrêt du morceau à 15 s.
  const changes = [{ t: 2, triggerId: 'LL', active: true }, { t: 9, triggerId: 'LL', active: false }, { t: 12, triggerId: 'LL', active: true }];
  const spans = C.sfxLoopSpans([lowLife], changes, 20, []);
  check('deux plages : 2→9 s et 12→20 s, fondu de sortie = celui de l\'événement (1 s)', spans.length === 2 && near(spans[0].start, 2) && near(spans[0].stop, 9) && near(spans[1].start, 12) && near(spans[1].stop, 20) && spans[0].fadeOutSec === 1);
  const cut = C.sfxLoopSpans([lowLife], changes, 20, [15]);
  check('l\'arrêt du morceau coupe la boucle encore ouverte (12→15 s)', cut.length === 2 && near(cut[1].stop, 15));
  check('un événement sans Sfx en boucle ne produit aucune plage', C.sfxLoopSpans([other], [{ t: 1, triggerId: 'O', active: true }], 10, []).length === 0);
  check('fondu de sortie par défaut 0,25 s', C.sfxLoopFadeOutSec({}) === 0.25 && C.sfxLoopFadeOutSec({ fadeOutSec: 3 }) === 3);

  // Export : la potion jouée à 7 s coupe LowLife (activé à 2 s par le visiteur), le battement s'arrête à 7 s.
  const track = { id: 'dc', mode: 'vertical', base: 'https://m/dc/', duration: 8, layers: [{ file: 'a.ogg' }], fxTriggers: [lowLife], fxSliders: [] };
  const sfxs = { hb: { id: 'hb', base: 'https://m/hb/', alternatives: [{ file: 'hb.ogg' }] }, potion: { id: 'potion', base: 'https://m/p/', alternatives: [{ file: 'p.ogg' }] } };
  const findTrack = id => (id === 'dc' ? track : null), findSfx = id => sfxs[id];
  const events = [
    { t: 0, name: 'track_play', detail: { trackId: 'dc' } },
    { t: 2, name: 'fx_trigger', detail: { trackId: 'dc', triggerId: 'LL', active: true } },
    { t: 7, name: 'stinger_play', detail: { trackId: 'dc', sfxId: 'potion', variationIndex: 0, fileDuration: 1 } }
  ];
  const { plan } = CP.buildPlan(CP.materialize(events, findTrack), { findTrack, findSfx });
  const ll = plan.triggerChanges.filter(c => c.triggerId === 'LL');
  check('plan : LowLife s\'active à 2 s puis est coupé à 7 s par la potion', ll.length === 2 && ll[0].active === true && near(ll[0].t, 2) && ll[1].active === false && near(ll[1].t, 7));
  check('plan : une boucle de battement 2→7 s avec son fichier et son fondu', plan.sfxLoops.length === 1 && near(plan.sfxLoops[0].t, 2) && near(plan.sfxLoops[0].stop, 7) && /hb\.ogg$/.test(plan.sfxLoops[0].url) && plan.sfxLoops[0].fadeOutSec === 1);
  check('plan : la potion reste un Sfx ordinaire (une fois, à 7 s)', plan.sfxHits.length === 1 && plan.sfxHits[0].t === 7);
  // Sans la relation : rien ne change pour les morceaux existants.
  const plain = Object.assign({}, track, { fxTriggers: [Object.assign({}, lowLife, { relations: null })] });
  const fT2 = id => (id === 'dc' ? plain : null);
  const p2 = CP.buildPlan(CP.materialize(events, fT2), { findTrack: fT2, findSfx }).plan;
  check('plan : sans relation, la potion ne coupe rien (LowLife dure jusqu\'à la fin de la capture, 9 s) et aucune boucle', p2.sfxLoops.length === 0 && p2.triggerChanges.filter(c => c.triggerId === 'LL').every(c => c.active || near(c.t, 9)));

  // ---- intensité du ducking par Sfx ----
  check('ducking : défaut 0,7 (30 %), réglage du Sfx pris tel quel, borné à 0,1–1', C.sfxDuckLevel({}) === 0.7 && C.sfxDuckLevel(null) === 0.7 && C.sfxDuckLevel({ duckLevel: 0.4 }) === 0.4 && C.sfxDuckLevel({ duckLevel: 0 }) === 0.1 && C.sfxDuckLevel({ duckLevel: 5 }) === 1);
  const sfxD = { id: 'dk', base: 'https://m/dk/', alternatives: [{ file: 'd.ogg' }], duckMainTrack: true, duckLevel: 0.4 };
  const sfxD0 = { id: 'dk0', base: 'https://m/dk/', alternatives: [{ file: 'd.ogg' }], duckMainTrack: true };
  const fS = id => ({ dk: sfxD, dk0: sfxD0 })[id];
  const pd = CP.buildPlan(CP.materialize([{ t: 0, name: 'track_play', detail: { trackId: 'dc' } }, { t: 1, name: 'stinger_play', detail: { trackId: 'dc', sfxId: 'dk', variationIndex: 0, fileDuration: 1 } }, { t: 3, name: 'stinger_play', detail: { trackId: 'dc', sfxId: 'dk0', variationIndex: 0, fileDuration: 1 } }], findTrack), { findTrack, findSfx: fS }).plan;
  check('plan : chaque baisse porte le niveau de son Sfx (0,4 puis défaut 0,7)', pd.duckHits.length === 2 && pd.duckHits[0].level === 0.4 && pd.duckHits[1].level === 0.7);

  // ---- Événements ou Effets, son joué une fois, bouton masqué (07/12) ----
  const shot = { id: 'S', label: 'Choc', target: { type: 'track' }, fx: {}, visible: true, relations: { playsSfx: ['hb'], hiddenSfx: ['hb', 'potion'] } };
  check('rangée automatique : un son (boucle ou une fois) = événement, sinon effet', C.triggerRowKind(lowLife) === 'event' && C.triggerRowKind(shot) === 'event' && C.triggerRowKind(other) === 'fx');
  check('rangée forcée par showIn', C.triggerRowKind(Object.assign({ showIn: 'fx' }, lowLife)) === 'fx' && C.triggerRowKind(Object.assign({ showIn: 'event' }, other)) === 'event');
  check('bouton masqué seulement pour un Sfx que l\'événement lance', JSON.stringify([...C.eventHiddenSfxIds([shot, lowLife])]) === '["hb"]');
  const shots = C.sfxShotTimes([shot], [{ t: 1, triggerId: 'S', active: true }, { t: 2, triggerId: 'S', active: true }, { t: 3, triggerId: 'S', active: false }, { t: 4, triggerId: 'S', active: true }]);
  check('un départ par activation (1 s et 4 s)', shots.length === 2 && near(shots[0].t, 1) && near(shots[1].t, 4));
  const shotTrack = Object.assign({}, track, { fxTriggers: [shot] });
  const fT3 = id => (id === 'dc' ? shotTrack : null);
  const sfxHbDuck = { hb: Object.assign({ duckMainTrack: true }, sfxs.hb) };
  const p3 = CP.buildPlan(CP.materialize([{ t: 0, name: 'track_play', detail: { trackId: 'dc' } }, { t: 2, name: 'fx_trigger', detail: { trackId: 'dc', triggerId: 'S', active: true } }], fT3), { findTrack: fT3, findSfx: id => sfxHbDuck[id] }).plan;
  check('export : le son joué une fois part à 2 s et baisse la musique', p3.sfxHits.length === 1 && near(p3.sfxHits[0].t, 2) && p3.duckHits.length === 1 && p3.duckHits[0].level === 0.7);

  // ---- retour à la normale calé sur la fin du son qui coupe (08/12) ----
  check('attente = fin audible moins le fondu de sortie, jamais négative', near(C.sfxCutDelaySec({ fadeOutSec: 2 }, 3.2), 1.2) && C.sfxCutDelaySec({ fadeOutSec: 4 }, 3.2) === 0 && C.sfxCutDelaySec({ fadeOutSec: 2 }, undefined) === 0);
  const buf = { numberOfChannels: 1, sampleRate: 100, duration: 8, getChannelData: () => { const d = new Float32Array(800); d.fill(0.5, 0, 321); return d; } };
  check('la fin audible ignore le silence final (3,2 s sur 8 s)', Math.abs(C.sfxAudibleSec(buf) - 3.2) < 0.01);
  const late = CP.buildPlan(CP.materialize([{ t: 0, name: 'track_play', detail: { trackId: 'dc' } }, { t: 2, name: 'fx_trigger', detail: { trackId: 'dc', triggerId: 'LL', active: true } }, { t: 3, name: 'stinger_play', detail: { trackId: 'dc', sfxId: 'potion', variationIndex: 0, fileDuration: 8, audibleSec: 3 } }], findTrack), { findTrack, findSfx }).plan;
  check('export : LowLife s\'arrête à 5 s (3 + 3 - 1 s de fondu), le battement aussi', near(late.triggerChanges.find(c => c.triggerId === 'LL' && !c.active).t, 5) && near(late.sfxLoops[0].stop, 5));

  // ---- éditeur du Backstage ----
  const bs = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-notify.js', 'layerpitch-help.js', 'player.js'] });
  const w = bs.window, doc = w.document, ev = c => w.eval(c);
  const settle = () => new Promise(r => setTimeout(r, 30));
  const data = { library: [{ id: 'dc', title: 'DC', mode: 'vertical', base: 'https://m/dc/', layers: [{ label: 'A', file: 'a.ogg' }], sfxIds: ['hb', 'potion'],
    fxTriggers: [{ id: 'LL', label: 'LowLife', target: { type: 'track' }, fx: {}, visible: true }] }],
    packs: [], collections: [], socials: [], adReels: [], customFonts: [],
    sfxLibrary: [{ id: 'hb', title: 'Heartbeat', rrMode: 'random', duckMainTrack: true, duckLevel: 0.5, alternatives: [{ label: 'a', file: 'a.ogg' }] }, { id: 'potion', title: 'Health Potion', rrMode: 'random', alternatives: [{ label: 'a', file: 'a.ogg' }] }] };
  w.fetchSiteData = async () => JSON.parse(JSON.stringify(data));
  ev("currentUserIsAdmin = true; myFlags = new Proxy({}, { get: () => true }); myEntitlements = new Proxy({}, { get: () => ({ allowed: true, level: 'saved', amount: null }) });");
  await ev('loadData(true)'); await settle();
  ev("fxTriggersSectionOpen.add('c:LL')");
  const rel = () => ev('library[0].fxTriggers[0].relations');
  const boxes = k => [...doc.querySelectorAll('[data-field="fxRelSfx"][data-rel-kind="' + k + '"]')];
  check('éditeur : une ligne par Sfx attaché, avec les deux cases', boxes('loopsSfx').length === 2 && boxes('cutBySfx').length === 2);
  const tick = (el, on) => { el.checked = on; el.dispatchEvent(new w.Event('change', { bubbles: true })); el.dispatchEvent(new w.Event('input', { bubbles: true })); };
  tick(boxes('loopsSfx')[0], true); await settle();
  check('cocher « Joue en boucle » enregistre le Sfx dans les relations', JSON.stringify(rel().loopsSfx) === '["hb"]');
  tick(boxes('cutBySfx')[1], true); await settle();
  check('cocher « Coupé par ce Sfx » enregistre la potion', JSON.stringify(rel().cutBySfx) === '["potion"]');
  check('la sauvegarde garde les deux champs (fxRelationsClean)', JSON.stringify(ev('fxRelationsClean(library[0].fxTriggers[0].relations)')) === '{"loopsSfx":["hb"],"cutBySfx":["potion"]}');
  check('« Masquer le bouton » n\'est possible que pour un son lancé', !boxes('hiddenSfx')[0].disabled && boxes('hiddenSfx')[1].disabled);
  tick(boxes('hiddenSfx')[0], true); await settle();
  tick(boxes('playsSfx')[0], true); await settle();
  check('« Une fois » remplace « en boucle » et garde le bouton masqué', rel().loopsSfx === undefined && JSON.stringify(rel().playsSfx) === '["hb"]' && JSON.stringify(rel().hiddenSfx) === '["hb"]');
  check('la sauvegarde garde les nouveaux champs', /"playsSfx":\["hb"\].*"hiddenSfx":\["hb"\]/.test(JSON.stringify(ev('fxRelationsClean(library[0].fxTriggers[0].relations)'))));
  tick(boxes('playsSfx')[0], false); await settle();
  check('un son qui n\'est plus lancé retrouve son bouton', rel().playsSfx === undefined && rel().hiddenSfx === undefined);
  const select = doc.querySelector('[data-fxt-prop="showIn"]');
  check('menu « Ranger dans » : automatique par défaut', !!select && select.value === '');
  select.value = 'event'; select.dispatchEvent(new w.Event('input', { bubbles: true })); select.dispatchEvent(new w.Event('change', { bubbles: true })); await settle();
  check('le choix forcé est enregistré', ev('library[0].fxTriggers[0].showIn') === 'event');
  tick(boxes('loopsSfx')[0], true); await settle();
  tick(boxes('loopsSfx')[0], false); await settle();
  check('la bibliothèque Sfx charge le niveau de ducking', ev('sfxLibrary[0].duckLevel') === 0.5 && ev('sfxLibrary[1].duckLevel') === null);
  ev("manageSfxSelectedId = 'hb'; sfxSelectedEntry.set('hb', 'behavior'); uiSimpleActive = () => false; renderSfxLibrary()"); await settle();
  const depth = doc.querySelector('[data-sfx-field="duckDepth"]');
  check('fiche Sfx : « Baisse du morceau » affiche 50 % pour un niveau de 0,5', !!depth && depth.value === '50');
  depth.value = '60'; depth.dispatchEvent(new w.Event('input', { bubbles: true })); await settle();
  check('fiche Sfx : 60 % de baisse = niveau 0,4', Math.abs(ev('sfxLibrary[0].duckLevel') - 0.4) < 1e-9);
  depth.value = ''; depth.dispatchEvent(new w.Event('input', { bubbles: true })); await settle();
  check('fiche Sfx : champ vidé = valeur par défaut (niveau vide)', ev('sfxLibrary[0].duckLevel') === null);
  check('décocher retire le Sfx', rel().loopsSfx === undefined);
  ev('currentUserIsAdmin = false; renderLibrary()'); await settle();
  check('non admin : la section n\'apparaît pas', boxes('loopsSfx').length === 0);

  if (failures) { console.log('\n' + failures + ' échec(s)'); process.exit(1); }
  console.log('\nTout est vert.');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
