// ---- Histoire guidée (27/12) : format du bloc d'AdReel et application d'une étape au lecteur ----
// Bloc rangé dans ad_reels.blocks, sans migration :
//   { type:'story', id, trackId, endText, steps:[{ text, button, clicks, actions:[...] }] }
// Une étape peut porter une image : { image, imageOriginalName } (et pendingImage, le fichier pas encore envoyé, dans le Backstage).
// Actions : { type:'level', index } (couche ou boucle) | { type:'event', eventId, on } | { type:'sfx', sfxId }
//           | { type:'sequence', index } (emplacement d'un morceau séquentiel)
//           | { type:'section', index } (section d'un hybride à sections ; level, event et sfx portent alors « section »).
// Fonctions PURES, ou pilotant le lecteur par wrapper.lpControl seulement.
const STORY_MAX_STEPS = 40, STORY_MAX_ACTIONS = 8, STORY_MAX_CLICKS = 10;
function normalizeStoryAction(a) {
  if (!a) return null;
  const index = Math.max(0, Math.round(+a.index) || 0);
  const inSection = o => (a.section == null || a.section === '' ? o : Object.assign(o, { section: Math.max(0, Math.round(+a.section) || 0) }));
  if (a.type === 'level') return inSection({ type: 'level', index });
  if (a.type === 'sequence' || a.type === 'section') return { type: a.type, index };
  if (a.type === 'event' && a.eventId) return inSection({ type: 'event', eventId: String(a.eventId), on: a.on !== false });
  if (a.type === 'sfx' && a.sfxId) return inSection({ type: 'sfx', sfxId: String(a.sfxId) });
  return null;
}
function normalizeStoryBlock(block) {
  const b = block || {};
  const str = (v, max) => String(v == null ? '' : v).slice(0, max);
  return Object.assign({}, b, {
    type: 'story',
    trackId: b.trackId ? String(b.trackId) : null,
    endText: str(b.endText, 300),
    steps: (Array.isArray(b.steps) ? b.steps : []).filter(Boolean).slice(0, STORY_MAX_STEPS).map(s => Object.assign(
      s.image ? { image: String(s.image), imageOriginalName: s.imageOriginalName || null } : {},
      s.pendingImage ? { pendingImage: s.pendingImage } : {}, {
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
  // Le changement de section d'abord : les autres actions de l'étape attendent que leur section sonne.
  const actions = ((step && step.actions) || []).slice().sort((x, y) => (y.type === 'section') - (x.type === 'section'));
  actions.forEach(a => {
    const extra = a.section == null ? [] : [a.section];
    if (a.type === 'level') control.setIntensity(a.index, ...extra);
    else if (a.type === 'event') control.setEvent(a.eventId, a.on !== false, ...extra);
    else if (a.type === 'sfx') control.playSfx(a.sfxId, ...extra);
    else if (a.type === 'sequence') control.goToSequence(a.index);
    else if (a.type === 'section' && control.goToSection) control.goToSection(a.index);
  });
}
