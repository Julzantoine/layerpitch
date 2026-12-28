// AdReel proposé par l'assistant (13/12) : contrôle strict de la fiche (moteur partagé), création en brouillon dans le Backstage
// (blocs dans l'ordre, bio/témoignages copiés de l'AdReel principal, images en attente de publication, filigrane, aperçu du lien).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const engine = require('./layerpitch-import-engine.js');

const images = ['I.png', 'autre.webp'];
const full = {
  name: 'Studio Z', lang: 'fr', copyFrom: 'main',
  blocks: [
    { type: 'text', content: 'salut ça va? Voici une musique comme évoqué', align: 'left' },
    { type: 'photo', file: 'I.png', size: 40, align: 'center', caption: 'Pour vous' },
    { type: 'tracks' }, { type: 'bio' }, { type: 'testimonials' },
    { type: 'linkpreview', title: 'For Jim_From Joe', image: 'I.png' },
  ],
  background: { file: 'I.png', opacity: 0.1 },
};
const ok = engine.checkAdreelRecipe(full, images);
assert.deepStrictEqual(ok.errors, []);
assert.deepStrictEqual(engine.adreelImageFiles(ok.adreel), ['I.png']); // la même image citée trois fois ne part qu'une fois
const refused = (raw, names) => { const r = engine.checkAdreelRecipe(raw, names || images); assert.ok(r.errors.length && r.adreel === null, 'devait être refusé : ' + JSON.stringify(raw).slice(0, 90)); };
const withBlocks = blocks => Object.assign({}, full, { blocks });
refused(null); refused([]); refused({}); refused(Object.assign({}, full, { name: '' })); refused(Object.assign({}, full, { couleur: 'rouge' }));
refused(Object.assign({}, full, { copyFrom: 'autre' })); refused(Object.assign({}, full, { lang: 'de' }));
refused(withBlocks([])); refused(withBlocks([{ type: 'text', content: 'x' }])); // pas de bloc morceaux
refused(withBlocks([{ type: 'tracks' }, { type: 'tracks' }])); refused(withBlocks([{ type: 'tracks' }, { type: 'sfx' }]));
refused(withBlocks([{ type: 'tracks' }, { type: 'text' }])); refused(withBlocks([{ type: 'tracks', extra: 1 }]));
refused(withBlocks([{ type: 'tracks' }, { type: 'photo', file: 'absente.png' }])); refused(withBlocks([{ type: 'tracks' }, { type: 'photo', file: '../I.png' }]));
refused(withBlocks([{ type: 'tracks' }, { type: 'photo', file: 'I.png', size: 15 }])); refused(withBlocks([{ type: 'tracks' }, { type: 'photo', file: 'I.png', size: 42 }]));
refused(withBlocks([{ type: 'tracks' }, { type: 'linkpreview' }])); refused(withBlocks([{ type: 'tracks' }, { type: 'linkpreview', title: 'x'.repeat(91) }]));
refused(withBlocks(Array.from({ length: 13 }, () => ({ type: 'text', content: 'x' })).concat([{ type: 'tracks' }])));
refused(Object.assign({}, full, { background: { file: 'absente.png' } })); refused(Object.assign({}, full, { background: { file: 'I.png', opacity: 2 } }));
assert.deepStrictEqual(engine.checkAdreelRecipe({ name: 'A', blocks: [{ type: 'tracks' }, { type: 'bio' }] }, []).errors, []); // sans image ni source : permis
// Accents décomposés (macOS) : même image.
assert.deepStrictEqual(engine.checkAdreelRecipe({ name: 'A', blocks: [{ type: 'tracks' }, { type: 'photo', file: 'été.png'.normalize('NFC') }] }, ['été.png'.normalize('NFD')]).errors, []);

// ---- Création dans le Backstage ----
const eq = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b))); // objets venus d'un autre contexte vm
const src = fs.readFileSync(path.join(__dirname, 'src/backstage/16c-adreel-assistant.js'), 'utf8');
const calls = { info: [], error: [], theme: [], switched: [], newBg: [], tabs: [] };
let confirmAnswer = true, admin = true, linkOpen = true;
const el = { value: '', textContent: '' };
const adReels = [{
  id: 'main', label: 'Principal',
  profile: { title: 'Jules-Antoine', subtitle: 'Compositeur', bio: 'Ma bio', photo: 'moi.jpg', photoOriginalName: 'moi.jpg' },
  testimonials: [{ quote: 'Super', author: 'A' }],
  blocks: [{ id: 'm1', type: 'bio', appearance: { align: 'center' } }, { id: 'm2', type: 'testimonials', elementAppearance: { quote: { color: '#111' } } }],
}];
let storyFlag = true;
const ctx = {
  tr: (k, v) => k + (v ? ' ' + JSON.stringify(v) : ''), slug: s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  get currentUserIsAdmin() { return admin; }, flagOpen: k => (k === 'adreel_story' ? storyFlag : linkOpen), currentLang: () => 'fr', NEW_BG_IMAGE_OPACITY: 0.15,
  DEFAULT_THEME: { bgColor: '#f5f6f8' }, adReels, collapsedBlockIds: new Set(), genId: (() => { let n = 0; return () => 'id' + (++n); })(),
  hasUnsavedEdits: false, trackBackstageEvent: () => {}, recipeFileKey: engine.recipeFileKey, checkAdreelRecipe: engine.checkAdreelRecipe,
  switchAdReel: id => { calls.switched.push(id); }, onNewThemeBgImage: f => calls.newBg.push(f.name),
  handleThemeFieldChange: (k, v) => calls.theme.push([k, v]), openTab: t => calls.tabs.push(t),
  document: { getElementById: () => el },
  window: { LayerPitchNotify: { info: m => calls.info.push(m), error: m => calls.error.push(m), confirm: async (m) => { calls.confirmMsg = m; return confirmAnswer; } } },
};
vm.createContext(ctx); vm.runInContext(src, ctx);
const files = () => [{ name: 'I.png' }, { name: 'autre.webp' }];
const tracks = [{ id: 't1', title: 'Combat' }];

(async () => {
  let id = await ctx.offerAssistantAdreel(full, tracks, files());
  assert.strictEqual(id, 'studio-z');
  const ar = adReels.find(a => a.id === 'studio-z');
  eq([ar.label, ar.lang, ar.allowIndexing, ar.trackIds], ['Studio Z', 'fr', false, ['t1']]);
  eq(ar.blocks.map(b => b.type), ['header', 'text', 'photo', 'tracks', 'bio', 'testimonials', 'linkpreview']);
  assert.strictEqual(ar.blocks[1].content, 'salut ça va? Voici une musique comme évoqué');
  const photo = ar.blocks[2];
  eq([photo.size, photo.align, photo.caption, photo.images[0].pendingFile.name, photo.images[0].file], [40, 'center', 'Pour vous', 'I.png', null]);
  const lp = ar.blocks[6];
  eq([lp.title, lp.description, lp.pendingFile.name, lp.autoFit, lp.fitMode], ['For Jim_From Joe', '', 'I.png', true, 'fill']);
  eq([ar.profile.bio, ar.profile.photo], ['Ma bio', 'moi.jpg']); // copiés de l'AdReel principal
  eq([ar.profile.title, ar.profile.subtitle], ['Jules-Antoine', 'Compositeur']); // en-tête rempli, comme sur ses AdReels
  eq(ar.testimonials, [{ quote: 'Super', author: 'A' }]);
  assert.notStrictEqual(ar.testimonials[0], adReels[0].testimonials[0]); // copie indépendante
  eq(ar.blocks[4].appearance, { align: 'center' });
  eq(ar.blocks[5].elementAppearance, { quote: { color: '#111' } });
  assert.strictEqual(ar.themeBgImagePendingFile.name, 'I.png');
  eq([ar.profile.theme.bgImageOriginalName, ar.profile.theme.bgImageOpacity], ['I.png', 0.1]);
  eq([calls.switched, calls.newBg, calls.theme, calls.tabs], [['studio-z'], ['I.png'], [['bgImageOpacity', 0.1]], ['content']]);
  assert.ok(ctx.hasUnsavedEdits && [...ctx.collapsedBlockIds].length === 7); // brouillon : rien n'est publié tout seul
  assert.ok(/Studio Z/.test(calls.confirmMsg) && /For Jim_From Joe/.test(calls.confirmMsg) && /40 %/.test(calls.confirmMsg), 'le récapitulatif montre les blocs avant la création');

  // Refus du compositeur : rien n'est créé.
  const before = adReels.length; confirmAnswer = false;
  assert.strictEqual(await ctx.offerAssistantAdreel(Object.assign({}, full, { name: 'Autre' }), tracks, files()), null);
  assert.strictEqual(adReels.length, before);
  confirmAnswer = true;
  // Même nom : identifiant suivant, et la confirmation le dit.
  id = await ctx.offerAssistantAdreel(full, tracks, files());
  assert.strictEqual(id, 'studio-z-2'); assert.ok(/adreelAsstTaken/.test(calls.confirmMsg));
  // Pas admin : taille de l'image non appliquée (comme le curseur de l'écran), dit au compositeur. Aperçu du lien fermé : laissé de côté.
  // Vidéo, packs, contact, réseaux : repris de l'AdReel principal, à la place dictée ; absent ou fermé : laissé de côté et dit.
  adReels[0].blocks.push({ id: 'm3', type: 'video', videos: [{ title: 'Trailer', url: 'u', thumbnail: 't.png' }] }, { id: 'm4', type: 'packs', packIds: ['p1'] }, { id: 'm5', type: 'socials', socialIds: ['s1'] });
  ctx.buildBlocksForNewAdReel = src2 => src2.blocks.map(b => Object.assign(JSON.parse(JSON.stringify(b)), { id: ctx.genId() }));
  const extra = { name: 'Complet', copyFrom: 'main', blocks: ['tracks', 'video', 'packs', 'contact', 'socials'].map(type => ({ type })) };
  id = await ctx.offerAssistantAdreel(extra, tracks, []);
  const full2 = adReels.find(a => a.id === id);
  eq(full2.blocks.map(b => b.type), ['header', 'tracks', 'video', 'packs', 'socials']); // pas de « contact » sur le principal
  eq([full2.blocks[2].videos[0].title, full2.blocks[3].packIds], ['Trailer', ['p1']]);
  assert.ok(full2.blocks[2].id !== 'm3' && /adreelAsstBlkMissing_contact/.test(calls.confirmMsg) && /adreelAsstBlkCopied_video/.test(calls.confirmMsg));
  assert.ok(engine.checkAdreelRecipe({ name: 'X', blocks: [{ type: 'tracks' }, { type: 'video' }] }, []).errors.some(x => /copyFrom/.test(x)), 'sans copyFrom : refusé');

  // Mode histoire : des étapes sur le morceau importé ; numéros -> couches, hors du morceau ignoré ; page qui ne le connaît pas : laissé de côté.
  const story = { name: 'Scène', blocks: [{ type: 'tracks' }, { type: 'story', endText: 'Fin', steps: [{ text: 'Grotte', button: 'Avancer', level: 1 }, { text: 'Ennemi', level: 3 }] }] };
  const layered = [{ id: 't9', title: 'Combat', layers: [{}, {}] }];
  id = await ctx.offerAssistantAdreel(story, layered, []);
  assert.ok(!adReels.find(a => a.id === id).blocks.some(b => b.type === 'story') && /adreelAsstNoStory/.test(calls.confirmMsg));
  ctx.window.LayerPlayerCore = { normalizeStoryBlock: x => x };
  id = await ctx.offerAssistantAdreel(Object.assign({}, story, { name: 'Scène 2' }), layered, []);
  const sb2 = adReels.find(a => a.id === id).blocks.find(b => b.type === 'story');
  eq([sb2.trackId, sb2.endText, sb2.steps[0].actions, sb2.steps[1].actions, sb2.steps[0].button, sb2.steps[1].clicks], ['t9', 'Fin', [{ type: 'level', index: 0 }], [], 'Avancer', 1]);
  assert.ok(engine.checkAdreelRecipe({ name: 'X', blocks: [{ type: 'tracks' }, { type: 'story', steps: [{ level: 0 }] }] }, []).errors.length >= 2);

  admin = false; linkOpen = false; calls.info.length = 0;
  id = await ctx.offerAssistantAdreel(Object.assign({}, full, { name: 'Sans droits' }), tracks, files());
  const lim = adReels.find(a => a.id === id);
  assert.strictEqual(lim.blocks[2].size, undefined);
  assert.ok(!lim.blocks.some(b => b.type === 'linkpreview'));
  assert.ok(calls.info.some(m => /adreelAsstPhotoSize/.test(m)) && calls.info.some(m => /adreelAsstNoLinkFlag/.test(m)));
  // Fiche qui ne colle pas aux fichiers reçus : ignorée, dit, rien créé.
  const n = adReels.length; calls.error.length = 0;
  assert.strictEqual(await ctx.offerAssistantAdreel(full, tracks, [{ name: 'autre.webp' }]), null);
  assert.strictEqual(adReels.length, n); assert.ok(calls.error.some(m => /adreelAsstIgnored/.test(m)));
  assert.strictEqual(await ctx.offerAssistantAdreel(full, [], files()), null);
  // Pas d'AdReel principal : bio et témoignages vides, dit.
  adReels.splice(0, 1); calls.info.length = 0;
  id = await ctx.offerAssistantAdreel(Object.assign({}, full, { name: 'Orphelin' }), tracks, files());
  const orph = adReels.find(a => a.id === id);
  eq([orph.profile.bio, orph.testimonials], ['', []]); assert.ok(calls.info.some(m => /adreelAsstNoMain/.test(m)));

  // Tous les textes existent en FR et EN.
  const sb = { window: {} }; vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname, 'layerpitch-i18n.js'), 'utf8'), sb);
  const I = sb.window.LAYERPITCH_I18N;
  const keys = [...new Set([...src.matchAll(/tr\('(adreelAsst\w+)'/g)].map(m => m[1]))];
  const place = Object.keys(I.fr).find(ns => I.fr[ns].importRecipeIntro);
  assert.ok(place && keys.length > 10 && keys.every(k => I.fr[place][k] && I.en[place][k]), 'textes manquants : ' + keys.filter(k => !(I.fr[place][k] && I.en[place][k])).join());
  // Le ramassage : les images restent à part des sons, l'AdReel est proposé AVANT l'effacement des fichiers du serveur.
  const pick = fs.readFileSync(path.join(__dirname, 'src/backstage/16b-imports-en-attente.js'), 'utf8');
  assert.ok(pick.indexOf('offerAssistantAdreel(plan.adreel') > 0 && pick.indexOf('offerAssistantAdreel(plan.adreel') < pick.indexOf("finishPendingImport(id, 'added');\n      },"));
  // L'exemple des guides (FR et EN) est une fiche valable, et le guide décrit toutes les clés.
  for (const lang of ['fr', 'en']) {
    const guide = fs.readFileSync(path.join(__dirname, 'cli/guide.' + lang + '.md'), 'utf8');
    const example = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map(m => JSON.parse(m[1])).find(x => x.blocks);
    assert.deepStrictEqual(engine.checkAdreelRecipe(example, ['I.png']).errors, [], lang);
    ['name', 'lang', 'copyFrom', 'blocks', 'background', 'content', 'title', 'align', 'file', 'size', 'caption', 'description', 'image', 'opacity', 'linkpreview', 'testimonials'].forEach(k => assert.ok(guide.includes('`' + k + '`') || guide.includes('"' + k + '"'), lang + ' : ' + k));
  }
  console.log('test_assistant_adreel : OK');
})().catch(e => { console.error(e); process.exit(1); });
