// Annuler la dernière suppression / le dernier déplacement (Backstage) : bulle + Cmd/Ctrl+Z, une seule annulation, coupée à la publication.
const fs = require('fs');
const vm = require('vm');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const read = f => fs.readFileSync(__dirname + '/' + f, 'utf-8');
function makeEnv(flagOn) {
  const body = []; const listeners = {}; const timers = []; const notes = [];
  const mkEl = () => { const el = { children: [], attrs: {}, listeners: {}, className: '', textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { this.listeners[t] = f; },
    append(...c) { this.children.push(...c); }, remove() { const i = body.indexOf(this); if (i >= 0) body.splice(i, 1); } }; return el; };
  const ctx = {
    console, document: { createElement: mkEl, body: { appendChild: el => body.push(el) }, addEventListener: (t, f) => { listeners[t] = f; } },
    flagOpen: k => flagOn && k === 'alt_drag_delete', tr: (k, v) => k + (v && v.name ? ':' + v.name : ''), hasUnsavedEdits: false,
    window: { LayerPitchNotify: { info: m => notes.push('info:' + m), error: m => notes.push('error:' + m) } },
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null; },
  };
  vm.createContext(ctx);
  vm.runInContext(read('src/backstage/25a-annuler-derniere-action.js') + '\nthis.__api = { undoRegister, undoClear, undoRun, undoCaptureRefs, undoRestoreRefs, state: () => undoPending };', ctx);
  return { ctx, api: ctx.__api, body, listeners, timers, notes };
}
const key = (extra, target) => Object.assign({ key: 'z', metaKey: true, shiftKey: false, altKey: false, defaultPrevented: false, target: target || { closest: () => null }, preventDefault() { this.prevented = true; } }, extra);

let e = makeEnv(false);
e.api.undoRegister({ label: 'x', kind: 'delete', undo() {} });
check('sans feu vert : aucune bulle, rien à annuler', e.body.length === 0 && !e.api.state());

e = makeEnv(true);
let undone = 0;
e.api.undoRegister({ label: 'Morceau A', kind: 'delete', undo() { undone++; } });
check('bulle affichée avec « Annuler »', e.body.length === 1 && e.body[0].children[1].textContent === 'undoBtn' && e.body[0].children[0].textContent === 'undoBubbleDeleted:Morceau A');
e.listeners.keydown(key({}, { closest: () => ({}) }));
check('Cmd+Z dans un champ de texte : ignoré (annulation native)', undone === 0 && !!e.api.state());
e.listeners.keydown(key({ metaKey: false, ctrlKey: false }));
check('Z sans Cmd/Ctrl : ignoré', undone === 0);
e.listeners.keydown(key({ shiftKey: true }));
check('Cmd+Maj+Z : ignoré', undone === 0);
const ev = key({});
e.listeners.keydown(ev);
check('Cmd+Z hors champ : annule, bloque l\'événement, bulle retirée', undone === 1 && ev.prevented && e.body.length === 0 && !e.api.state());
check('annulé -> modifications non publiées + message', e.ctx.hasUnsavedEdits === true && e.notes[0] === 'info:undoDone');
e.listeners.keydown(key({}));
check('2e Cmd+Z : rien (pas de pile)', undone === 1);

e = makeEnv(true);
e.api.undoRegister({ label: 'A', kind: 'delete', undo() { undone += 10; } });
e.api.undoRegister({ label: 'B', kind: 'move', undo() { undone += 100; } });
check('une seule annulation : la plus récente remplace l\'ancienne', e.body.length === 1 && e.body[0].children[0].textContent === 'undoBubbleMoved:B');
e.body[0].children[1].listeners.click();
check('clic sur « Annuler » annule la dernière action seulement', undone === 101);
e = makeEnv(true);
e.api.undoRegister({ label: 'A', kind: 'delete', undo() { undone += 1000; } });
e.api.undoClear();
e.listeners.keydown(key({ ctrlKey: true, metaKey: false }));
check('après undoClear (publication / rechargement) : plus d\'annulation, bulle retirée', undone === 101 && e.body.length === 0);
e = makeEnv(true);
e.api.undoRegister({ label: 'A', kind: 'delete', undo() { undone += 1000; } });
e.timers[e.timers.length - 1].f();
check('la bulle disparaît seule après quelques secondes (10 s)', e.timers[e.timers.length - 1].ms === 10000 && e.body.length === 0 && !e.api.state());
e = makeEnv(true);
e.api.undoRegister({ label: 'A', kind: 'delete', undo() { return false; } });
e.api.undoRun();
check('élément ne pouvant plus être remis : erreur claire, pas de modification marquée', e.notes[0] === 'error:undoImpossible' && e.ctx.hasUnsavedEdits === false);

e = makeEnv(true);
e.ctx.document.getElementById = id => ({ disabled: true });
e.api.undoRegister({ label: 'A', kind: 'delete', undo() {} });
check('publication en cours : rien d\'annulable, pas de bulle', e.body.length === 0 && !e.api.state());
check('coupée à la fin de publication, au changement d\'AdReel ; bloc unique protégé', /finally \{\n\s*undoClear\(\)/.test(read('src/backstage/42-publication.js')) && /function switchAdReel\(newId\) \{\n\s*undoClear\(\)/.test(read('src/backstage/15-selecteur-de-morceaux.js')) && read('src/backstage/24-ordre-des-cartes.js').includes('bloc unique déjà recréé'));

// Remise des références (morceau supprimé d'un AdReel, d'un pack, d'une section hybride) à leur place exacte.
e = makeEnv(true);
const ar = ['t1', 't2', 't3'], pk = ['t2', 't9'], sec = [{ trackId: 't1' }, { trackId: 't2' }];
const refs = [].concat(e.api.undoCaptureRefs(ar, id => id === 't2'), e.api.undoCaptureRefs(pk, id => id === 't2'), e.api.undoCaptureRefs(sec, s => s.trackId === 't2'));
ar.splice(1, 1); pk.splice(0, 1); sec.splice(1, 1);
e.api.undoRestoreRefs(refs);
check('références remises à leur place exacte', ar.join() === 't1,t2,t3' && pk.join() === 't2,t9' && sec.length === 2 && sec[1].trackId === 't2');
e.api.undoRestoreRefs(refs);
check('remise idempotente (pas de doublon)', ar.length === 3 && pk.length === 2 && sec.length === 2);

// Branchements dans le Backstage.
const hooks = { 'src/backstage/20b-actions-bibliotheque-morceaux.js': 'undoRegister', 'src/backstage/20a-actions-bibliotheque-sfx.js': 'undoRegister', 'src/backstage/30-packs.js': 'restoreRemovedPack(removedId)',
  'src/backstage/31-collections.js': 'undoRegister', 'src/backstage/15-selecteur-de-morceaux.js': 'undoRegister', 'src/backstage/24-ordre-des-cartes.js': 'undoRegister', 'src/backstage/25-glisser-deposer-des-blocs.js': 'undoRegisterBlockMove(moved, fromIdx)' };
Object.keys(hooks).forEach(f => check('annulation branchée : ' + f.split('/').pop(), read(f).includes(hooks[f])));
check('déplacement de bloc : les 2 chemins de dépôt', (read('src/backstage/25-glisser-deposer-des-blocs.js').match(/undoRegisterBlockMove\(moved, fromIdx\);/g) || []).length === 2);
check('coupée au démarrage de la publication', /trackBackstageEvent\('publish_click', \{\}\);\n\s*undoClear\(\);/.test(read('src/backstage/42-publication.js')));
check('coupée au rechargement des données et à la reprise de brouillon', /async function loadData\(silent\) \{\n\s*undoClear\(\);/.test(read('src/backstage/38-chargement.js')) && /function applyDraftState\(d\) \{\n\s*undoClear\(\);/.test(read('src/backstage/39-brouillon-automatique.js')));
const i18n = read('layerpitch-i18n.js');
check('textes FR et EN', (i18n.match(/^\s*undoBtn:/gm) || []).length === 2 && (i18n.match(/^\s*undoImpossible:/gm) || []).length === 2);
process.exit(failures ? 1 : 0);
