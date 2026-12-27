// ---- Bloc « Histoire guidée » (27/12) : une phrase et un bouton mènent le visiteur dans UN morceau, puis il joue librement ----
// Format du bloc et commandes du lecteur : src/player/13-histoire.js. Une étape : la phrase s'affiche et ses actions partent ;
// avec « clicks » > 1, c'est chaque appui sur le bouton qui les déclenche (« donnez trois coups d'épée »). Le premier appui
// lance le son (les navigateurs l'exigent). Bloc ignoré si le morceau est absent ou s'il n'y a aucune étape.
const REEL_STORY_TEXTS = {
  fr: { next: 'Continuer', replay: 'Rejouer', free: 'À vous de jouer : utilisez les boutons du lecteur.', loading: 'Chargement du son…' },
  en: { next: 'Continue', replay: 'Replay', free: 'Your turn: use the player’s buttons.', loading: 'Loading the sound…' }
};
function renderStoryBlockItem(container, block, ctx) {
  const core = window.LayerPlayerCore;
  const story = core.normalizeStoryBlock(block);
  const source = story.trackId && ctx.libraryById[story.trackId];
  if (!source || !story.steps.length) return;
  const track = applyTrackOverride(source, (ctx.trackOverrides || {})[source.id]);
  const txt = key => (REEL_STORY_TEXTS[pageLang] || REEL_STORY_TEXTS.fr)[key];

  const el = document.createElement('div');
  el.className = 'block reel-story';
  el.innerHTML = `<div class="reel-story-card">
      <img class="reel-story-image" alt="" hidden>
      <p class="reel-story-text" aria-live="polite"></p>
      <div class="reel-story-foot">
        <button type="button" class="reel-story-btn"></button>
        <span class="reel-story-dots" aria-hidden="true">${story.steps.map(() => '<i></i>').join('')}</span>
      </div>
    </div>
    <div class="reel-story-player"></div>`;
  const imageEl = el.querySelector('.reel-story-image');
  story.steps.forEach(s => { if (s.image) new Image().src = resolveImageUrl(s.image); }); // chargées d'avance : pas de trou au changement d'étape
  const textEl = el.querySelector('.reel-story-text'), btn = el.querySelector('.reel-story-btn');
  const host = el.querySelector('.reel-story-player'), dots = [...el.querySelectorAll('.reel-story-dots i')];
  const row = core.buildTrackRow(track, (ctx.packsByTrackId || {})[track.id] || [], ctx.noAiCertifiedGlobal);
  host.appendChild(row);
  container.appendChild(el);
  core.initTrackPlayer(track, row, null, { playKey: track.id + '~story' });
  const control = row.lpControl;
  if (!control) { el.remove(); return; } // mode de lecture inconnu : pas d'histoire sans lecteur pilotable

  let index = 0, hits = 0, free = false, started = false, busy = false, applying = false;
  // Pendant l'histoire, le lecteur se regarde : seuls lecture / pause et stop restent au visiteur (pour couper le son).
  // Les clics lancés par l'histoire elle-même (les Sfx passent par leur bouton) sont laissés passer.
  const block_ = e => {
    if (free || applying || e.key === 'Tab' || (e.target.dataset && e.target.dataset.lpProgram) || (e.target.closest && e.target.closest('.play-btn, .stop-btn'))) return;
    e.preventDefault(); e.stopPropagation();
  };
  ['click', 'keydown', 'pointerdown', 'mousedown', 'touchstart'].forEach(type => host.addEventListener(type, block_, true));

  function apply() {
    applying = true;
    try { core.runStoryStep(story.steps[index], control); } finally { applying = false; }
  }
  function show() {
    const step = story.steps[index];
    el.classList.toggle('is-locked', !free);
    if (step.image) imageEl.src = resolveImageUrl(step.image);
    imageEl.hidden = !step.image;
    textEl.textContent = free ? (story.endText || txt('free')) : step.text;
    const label = free ? txt('replay') : (step.button || txt('next'));
    btn.textContent = !free && step.clicks > 1 ? `${label} (${step.clicks - hits})` : label;
    dots.forEach((d, i) => d.classList.toggle('on', free || i < index));
  }
  // Le morceau démarre (ou redémarre si le visiteur l'a arrêté), puis la suite s'exécute ; abandon après 2 minutes.
  function whenPlaying(then) {
    if (control.isPlaying()) { then(); return; }
    control.start(1);
    if (control.isPlaying()) { then(); return; }
    busy = true; btn.disabled = true; btn.textContent = txt('loading');
    let waited = 0;
    const timer = setInterval(() => {
      waited += 100;
      const playing = control.isPlaying();
      if (!playing && waited < 120000) return;
      clearInterval(timer);
      busy = false; btn.disabled = false;
      if (playing) then(); else show();
    }, 100);
  }
  function arrive() {
    hits = 0;
    if (story.steps[index].clicks === 1) apply();
    show();
  }
  function advance() {
    if (index === story.steps.length - 1) { free = true; show(); return; }
    index++;
    arrive();
  }
  function restart() {
    if (control.reset) control.reset(); else control.stop(); // reset : retour au début, pas une simple pause (hybride : stop suffit)
    control.setIntensity(control.layerAuto('explore'));
    control.eventList().forEach(ev => { if (control.isEventActive(ev.id)) control.setEvent(ev.id, false); });
    index = 0; hits = 0; free = false; started = false;
    show();
  }
  btn.addEventListener('click', () => {
    if (busy) return;
    if (free) { restart(); return; }
    whenPlaying(() => {
      const step = story.steps[index];
      if (!started) {
        started = true;
        // La première phrase était déjà à l'écran sans son : si elle a des actions, ce premier appui les joue et on y reste.
        if (step.clicks === 1 && step.actions.length) { arrive(); return; }
      }
      if (step.clicks > 1) {
        apply();
        if (++hits < step.clicks) { show(); return; }
      }
      advance();
    });
  });
  show();
  // « Tester l'histoire » (Backstage) : ?story=<id du bloc> amène la page sur ce bloc, une fois les blocs suivants posés.
  if (new URLSearchParams(location.search).get('story') === String(story.id)) setTimeout(() => el.scrollIntoView({ block: 'start' }), 300);
}
