/* ---------------- Barre latérale : épingler les entrées les plus utilisées (07/12, feu vert « nav_pins ») ----------------
 * Nouvelle barre seulement. Une punaise apparaît au survol d'une entrée des sections (toujours visible sur téléphone) : un clic la
 * fait monter dans « Épinglés », juste sous Accueil ; un second la remet à sa place. L'entrée est DÉPLACÉE (jamais copiée) : mêmes
 * id, mêmes écouteurs, mêmes conditions d'affichage. 5 épingles au plus. Réglage du compte : prefs.menu_pinned (clés data-tab ou id),
 * dans l'ordre où la personne a épinglé. Admin seulement jusqu'au feu vert. */
var NAV_PIN_MAX = 5;
var NAV_PIN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 15v5"/></svg>';
var navPinsWired = false, navPinFullTimer = 0;

function navPinsOpen() { return !isTutoMode() && flagOpen('nav_pins'); }
function navPinKey(el) { return el.dataset.tab || el.id; }
function navPinned() {
  const list = typeof homePrefs !== 'undefined' && homePrefs && homePrefs.menu_pinned;
  return Array.isArray(list) ? list : [];
}

function navClearPins(pins) {
  pins.marks.forEach((mark, el) => mark.replaceWith(el));
  pins.marks.clear();
  pins.spans.forEach(s => s.remove());
  pins.spans.clear();
}

// Remet les entrées à leur place dans les sections, puis reconstruit « Épinglés » d'après les préférences.
function navApplyPins() {
  if (!newNav) return;
  if (!newNav.pins) {
    const fresh = newNav.pins = { marks: new Map(), spans: new Set(), box: null };
    newNav.undo.push(() => navClearPins(fresh)); // retour à l'ancienne barre : joué en premier (dernier ajouté)
  }
  const pins = newNav.pins;
  navClearPins(pins);
  if (!navPinsOpen()) { if (pins.box) pins.box.hidden = true; return; }
  const root = navSidebar().querySelector('.nn-root');
  if (!pins.box) {
    pins.box = navEl('<div class="nn-pins" hidden><div class="nn-pins-title"></div><div class="nn-pins-body"></div><div class="nn-pins-full" role="status" hidden></div></div>');
    navText(pins.box.querySelector('.nn-pins-title'), 'navPinsTitle');
    navText(pins.box.querySelector('.nn-pins-full'), 'navPinsFull');
    root.querySelector('.nn-section').before(pins.box);
  }
  const items = [...root.querySelectorAll('.nn-section .nn-body > .nav-item:not(.nn-soon)')];
  const byKey = new Map(items.map(el => [navPinKey(el), el]));
  const pinned = navPinned().filter(k => byKey.has(k)).slice(0, NAV_PIN_MAX);
  items.forEach(el => {
    const on = pinned.includes(navPinKey(el));
    const label = tr(on ? 'navUnpin' : 'navPin');
    const span = navEl('<span class="nn-pin' + (on ? ' on' : '') + '" role="button" tabindex="0">' + NAV_PIN_SVG + '</span>');
    span.title = label; span.setAttribute('aria-label', label); span.setAttribute('aria-pressed', String(on));
    el.appendChild(span);
    pins.spans.add(span);
  });
  const body = pins.box.querySelector('.nn-pins-body');
  pinned.forEach(key => {
    const el = byKey.get(key), mark = document.createComment('pin');
    el.before(mark);
    body.appendChild(el);
    pins.marks.set(el, mark);
  });
  pins.box.hidden = !body.querySelector('.nav-item:not([hidden]):not(.nav-user-hidden)');
}

function navTogglePin(key) {
  // Une clé inconnue de cette barre (fonction fermée, ancienne entrée) n'occupe pas une des 5 places.
  const known = new Set([...navSidebar().querySelectorAll('.nn-pins-body > .nav-item, .nn-section .nn-body > .nav-item:not(.nn-soon)')].map(navPinKey));
  const list = navPinned().filter(k => known.has(k));
  const next = list.includes(key) ? list.filter(k => k !== key) : list.concat(key);
  if (next.length > NAV_PIN_MAX) {
    const full = newNav.pins.box.querySelector('.nn-pins-full');
    full.hidden = false;
    clearTimeout(navPinFullTimer);
    navPinFullTimer = setTimeout(() => { full.hidden = true; }, 3000);
    return;
  }
  homeSavePrefs({ menu_pinned: next });
  navApplyPins();
}

// Rappelé à chaque lecture des droits (syncNewNav) : charge les préférences du compte avant de ranger.
function navSyncPins() {
  if (!newNav) return;
  navWirePins();
  navApplyPins();
  if (navPinsOpen()) loadHomePrefs().then(navApplyPins);
}

function navWirePins() {
  if (navPinsWired) return;
  navPinsWired = true;
  // Phase de capture : l'entrée elle-même (changement d'onglet, lien) ne reçoit pas le clic sur sa punaise.
  const onPin = e => {
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    const pin = e.target.closest && e.target.closest('.nn-pin');
    if (!pin || !newNav) return;
    e.preventDefault(); e.stopPropagation();
    navTogglePin(navPinKey(pin.parentElement));
  };
  navSidebar().addEventListener('click', onPin, true);
  navSidebar().addEventListener('keydown', onPin, true);
}
