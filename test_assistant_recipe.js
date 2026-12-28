// Fiche de réglages dictée à l'assistant (28/11) : contrôle strict (moteur partagé) et application à un morceau à couches additives.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const engine = require('./layerpitch-import-engine.js');

const files = ['calme.wav', 'tension.wav', 'combat.wav'];
const full = {
  layers: [{ file: 'calme.wav', name: 'Calme' }, { file: 'tension.wav' }, { file: 'combat.wav', name: 'Combat' }],
  control: 'slider', sliderLabel: 'Danger', sliderPoints: [30, 70], sliderStart: 0,
  loopEngine: 'quantized', bpm: 120, beatsPerBar: 3, introBars: 2, loopEndBar: 18, loopCount: 3,
  normalizeVolume: true, description: 'Un combat', tags: ['combat', 'orchestre'], note: 'RTPC Danger',
};
const ok = engine.checkRecipe('vertical', full, files);
assert.deepStrictEqual(ok.errors, []);
assert.deepStrictEqual(ok.recipe.sliderPoints, [30, 70]);
const refused = (raw, mode, names) => {
  const r = engine.checkRecipe(mode || 'vertical', raw, names || files);
  assert.ok(r.errors.length && r.recipe === null, 'devait être refusé : ' + JSON.stringify(raw));
};
refused(null); refused([]); refused({ bpm: 120 }, 'autre');
refused({ reverb: 'hall' }); refused({ layers: [{ file: 'calme.wav' }] }); refused({ layers: [{ file: '../x.wav' }] });
refused({ layers: [{ file: 'calme.wav' }, { file: 'calme.wav' }, { file: 'combat.wav' }] });
refused({ control: 'knob' }); refused({ control: 'slider' }, 'vertical', ['seul.wav']);
refused({ sliderLabel: 'x' }); refused({ control: 'slider', sliderPoints: [70, 30] }); refused({ control: 'slider', sliderPoints: [50] });
refused({ bpm: '120' }); refused({ loopEndBar: 16 }); refused({ bpm: 120, loopCount: 3 }); refused({ bpm: 120, introBars: 16, loopEndBar: 16 });
refused({ loopCount: 4, bpm: 120, loopEndBar: 8 }); refused({ tags: ['a,b'] }); refused({ description: 'x'.repeat(1001) });
refused({ loopEngine: 'fade' }); refused({ loopEngine: 'quantized' }); refused({ loopEngine: 'simple', bpm: 120, loopEndBar: 8 });
refused({ loopEngine: 'simple', loopCount: 2 });
for (const raw of [{ loopEngine: 'simple' }, { loopEngine: 'quantized', bpm: 90, loopCount: 2 }, { bpm: 90, loopEndBar: 8 }]) assert.deepStrictEqual(engine.checkRecipe('vertical', raw, files).errors, []);
// Accents décomposés (macOS) : même fichier.
assert.deepStrictEqual(engine.checkRecipe('vertical', { layers: [{ file: 'été.wav'.normalize('NFC') }] }, ['été.wav'.normalize('NFD')]).errors, []);

// Application dans le Backstage.
const src = fs.readFileSync(path.join(__dirname, 'src/backstage/16a-import-de-dossier.js'), 'utf8');
const fns = src.slice(src.indexOf('function applyVerticalRecipe'), src.indexOf('// Vertical : une couche par fichier.'));
let open = true; const notes = []; let n = 0;
const ctx = {
  recipeFileKey: engine.recipeFileKey, fxOpen: () => open, genId: () => 'id' + (++n), tr: k => k, escapeHtml: s => String(s).replace(/</g, '&lt;'),
  window: { LayerPitchNotify: { error: m => notes.push(m), info: m => notes.push(m) } },
};
vm.createContext(ctx); vm.runInContext(fns, ctx);
const track = () => ({ layers: files.map(f => ({ label: f })), loopable: false, normalizeVolume: false, description: '' });
const chosen = files.map(name => ({ name }));
const t = track();
ctx.applyVerticalRecipe(t, chosen, ok.recipe);
const got = JSON.parse(JSON.stringify(t));
assert.deepStrictEqual(got.layers.map(l => l.label), ['Calme', 'tension.wav', 'Combat']);
assert.deepStrictEqual([got.bpm, got.beatsPerBar, got.loopEngine, got.loopInBeat, got.loopOutBeat, got.maxLoops], [120, 3, 'quantized', 6, 54, 3]);
assert.deepStrictEqual([got.normalizeVolume, got.description, got.tags, got.implementationNote], [true, 'Un combat', 'combat, orchestre', 'RTPC Danger']);
const s = got.fxSliders[0];
assert.deepStrictEqual([s.label, s.visible, s.defaultValue, s.smoothSec, s.intensity.bounds], ['Danger', true, 0, 0.15, [0.3, 0.7]]);
// Une couche écartée dans la fenêtre : découpage égal.
const t2 = { layers: [{ label: 'a' }, { label: 'b' }] };
ctx.applyVerticalRecipe(t2, chosen.slice(0, 2), ok.recipe);
assert.strictEqual(t2.fxSliders[0].intensity.bounds.length, 0);
// Les deux moteurs de bouclage.
const t4 = track(); ctx.applyVerticalRecipe(t4, chosen, { loopEngine: 'simple', bpm: 90 });
assert.deepStrictEqual([t4.loopEngine, t4.loopOutBeat], ['simple', undefined]);
const t5 = track(); ctx.applyVerticalRecipe(t5, chosen, { loopEngine: 'quantized', bpm: 90, loopCount: 2 });
assert.deepStrictEqual([t5.loopEngine, t5.loopOutBeat, t5.maxLoops], ['quantized', undefined, 2]); // pas de fin dictée : fin du fichier
// Curseurs fermés pour ce compte : boutons, et on le dit.
open = false;
const t3 = track(); ctx.applyVerticalRecipe(t3, chosen, ok.recipe);
assert.ok(!t3.fxSliders && notes.includes('importRecipeSliderClosed'));
// Résumé affiché avant création : échappé.
assert.ok(!ctx.recipeSummaryHtml({ tags: ['<img>'] }).includes('<img>'));
assert.strictEqual(ctx.recipeSummaryHtml({}), '');

// Embranchement : mêmes règles de contrôle strict, puis application aux boucles retrouvées par leur fichier.
const ef = ['explo.wav', 'combat.wav', 'transition combat.wav', 'fuite.wav'];
const emb = { bpm: 100, loops: [
  { file: 'explo.wav', name: 'Exploration' },
  { file: 'combat.wav', transition: 'transition combat.wav', switch: 'bar', cut: 'hard', autoReturn: { after: 8, unit: 'bars' } },
  { file: 'fuite.wav', detour: true, detourMode: 'loop', bars: 4 },
] };
const eok = engine.checkRecipe('embranchement-vertical', emb, ef);
assert.deepStrictEqual(eok.errors, []);
const badLoops = loops => refused({ loops }, 'embranchement-vertical', ef);
badLoops([{ file: 'explo.wav' }]); // pas tous les fichiers
const three = x => [{ file: 'explo.wav' }, Object.assign({ file: 'combat.wav', transition: 'transition combat.wav' }, x), { file: 'fuite.wav' }];
badLoops(three({ switch: 'now' })); badLoops(three({ cut: 'x' })); badLoops(three({ detourMode: 'loop' })); badLoops(three({ detour: true, autoReturn: { after: 2, unit: 'bars' } }));
badLoops(three({ autoReturn: { after: 0, unit: 'bars' } })); badLoops(three({ transition: 'fuite.wav' })); badLoops(three({ volume: 1 }));
badLoops(three({ initial: true, detour: true }));
refused({ control: 'slider' }, 'embranchement-vertical', ef); refused({ loops: [] }, 'vertical');
vm.runInContext(src.slice(src.indexOf('function applyEmbranchementRecipe'), src.indexOf('function importFolderAsEmbranchement')), ctx);
const et = { loops: ['explo.wav', 'combat.wav', 'fuite.wav'].map((f, i) => ({ label: f, bars: 8, isInitial: i === 0, switchQuantize: 'immediate', cutStyle: 'fade', isDetour: false, autoReturnEnabled: false })) };
ctx.applyEmbranchementRecipe(et, ['explo.wav', 'combat.wav', 'fuite.wav'].map(name => ({ name })), eok.recipe);
const l = JSON.parse(JSON.stringify(et.loops));
assert.deepStrictEqual([et.bpm, l[0].label, l[1].switchQuantize, l[1].cutStyle, l[1].autoReturnEnabled, l[1].autoReturnValue, l[1].autoReturnUnit], [100, 'Exploration', 'bar', 'hard', true, 8, 'bars']);
assert.deepStrictEqual([l[2].isDetour, l[2].detourMode, l[2].bars], [true, 'loop', 4]);
for (const lang of ['fr', 'en']) {
  const guide = fs.readFileSync(path.join(__dirname, 'cli/guide.' + lang + '.md'), 'utf8');
  ['loops', 'transition', 'initial', 'switch', 'cut', 'detour', 'detourMode', 'autoReturn'].forEach(k => assert.ok(guide.includes('`' + k + '`'), lang + ' : ' + k));
}

// Séquentiel et tirage au sort : groupes, intro et outro, puis application.
const gf = ['intro.wav', 'a1.wav', 'a2.wav', 'b.wav', 'fin.wav'];
const seqRaw = { bpm: 100, intro: 'intro.wav', outro: 'fin.wav', slots: [{ name: 'Couplet', files: ['a1.wav', 'a2.wav'], noRepeat: false }, { name: 'Refrain', files: ['b.wav'], cut: 'hard', bpm: 90 }] };
const sok = engine.checkRecipe('sequential', seqRaw, gf);
assert.deepStrictEqual(sok.errors, []);
const pok = engine.checkRecipe('vertical-random', { bpm: 80, introBars: 2, loopEndBar: 10, intro: 'intro.wav', pools: [{ name: 'A', files: ['a1.wav', 'a2.wav', 'fin.wav'], silent: true }, { name: 'B', files: ['b.wav'] }] }, gf);
assert.deepStrictEqual(pok.errors, []);
const badSeq = x => refused(Object.assign({}, seqRaw, x), 'sequential', gf);
badSeq({ slots: [] }); badSeq({ intro: 'x.wav' }); badSeq({ outro: 'intro.wav' }); badSeq({ slots: [{ name: 'S', files: ['a1.wav'] }] });
badSeq({ slots: [{ files: ['a1.wav', 'a2.wav', 'b.wav'] }] }); badSeq({ slots: [{ name: 'S', files: ['a1.wav', 'a2.wav', 'b.wav'], silent: true }] });
badSeq({ slots: [{ name: 'S', files: ['a1.wav', 'a2.wav', 'b.wav'], cut: 'x' }] }); refused({ pools: [] }, 'sequential', gf);
vm.runInContext(src.slice(src.indexOf('function recipeGroupsGuess'), src.indexOf('function importFolderAsVerticalRandom')), ctx);
const gfiles = gf.map(name => ({ name }));
const guess = ctx.recipeGroupsGuess(gfiles, sok.recipe.slots, sok.recipe);
assert.deepStrictEqual([guess.intro.name, guess.outro.name, guess.groups.map(g => g.label + ':' + g.files.length).join()], ['intro.wav', 'fin.wav', 'Couplet:2,Refrain:1']);
const st = { segmentSlots: [{ avoidImmediateRepeat: true }, { avoidImmediateRepeat: true }] };
ctx.applySequentialRecipe(st, [{ files: [{ name: 'a2.wav' }] }, { files: [{ name: 'b.wav' }] }], sok.recipe);
assert.deepStrictEqual([st.bpm, st.segmentSlots[0].avoidImmediateRepeat, st.segmentSlots[1].cutStyle, st.segmentSlots[1].bpm], [100, false, 'hard', 90]);
const sec = { beatsPerBar: 4 };
ctx.applyRandomRecipe({}, sec, pok.recipe);
assert.deepStrictEqual([sec.bpm, sec.loopInBeat, sec.loopOutBeat], [80, 8, 40]);
for (const lang of ['fr', 'en']) {
  const guide = fs.readFileSync(path.join(__dirname, 'cli/guide.' + lang + '.md'), 'utf8');
  ['slots', 'pools', 'intro', 'outro', 'noRepeat', 'silent', 'files'].forEach(k => assert.ok(guide.includes('`' + k + '`'), lang + ' : ' + k));
}

// Statique et couches libres.
const one = ['theme.wav'];
const st1 = engine.checkRecipe('static', { loop: true, loopEngine: 'quantized', bpm: 90, loopEndBar: 8, loopCount: 2 }, one);
assert.deepStrictEqual(st1.errors, []);
refused({ loopEngine: 'simple' }, 'static', one); refused({ loop: false, loopCount: 2 }, 'static', one); refused({ loop: 'yes' }, 'static', one); refused({ layers: [] }, 'static', one);
assert.deepStrictEqual(engine.checkRecipe('static', { loop: true }, one).errors, []);
const free = { freeLayers: true, pools: [{ name: 'A', files: gf }] };
assert.deepStrictEqual(engine.checkRecipe('vertical-random', free, gf).errors, []);
refused(Object.assign({ bpm: 90 }, free), 'vertical-random', gf); refused(Object.assign({}, free, { slots: [] }), 'vertical-random', gf);
ctx.currentUserIsAdmin = true; const s1 = {}; ctx.applyRandomRecipe({}, s1, { freeLayers: true }); assert.strictEqual(s1.freeLayers, true);
ctx.currentUserIsAdmin = false; const s2 = {}; ctx.applyRandomRecipe({}, s2, { freeLayers: true }); assert.ok(!s2.freeLayers && notes.length);
ctx.window.LayerPitchNotify.info = m => notes.push(m);
for (const lang of ['fr', 'en']) {
  const guide = fs.readFileSync(path.join(__dirname, 'cli/guide.' + lang + '.md'), 'utf8');
  ['loop', 'freeLayers'].forEach(k => assert.ok(guide.includes('`' + k + '`'), lang + ' : ' + k));
}

// Les clés du moteur sont toutes décrites dans les deux guides.
for (const lang of ['fr', 'en']) {
  const guide = fs.readFileSync(path.join(__dirname, 'cli/guide.' + lang + '.md'), 'utf8');
  ['layers', 'control', 'sliderLabel', 'sliderPoints', 'sliderStart', 'loopEngine', 'bpm', 'beatsPerBar', 'introBars', 'loopEndBar', 'loopCount', 'normalizeVolume', 'description', 'tags', 'note']
    .forEach(k => assert.ok(guide.includes('`' + k + '`'), lang + ' : ' + k));
  const example = JSON.parse(guide.match(/```json\n([\s\S]*?)```/)[1]);
  assert.deepStrictEqual(engine.checkRecipe('vertical', example, example.layers.map(l => l.file)).errors, []);
}
console.log('test_assistant_recipe : OK');
