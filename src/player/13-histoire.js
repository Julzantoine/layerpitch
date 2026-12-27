// ---- Histoire guidée (27/12) : format du bloc d'AdReel et application d'une étape au lecteur ----
// Bloc rangé dans ad_reels.blocks, sans migration :
//   { type:'story', id, trackId, endText, steps:[{ text, button, clicks, actions:[...] }] }
// Actions : { type:'level', index } (couche ou boucle) | { type:'event', eventId, on } | { type:'sfx', sfxId }
//           | { type:'sequence', index } (emplacement d'un morceau séquentiel).
// Fonctions PURES, ou pilotant le lecteur par wrapper.lpControl seulement.
const STORY_MAX_STEPS = 40, STORY_MAX_ACTIONS = 8, STORY_MAX_CLICKS = 10;
function normalizeStoryAction(a) {
  if (!a) return null;
  const index = Math.max(0, Math.round(+a.index) || 0);
  if (a.type === 'level' || a.type === 'sequence') return { type: a.type, index };
  if (a.type === 'event' && a.eventId) return { type: 'event', eventId: String(a.eventId), on: a.on !== false };
  if (a.type === 'sfx' && a.sfxId) return { type: 'sfx', sfxId: String(a.sfxId) };
  return null;
}
function normalizeStoryBlock(block) {
  const b = block || {};
  const str = (v, max) => String(v == null ? '' : v).slice(0, max);
  return Object.assign({}, b, {
    type: 'story',
    trackId: b.trackId ? String(b.trackId) : null,
    endText: str(b.endText, 300),
    steps: (Array.isArray(b.steps) ? b.steps : []).filter(Boolean).slice(0, STORY_MAX_STEPS).map(s => ({
      text: str(s.text, 300),
      button: str(s.button, 60),
      clicks: Math.min(STORY_MAX_CLICKS, Math.max(1, Math.round(+s.clicks) || 1)),
      actions: (Array.isArray(s.actions) ? s.actions : []).map(normalizeStoryAction).filter(Boolean).slice(0, STORY_MAX_ACTIONS)
    }))
  });
}
// Une action sur un élément disparu du morceau (événement ou bruitage supprimé depuis) est ignorée.
function runStoryStep(step, control) {
  if (!control) return;
  ((step && step.actions) || []).forEach(a => {
    if (a.type === 'level') control.setIntensity(a.index);
    else if (a.type === 'event') control.setEvent(a.eventId, a.on !== false);
    else if (a.type === 'sfx') control.playSfx(a.sfxId);
    else if (a.type === 'sequence') control.goToSequence(a.index);
  });
}
