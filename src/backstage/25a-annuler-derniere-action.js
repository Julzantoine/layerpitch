/* ---------------- Annuler la dernière suppression / le dernier déplacement (9/12, feu vert 'alt_drag_delete') ----------------
 * Une SEULE annulation (pas de pile d'historique). Une bulle « Annuler » reste quelques secondes ; Cmd/Ctrl+Z fait la même chose
 * tant que la bulle est là, hors d'un champ de texte (dans un champ, l'annulation du navigateur reste intacte).
 * Pourquoi c'est sans risque pour les données : dans le Backstage, supprimer retire seulement l'élément de la mémoire de la page ;
 * la base (Supabase) et les fichiers R2 ne sont touchés qu'à « Publier » (deleteRemovedCatalogItems, pendingR2Deletes). Annuler =
 * remettre l'élément en place dans la page, jamais recréer quoi que ce soit en base. L'annulation est donc coupée dès qu'une
 * publication démarre ou que les données sont rechargées (undoClear) : après, la base a vraiment effacé.
 * Chaque suppression appelle undoRegister({ label, kind, undo }) ; undo() renvoie false si l'élément ne peut plus être remis. */
const UNDO_BUBBLE_MS = 10000;
let undoPending = null;      // { label, kind, undo } : la dernière action annulable
let undoBubbleEl = null;
let undoBubbleTimer = null;
function undoCaptureRefs(list, match) {
  // Positions des éléments d'une liste qui répondent à `match` (références retirées d'une liste quand un morceau/Sfx est supprimé).
  const out = [];
  if (Array.isArray(list)) list.forEach((item, index) => { if (match(item)) out.push({ list, index, item }); });
  return out;
}
function undoRestoreRefs(refs) {
  refs.forEach(r => { if (!r.list.includes(r.item)) r.list.splice(Math.min(r.index, r.list.length), 0, r.item); });
}
function undoHideBubble() {
  clearTimeout(undoBubbleTimer); undoBubbleTimer = null;
  if (undoBubbleEl) { undoBubbleEl.remove(); undoBubbleEl = null; }
}
function undoClear() { undoPending = null; undoHideBubble(); }
function undoRegister(action) {
  if (!flagOpen('alt_drag_delete')) return; // admin seulement d'ici le feu vert
  const pub = document.getElementById && document.getElementById('btnPublish');
  if (pub && pub.disabled) return; // publication en cours : la base peut effacer à tout moment, rien n'est annulable
  undoPending = action;
  undoHideBubble();
  const el = document.createElement('div');
  el.className = 'lp-undo-bubble';
  el.setAttribute('role', 'status');
  const msg = document.createElement('span');
  msg.textContent = tr(action.kind === 'move' ? 'undoBubbleMoved' : 'undoBubbleDeleted', { name: action.label });
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lp-undo-btn';
  btn.textContent = tr('undoBtn');
  btn.addEventListener('click', () => undoRun());
  el.append(msg, btn);
  document.body.appendChild(el);
  undoBubbleEl = el;
  undoBubbleTimer = setTimeout(undoClear, UNDO_BUBBLE_MS);
}
function undoRun() {
  const a = undoPending;
  if (!a) return false;
  undoClear();
  let ok = false;
  try { ok = a.undo() !== false; } catch (err) { console.warn('annulation impossible :', err); }
  if (ok) { hasUnsavedEdits = true; window.LayerPitchNotify.info(tr('undoDone')); }
  else window.LayerPitchNotify.error(tr('undoImpossible'));
  return ok;
}
document.addEventListener('keydown', e => {
  if (!undoPending || e.defaultPrevented) return;
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'z') return;
  const t = e.target;
  if (t && t.closest && t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return; // annulation native du champ
  e.preventDefault();
  undoRun();
});
