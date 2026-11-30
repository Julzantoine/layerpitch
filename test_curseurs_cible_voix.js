// Liaisons de curseur : le choix d'une voix précise n'est proposé qu'à l'admin (27/11).
const fs = require('fs');
const assert = require('assert');
const src = fs.readFileSync(__dirname + '/src/backstage/14e-editeurs-effets-triggers-curseurs.js', 'utf8');
const start = src.indexOf('function fxSlidersEditorHtml(');
const end = src.indexOf('// Interaction de l\'éditeur de courbe', start);
assert(start >= 0 && end > start, 'fxSlidersEditorHtml introuvable');
function render(isAdmin, target) {
  const build = new Function('currentUserIsAdmin', 'fxOpen', 'tr', 'window', 'sfxLibrary', 'escapeAttr',
    'fxTriggerTargetChoices', 'fxTriggerTargetToValue', 'fxSliderParamKey', 'fxCurveEditorHtml',
    src.slice(start, end) + '; return fxSlidersEditorHtml;');
  const fn = build(isAdmin, () => true, k => k,
    { LayerPlayerCore: { FX_SLIDER_PARAMS: { 'volume.db': {} }, fxStructureZones: () => [] } }, [], v => String(v == null ? '' : v),
    () => [{ value: 'pool:0:1', label: '01 / Jour' }, { value: 'pool:0:2', label: '01 / Nuit' }],
    t => (t.type === 'track' ? 'track' : 'pool:' + t.si + ':' + t.pi), k => k, () => '');
  return fn({ fxSliders: [{ id: 's', label: '', bindings: [{ target, param: 'volume.db', from: 0, to: -60 }], thresholds: [] }] }, 0);
}
const admin = render(true, { type: 'track' });
assert(admin.includes('value="pool:0:1"') && admin.includes('value="pool:0:2"'), 'admin : les voix sont proposées');
const other = render(false, { type: 'track' });
assert(!other.includes('value="pool:0:1"'), 'non-admin : pas de voix précise');
const saved = render(false, { type: 'pool', si: 0, pi: 1 });
assert(saved.includes('value="pool:0:1" selected'), 'une cible déjà enregistrée reste affichée');
console.log('OK test_curseurs_cible_voix');
