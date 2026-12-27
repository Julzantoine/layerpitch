// Fondu à l'arrêt (05/11, demande de Jules-Antoine) : durée par défaut, retenue sur cet appareil. Le lecteur la lit dans
// window.__lpStopFadeSec tant que l'atelier est ouvert (fondu en direct, posé sur chaque arrêt enregistré, retouchable sur la frise).
const CAPTURE_STOP_FADE_KEY = 'lpAtelierStopFadeSec';
const CAPTURE_STOP_FADE_DEFAULT = 2;
function captureStopFadePref() {
  try { const v = localStorage.getItem(CAPTURE_STOP_FADE_KEY); if (v != null && v !== '' && isFinite(Number(v))) return Math.max(0, Math.min(10, Number(v))); } catch (e) {}
  return CAPTURE_STOP_FADE_DEFAULT;
}
// Fin d'un panneau (fermeture, ou nouvelle vidéo choisie alors qu'un panneau est ouvert) : TOUT ce qu'il a lancé s'arrête ici -- prise en cours,
// écoutes, enregistrement automatique, observateurs, URL de la vidéo, fenêtre détachée. Avant le 12/11, choisir une autre vidéo pendant une prise
// laissait l'ancienne « en cours » (le bouton Démarrer / Arrêter s'inversait), et la fenêtre détachée de l'ancien panneau rapatriait ses éléments
// DANS le nouveau en se fermant.
function disposeCapturePanel() {
  if (window.__lpDisposeMontage) window.__lpDisposeMontage(); // enregistrement automatique, écoute du montage, écouteurs du panneau
  if (videoCaptureState) stopCapture();
  if (capturePanelVersioning) { capturePanelVersioning.stop(); capturePanelVersioning = null; }
  const detached = capturePanelDetachedWindow;
  capturePanelDetachedWindow = null; // avant close() : son « pagehide » ne rapatrie plus rien
  if (detached && !detached.closed) detached.close();
}
function closeCapturePanel() {
  window.__lpStopFadeSec = 0; // hors de l'atelier, les lecteurs s'arrêtent net
  disposeCapturePanel();
  const panel = document.getElementById('videoTestPanel');
  panel.classList.remove('active');
  document.body.classList.remove('video-panel-active');
  panel.innerHTML = ''; // vide le <video> (et son URL objet, révoquée par disposeCapturePanel), pas juste masqué
}

// Image accrochée en haut (05/11, demande de Jules-Antoine) : vidéo au-dessus de la page (atelier dans le cadre du Backstage, écran étroit),
// quand on fait défiler vers les morceaux, les Sfx ou la frise, la vidéo reste fixée en haut de l'écran (au plus 40 % de sa hauteur).
// Une marque sans hauteur, posée avant la vidéo, dit si elle est sortie par le haut ; une cale garde sa place dans la page. Vaut aussi
// côte à côte depuis le 05/11 (panneau en grande colonne, plus « sticky ») ; panneau détaché dans une autre fenêtre : rien à faire. scroll-padding-top garde les cibles
// des bulles du tutoriel (scrollIntoView) sous l'image, pas derrière.
function pinCaptureVideo(panel) {
  // Depuis le 06/11 : ce qui reste en haut n'est plus la seule image mais le « dock » = image + barre de commandes (Enregistrer, Écouter...),
  // et l'image garde la MÊME taille accrochée ou non (largeur fixée en CSS, 40 % de la hauteur de l'écran).
  // 09/11 (demande de Jules-Antoine : « l'écran rebondit avant de se décrocher ») : le dock est en `position: sticky` (CSS) : le navigateur
  // le garde en haut sans rien changer à la mise en page, donc plus de saut au moment de l'accrocher / décrocher. Ici, on ne fait plus
  // que repérer l'état « accroché » (ombre) et garder la marge de défilement sous le dock.
  const dock = panel.querySelector('.video-capture-dock');
  if (!dock) return;
  const mark = document.createElement('div');
  dock.before(mark);
  const root = document.documentElement;
  const update = () => {
    if (!mark.isConnected) { window.removeEventListener('scroll', update); window.removeEventListener('resize', update); root.style.scrollPaddingTop = ''; return; }
    const pinned = dock.ownerDocument === document && panel.classList.contains('active') && !panel.classList.contains('video-capture-image-hidden') && mark.getBoundingClientRect().top < 0;
    dock.classList.toggle('video-capture-pinned', pinned);
    // La barre de zoom de la frise (sticky en CSS) se cale juste sous le dock.
    root.style.setProperty('--atelier-dock-h', (panel.classList.contains('video-capture-image-hidden') ? 0 : dock.offsetHeight) + 'px');
    root.style.scrollPaddingTop = pinned ? (dock.offsetHeight + 12) + 'px' : '';
  };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();
}

// Image masquée pendant l'incrustation (05/11, demande de Jules-Antoine : l'incrustation sert à gagner de la place, l'écran « en cours de
// lecture en mode incrustation » ne doit pas rester). Chrome / Safari préviennent (enterpictureinpicture) : l'image se replie et revient
// toute seule. Firefox ne prévient pas (son incrustation n'est pas visible par la page) : bouton ▭ dans l'en-tête, et « Réafficher
// l'image ». La vidéo n'est pas retirée (hauteur nulle seulement) : elle continue de jouer et de piloter la capture.
function wireCaptureImageHiding(panel, videoEl) {
  const setHidden = (hidden) => {
    panel.classList.toggle('video-capture-image-hidden', hidden);
    window.dispatchEvent(new Event('scroll')); // l'image accrochée (pinCaptureVideo) se remet à jour
  };
  panel.querySelector('#videoCaptureHideImageBtn').addEventListener('click', () => setHidden(!panel.classList.contains('video-capture-image-hidden')));
  panel.querySelector('#videoCaptureShowImageBtn').addEventListener('click', () => {
    setHidden(false);
    if (document.pictureInPictureElement === videoEl && document.exitPictureInPicture) document.exitPictureInPicture().catch(() => {});
  });
  videoEl.addEventListener('enterpictureinpicture', () => setHidden(true));
  videoEl.addEventListener('leavepictureinpicture', () => setHidden(false));
}

// Plein écran de tout l'atelier (05/11, demande de Jules-Antoine : trop chargé dans le cadre du Backstage). Le cadre l'autorise
// (allow="fullscreen" côté Backstage et studio). Tous les boutons .atelier-fullscreen-toggle suivent l'état, Échap compris.
// Dans le cadre du Backstage, le plein écran est celui de la page hôte (07/11 : sa barre « Sauvegarder / publier » reste visible) ; sans réponse de
// l'hôte (espace studio, atelier seul), on retombe sur le plein écran du navigateur.
let atelierHostFull = false;
function atelierIsFullscreen() { return atelierHostFull || !!(document.fullscreenElement || document.webkitFullscreenElement); }
window.addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data || e.data.source !== 'lp-backstage' || e.data.type !== 'fullState') return;
  atelierHostFull = !!e.data.on;
  atelierHostAnswered = true;
  syncAtelierFullscreenButtons();
});
let atelierHostAnswered = false;
// Sections du projet (09/11) : dans le Backstage, la colonne du milieu (Atelier / Versioning / Relecture client) dit quelle partie de l'atelier montrer.
// Sans message (atelier seul, tutoriel, studio) : tout est affiché, comme avant. Classes sur <body> : atelier-view-atelier / -versioning / -review.
// Nouvelle barre (03/12) : les onglets du cadre « Projet vidéo en cours » dirigent toute la vue (message avec « tabs »). La barre d'étapes et
// la croix disparaissent (classe atelier-tabs), « Publier » est un onglet, et sans vidéo les autres onglets le disent au lieu de montrer l'accueil.
function atelierAskView(view) { atelierTell('gotoView', { view }); }
function setAtelierView(view, tabs) {
  // Pendant une prise, le bouton Arrêter doit rester sous la main : on reste sur l'atelier.
  if (tabs && view !== 'atelier' && videoCaptureState) { atelierAskView('atelier'); return; }
  document.body.classList.toggle('atelier-tabs', !!tabs);
  ['atelier', 'versioning', 'publish', 'review'].forEach(n => document.body.classList.toggle('atelier-view-' + n, n === view));
  if (typeof window.__lpRerenderVersioning === 'function') window.__lpRerenderVersioning(); // la relecture s'ouvre d'elle-même dans sa section
  window.dispatchEvent(new Event('resize')); // la frise réapparaît : son calage se remet à jour
}
window.addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data || e.data.source !== 'lp-backstage' || e.data.type !== 'atelierView') return;
  setAtelierView(e.data.view, !!e.data.tabs);
});
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-atelier-goto]');
  if (b) atelierAskView(b.dataset.atelierGoto);
});
// Les zones bas / droite se commandent depuis le Backstage (groupe d'icônes unique au-dessus du contenu) : il écrit le choix dans le
// stockage du navigateur (même site) puis nous prévient.
window.addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data || e.data.source !== 'lp-backstage' || e.data.type !== 'atelierZones') return;
  if (typeof window.__lpReloadZones === 'function') window.__lpReloadZones();
});
// Interface simple / avancée (14/11, feu vert simple_advanced_ui) : le Backstage décide (feu vert, tutoriel, choix du compte) et nous le dit.
// Sans message (atelier seul, tutoriel, studio) : tout est affiché. Les éléments data-adv sont masqués par la classe lp-ui-simple sur <body>
// (règle dans 02b-styles-atelier.css) ; un repère « N options avancées masquées · Afficher » demande au Backstage de passer en avancée.
let atelierAdvObserver = null, atelierAdvRaf = 0;
function refreshAtelierAdvHint() {
  if (atelierAdvObserver) atelierAdvObserver.disconnect();
  try {
    document.querySelectorAll('.lp-adv-hint').forEach(h => h.remove());
    const host = document.getElementById('videoTestPanel');
    if (host && document.body.classList.contains('lp-ui-simple')) {
      const n = [...document.querySelectorAll('[data-adv]')].filter(el => !(el.parentElement && el.parentElement.closest('[data-adv]'))
        && (el.textContent.trim() || el.querySelector('input, select, textarea, button'))).length;
      if (n) {
        const hint = document.createElement('div');
        hint.className = 'lp-adv-hint';
        hint.innerHTML = `<span></span> <button type="button" class="lp-adv-show"></button>`;
        hint.querySelector('span').textContent = tr(n > 1 ? 'uiAdvHintMany' : 'uiAdvHintOne').replace('{n}', String(n));
        hint.querySelector('button').textContent = tr('uiAdvShow');
        hint.querySelector('button').addEventListener('click', () => { try { window.parent.postMessage({ source: 'lp-atelier', type: 'uiAdvanced' }, location.origin); } catch (err) { /* page d'accueil absente */ } });
        host.appendChild(hint);
      }
    }
  } finally {
    if (atelierAdvObserver) atelierAdvObserver.observe(document.body, { childList: true, subtree: true });
  }
}
function setAtelierUiLevel(simple) {
  document.body.classList.toggle('lp-ui-simple', !!simple);
  refreshAtelierAdvHint();
}
atelierAdvObserver = new MutationObserver(() => {
  if (!document.body.classList.contains('lp-ui-simple') || atelierAdvRaf) return;
  atelierAdvRaf = requestAnimationFrame(() => { atelierAdvRaf = 0; refreshAtelierAdvHint(); });
});
window.addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data || e.data.source !== 'lp-backstage' || e.data.type !== 'uiLevel') return;
  setAtelierUiLevel(e.data.simple);
});
try { const v = new URLSearchParams(location.search).get('view'); if (v) setAtelierView(v); } catch (err) {}
function toggleAtelierFullscreen() {
  if (atelierHostFull) { window.parent.postMessage({ source: 'lp-atelier', type: 'setFull', on: false }, location.origin); return; }
  const root = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
  const realFullscreen = () => { const req = root.requestFullscreen || root.webkitRequestFullscreen; if (req) { const r = req.call(root); if (r && r.catch) r.catch(err => console.warn('LayerPitch — plein écran refusé :', err)); } };
  if (window.parent === window) { realFullscreen(); return; }
  atelierHostAnswered = false;
  try { window.parent.postMessage({ source: 'lp-atelier', type: 'toggleFull' }, location.origin); } catch (err) { realFullscreen(); return; }
  setTimeout(() => { if (!atelierHostAnswered) realFullscreen(); }, 400); // hôte qui ne répond pas
}
// Échap dans le cadre : quitte le plein écran de la page hôte (le clavier ne remonte pas jusqu'à elle).
document.addEventListener('keydown', e => { if (e.key === 'Escape' && atelierHostFull) window.parent.postMessage({ source: 'lp-atelier', type: 'setFull', on: false }, location.origin); });
function syncAtelierFullscreenButtons() {
  const on = atelierIsFullscreen();
  document.body.classList.toggle('atelier-fullscreen', on);
  document.querySelectorAll('.atelier-fullscreen-toggle').forEach(b => {
    const label = tr(on ? 'atelierFullscreenExitBtn' : 'atelierFullscreenBtn');
    b.title = label; b.setAttribute('aria-label', label);
    // Icône Lucide (lot 3) : « réduire » en plein écran, « agrandir » sinon ; le libellé reste du texte (textContent, pas d'injection).
    const icon = document.createElement('span'); icon.className = 'lp-i lp-i-' + (on ? 'minimize-2' : 'maximize-2'); icon.setAttribute('aria-hidden', 'true');
    if (b.dataset.withText) b.replaceChildren(icon, document.createTextNode(' ' + label)); else b.replaceChildren(icon);
  });
}
function wireAtelierFullscreenButtons(root) {
  const can = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  root.querySelectorAll('.atelier-fullscreen-toggle').forEach(b => {
    if (b.dataset.fsBound) return;
    b.dataset.fsBound = '1';
    if (!can) { b.hidden = true; return; }
    b.addEventListener('click', toggleAtelierFullscreen);
  });
  if (!document.__lpFsWatched) {
    document.__lpFsWatched = true;
    document.addEventListener('fullscreenchange', syncAtelierFullscreenButtons);
    document.addEventListener('webkitfullscreenchange', syncAtelierFullscreenButtons);
  }
  syncAtelierFullscreenButtons();
}

// Listes déroulantes de la fenêtre détachée (13/11, retour de Jules-Antoine : « rien ne se passe quand je clique sur le menu des versions ») :
// la liste NATIVE du navigateur ne s'ouvre pas pour un élément déplacé dans une autre fenêtre. On la remplace par un menu dessiné dans la
// page (comme le clic droit de la frise) : même <select> derrière, valeur posée puis « change » émis, donc aucun gestionnaire à réécrire.
function openDomSelectMenu(sel, win) {
  const doc = win.document;
  doc.querySelectorAll('.lp-selmenu').forEach(m => m.remove());
  const r = sel.getBoundingClientRect();
  const below = win.innerHeight - r.bottom - 12, above = r.top - 12;
  const menu = doc.createElement('div');
  menu.className = 'lp-selmenu';
  const down = below >= 180 || below >= above;
  menu.style.cssText = 'position:fixed;left:' + Math.max(4, r.left) + 'px;' + (down ? 'top:' + (r.bottom + 2) + 'px;' : 'bottom:' + (win.innerHeight - r.top + 2) + 'px;')
    + 'min-width:' + r.width + 'px;max-width:' + Math.max(240, win.innerWidth - 16) + 'px;max-height:' + Math.max(120, down ? below : above) + 'px;overflow:auto;z-index:100000;background:#1c1c1c;border:1px solid #444;'
    + 'border-radius:6px;padding:4px;box-shadow:0 8px 24px rgba(0,0,0,.5);font:inherit;font-size:13px;color:#e6e6e6;';
  Array.from(sel.options).forEach(o => {
    const el = doc.createElement(o.disabled ? 'div' : 'button');
    if (!o.disabled) el.type = 'button';
    el.textContent = o.textContent;
    el.style.cssText = 'display:block;width:100%;text-align:left;font:inherit;padding:6px 10px;border:0;border-radius:4px;white-space:nowrap;'
      + (o.disabled ? 'color:#666;cursor:default;' : 'background:' + (o.value === sel.value ? '#1f3a52' : 'transparent') + ';color:inherit;cursor:pointer;');
    if (!o.disabled) {
      el.addEventListener('mouseenter', () => { el.style.background = '#2a2a2a'; });
      el.addEventListener('mouseleave', () => { el.style.background = o.value === sel.value ? '#1f3a52' : 'transparent'; });
      el.addEventListener('click', () => { close(); sel.value = o.value; sel.dispatchEvent(new win.Event('change', { bubbles: true })); });
    }
    menu.appendChild(el);
  });
  const close = () => { menu.remove(); doc.removeEventListener('pointerdown', away, true); doc.removeEventListener('keydown', esc, true); };
  const away = e => { if (!menu.contains(e.target)) close(); };
  const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  doc.body.appendChild(menu);
  doc.addEventListener('pointerdown', away, true);
  doc.addEventListener('keydown', esc, true);
}
function installDetachedSelectMenus(win) {
  const doc = win.document;
  doc.addEventListener('mousedown', ev => {
    const sel = ev.target.closest && ev.target.closest('select');
    if (!sel || sel.disabled || sel.multiple || ev.button !== 0) return;
    ev.preventDefault();
    openDomSelectMenu(sel, win);
  }, true);
  doc.addEventListener('keydown', ev => {
    if ((ev.key !== 'Enter' && ev.key !== ' ') || !ev.target || ev.target.tagName !== 'SELECT' || ev.target.disabled) return;
    ev.preventDefault();
    openDomSelectMenu(ev.target, win);
  }, true);
}

// Déplace le VRAI contenu du panneau (pas une copie) dans une fenêtre séparée -- conserve tous les
// écouteurs déjà posés dessus (bouton d'enregistrement, glisser sur la frise, etc.), puisque déplacer
// un nœud DOM via appendChild ne détruit jamais ses écouteurs. Les feuilles <style> de la page sont
// recopiées (cloneNode) pour que le contenu déplacé garde son apparence -- le reste (polices Google)
// est chargé via un @import DANS cette même feuille, donc suit automatiquement.
function detachCapturePanel() {
  const panel = document.getElementById('videoTestPanel');
  if (!panel.firstChild || capturePanelDetachedWindow) return; // rien à détacher, ou déjà détaché
  const win = window.open('', '_blank', 'width=980,height=760');
  if (!win) return; // popup bloqué par le navigateur -- on reste comme avant, sans erreur bruyante
  capturePanelDetachedWindow = win;
  win.document.title = document.title;
  document.querySelectorAll('style').forEach(styleEl => win.document.head.appendChild(styleEl.cloneNode(true)));
  win.document.body.style.cssText = 'margin:0;background:#0d0d0d;';
  const wrapper = win.document.createElement('div');
  wrapper.className = 'video-test-panel active';
  wrapper.style.cssText = 'max-width:none;width:100%;';
  while (panel.firstChild) wrapper.appendChild(panel.firstChild); // déplace les vrais nœuds, pas une copie
  win.document.body.appendChild(wrapper);
  installDetachedSelectMenus(win);
  win.document.addEventListener('click', atelierRefreshClick); // le « ↻ » du panneau détaché : l'écouteur de la page est dans l'autre fenêtre
  panel.classList.remove('active');
  document.body.classList.remove('video-panel-active');
  // Fermeture de la fenêtre détachée PAR L'UTILISATEUR (croix du navigateur, pas notre bouton ✕, qui
  // passe déjà par closeCapturePanel() ci-dessus et vide capturePanelDetachedWindow avant d'appeler
  // .close() -- ce garde évite donc un double nettoyage dans ce cas).
  // Depuis le 06/11 (demande de Jules-Antoine) : l'écran revient à sa place dans la page, attaché, au lieu de disparaître.
  // Une prise en cours s'arrête proprement (comme au clic sur « Arrêter la capture ») pour garder ce qui a été joué.
  win.addEventListener('pagehide', () => {
    if (capturePanelDetachedWindow !== win) return;
    capturePanelDetachedWindow = null;
    if (videoCaptureState) {
      const recordBtn = wrapper.querySelector('#videoCaptureRecordBtn');
      if (recordBtn) recordBtn.click(); else stopCapture();
    }
    while (wrapper.firstChild) panel.appendChild(wrapper.firstChild); // les vrais nœuds reviennent, écouteurs compris
    panel.classList.add('active');
    document.body.classList.add('video-panel-active');
    syncAtelierFullscreenButtons();
  });
}

function openCapturePanel(file, opts) {
  opts = opts || {};
  disposeCapturePanel(); // un panneau déjà ouvert est remplacé : tout ce qu'il avait lancé s'arrête
  const panel = document.getElementById('videoTestPanel');
  const objectUrl = URL.createObjectURL(file);
  // Ce que ce panneau pose en dehors de lui-même (écouteurs de la page, observateurs, minuteries) : défait par __lpDisposeMontage.
  let disposed = false;
  const cleanups = [() => URL.revokeObjectURL(objectUrl)];
  // Barre « Vidéo → Montage → Publier » (12-13/11, cadrage « atelier plus friendly ») : admin seulement, hors tutoriel (ses bulles visent
  // des boutons qui changeraient d'étape). Les autres comptes gardent la page d'avant.
  const stepsV2 = !!window.__lpCaptureIsAdmin && !(typeof atelierParams !== 'undefined' && atelierParams.has('tuto'));
  panel.innerHTML = `
    <div class="video-test-panel-header">
      <span class="video-test-panel-title">${tr('capturePanelTitle').replace('{name}', window.LayerPlayerCore.escapeHtml(file.name))}</span>
      <input type="text" class="video-capture-title-input video-capture-name-field" data-help="atelier_title" id="videoCaptureTitleInput" placeholder="${tr('captureTitleInputPlaceholder')}" title="${tr('captureTitleInputPlaceholder')}" aria-label="${tr('captureTitleInputPlaceholder')}">
      <div class="video-test-panel-actions">
        <span class="atelier-zones">
          <button type="button" class="video-test-panel-btn atelier-zone-btn active" data-help="atelier_zones" id="atelierZoneLeft" title="${tr('atelierZoneLeft')}" aria-label="${tr('atelierZoneLeft')}" aria-pressed="true"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="2.1" y="3.1" width="3.8" height="9.8" fill="currentColor"/></svg></button>
          <button type="button" class="video-test-panel-btn atelier-zone-btn active" data-help="atelier_zones" id="atelierZoneRight" title="${tr('atelierZoneRight')}" aria-label="${tr('atelierZoneRight')}" aria-pressed="true"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="10.1" y="3.1" width="3.8" height="9.8" fill="currentColor"/></svg></button>
        </span>
        ${window.__lpCaptureIsAdmin ? `<button type="button" class="video-test-panel-btn" id="atelierRefreshBtn" title="${tr('atelierRefreshTitle')}" aria-label="${tr('atelierRefreshTitle')}">↻</button>` : ''}
        <button type="button" class="video-test-panel-btn" data-adv data-help="atelier_hideImage" id="videoCaptureHideImageBtn" title="${tr('captureHideImageBtn')}" aria-label="${tr('captureHideImageBtn')}">▭</button>
        <button type="button" class="video-test-panel-btn atelier-fullscreen-toggle" data-help="atelier_fullscreen" title="${tr('atelierFullscreenBtn')}" aria-label="${tr('atelierFullscreenBtn')}"><span class="lp-i lp-i-maximize-2" aria-hidden="true"></span></button>
        <button type="button" class="video-test-panel-btn" data-help="atelier_detach" id="videoCaptureDetachBtn" title="${tr('detachBtn')}" aria-label="${tr('detachBtn')}">⤢</button>
        <button type="button" class="video-test-panel-btn" id="videoCaptureCloseBtn" title="${tr('closeBtn')}" aria-label="${tr('closeBtn')}"><span class="lp-i lp-i-x" aria-hidden="true"></span></button>
      </div>
    </div>
    ${stepsV2 ? `<div class="atelier-stepbar" id="atelierStepBar" role="tablist">
      <button type="button" class="atelier-stepbar-btn done" data-step="video" data-help="atelier_stepVideo" role="tab"><span class="n">1</span> ${tr('stepBarVideo')}</button>
      <button type="button" class="atelier-stepbar-btn on" data-step="montage" data-help="atelier_stepMontage" role="tab" aria-selected="true"><span class="n">2</span> ${tr('stepBarMontage')}</button>
      <button type="button" class="atelier-stepbar-btn" data-step="publier" data-help="atelier_stepPublish" role="tab"><span class="n">3</span> ${tr('stepBarPublish')}</button>
    </div>` : ''}
    <div class="video-capture-dock">
    <div class="video-test-panel-frame-wrap"><video id="videoCaptureEl" src="${objectUrl}" controls muted></video></div>
    <div class="video-capture-image-hidden-note" id="videoCaptureImageHiddenNote">${tr('captureImageHiddenNote')} <button type="button" class="video-capture-download-btn" id="videoCaptureShowImageBtn">${tr('captureShowImageBtn')}</button></div>
    <div class="video-capture-bar video-step-montage">
      <button type="button" class="video-capture-record-btn" data-help="atelier_record" id="videoCaptureRecordBtn"><span class="dot"></span><span id="videoCaptureRecordLabel">${tr('captureStartBtn')}</span></button>
      <button type="button" class="video-capture-download-btn" data-help="atelier_listen" id="videoCaptureListenBtn" disabled title="${tr('captureListenHelp')}"><span class="lp-i lp-i-play" aria-hidden="true"></span> ${tr('captureListenBtn')}</button>
      <span class="video-alt-group${window.__lpCaptureIsAdmin ? ' video-alt-group-v2' : ''}" id="videoAltGroup" hidden>
      ${window.__lpCaptureIsAdmin ? `<span class="video-alt-group-label">${tr('altGroupLabel')}</span>` : ''}
      <select class="video-capture-load-select video-alt-select" data-help="atelier_alternative" id="videoAltSelect" hidden title="${tr('altSelectTitle')}" aria-label="${tr('altSelectTitle')}"></select>
      <button type="button" class="video-capture-download-btn video-alt-link-btn" data-adv data-help="atelier_propagate" id="videoAltPropagate" hidden aria-pressed="false" title="${tr('altPropagateHelp')}"><span class="video-alt-switch" aria-hidden="true"></span>${window.__lpCaptureIsAdmin ? '' : '&#8644; '}${tr('altPropagateShort')}</button>
      <button type="button" class="video-capture-download-btn" data-adv data-help="atelier_altRef" id="videoAltRefBtn" hidden title="${tr('altRefHelp')}">${tr(window.__lpCaptureIsAdmin ? 'altRefBtnShort' : 'altRefBtn')}</button>
      </span>
      <label class="video-capture-export-opt" data-help="atelier_additive" id="videoCaptureAdditiveLabel" title="${tr('captureAdditiveHelp')}" hidden>
        <input type="checkbox" id="videoCaptureAdditiveCheckbox"> ${tr('captureAdditiveLabel')}
      </label>
      <label data-help="atelier_stopFade" class="video-capture-export-opt" title="${tr('captureStopFadeHelp')}">
        ${tr('captureStopFadeLabel')} <input type="number" id="videoCaptureStopFade" min="0" max="10" step="0.5"> s
      </label>
      <span class="video-capture-count" id="videoCaptureCount"></span>
      <button type="button" class="video-capture-download-btn video-capture-history-btn" data-help="atelier_history" id="videoCaptureUndoBtn" disabled title="${tr('captureUndoTitle')}" aria-label="${tr('captureUndoTitle')}">&#8630;</button>
      <button type="button" class="video-capture-download-btn video-capture-history-btn" data-help="atelier_history" id="videoCaptureRedoBtn" disabled title="${tr('captureRedoTitle')}" aria-label="${tr('captureRedoTitle')}">&#8631;</button>
      ${stepsV2 ? `<button type="button" class="video-capture-download-btn atelier-step-next" id="atelierStepNext">${tr('stepBarPublishBtn')}</button>` : ''}
    </div>
    </div>
    <div class="video-capture-bar video-step-publier">
      <input type="checkbox" id="videoCaptureCreditCheckbox" checked hidden>
      <button type="button" class="video-capture-download-btn atelier-full-only" data-atelier-goto="atelier">${tr('atelierBackToMontage')}</button>
      <button type="button" class="video-capture-download-btn" data-help="atelier_export" id="videoCaptureExportBtn" disabled>${tr('captureExportMenuBtn')}</button>
      <button type="button" class="video-capture-download-btn" data-help="atelier_addToLibrary" id="videoCaptureAddToLibraryBtn" hidden>${tr('captureAddToLibraryBtn')}</button>
      <button type="button" class="video-capture-download-btn" data-help="atelier_updateEverywhere" id="videoCaptureUpdateEverywhereBtn" title="${tr('captureUpdateEverywhereHelp')}">${tr('captureUpdateEverywhereBtn')}</button>
      <label class="video-capture-count" data-adv id="videoCaptureKeepOldLabel" hidden style="display:none" title="${tr('captureKeepOldHelp')}"><input type="checkbox" id="videoCaptureKeepOld" checked style="width:auto;margin:0"> ${tr('captureKeepOldLabel')}</label>
      <span class="video-capture-count" id="videoCaptureExportStatus"></span>
    </div>
    <div class="video-capture-bar video-step-publier atelier-cover-row" id="atelierCoverRow" hidden></div>
    <div class="video-capture-history video-step-publier" id="videoCaptureHistory" hidden></div>
    <div class="video-capture-bar video-step-montage">
      <select class="video-capture-load-select" data-help="atelier_loadSelect" id="videoCaptureLoadSelect" disabled><option value="">${tr('captureLoadOptionDefault')}</option></select>
      <button type="button" class="video-capture-download-btn" id="videoCaptureLoadBtn" disabled>${tr('captureLoadBtn')}</button>
      <span class="video-capture-count" id="videoCaptureSaveStatus"></span>
      <button type="button" class="video-capture-download-btn atelier-tabs-only" id="atelierChangeVideoBtn">${tr('atelierChangeVideoBtn')}</button>
      <span class="video-capture-count" id="videoCapturePictureStatus" role="status" hidden></span>
    </div>
    <div class="video-capture-timeline video-step-montage" data-help="atelier_timeline" id="videoCaptureTimeline"></div>
    <div class="video-capture-versioning video-step-publier" id="videoCaptureVersioning" hidden></div>
  `;
  panel.classList.add('active');
  document.body.classList.add('video-panel-active');
  pinCaptureVideo(panel);
  panel.classList.toggle('atelier-v2', stepsV2);
  panel.dataset.step = 'montage';
  if (stepsV2) {
    const stepBtns = Array.from(panel.querySelectorAll('.atelier-stepbar-btn'));
    const goStep = (step) => {
      if (step === 'video') { document.getElementById('videoCaptureCloseBtn').click(); return; } // revient au choix de la vidéo (confirme si rien n'est publié)
      if (videoCaptureState) return; // pendant une prise, le bouton Arrêter doit rester sous la main
      if (document.body.classList.contains('atelier-tabs')) { atelierAskView(step === 'publier' ? 'publish' : 'atelier'); return; }
      panel.dataset.step = step;
      stepBtns.forEach(b => {
        const on = b.dataset.step === step;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      window.dispatchEvent(new Event('resize')); // la hauteur du dock change : le calage de la frise suit
    };
    stepBtns.forEach(b => b.addEventListener('click', () => goStep(b.dataset.step)));
    const nextBtn = document.getElementById('atelierStepNext');
    if (nextBtn) nextBtn.addEventListener('click', () => goStep('publier'));
  }
  const videoEl = document.getElementById('videoCaptureEl');
  const recordBtn = document.getElementById('videoCaptureRecordBtn');
  const recordLabel = document.getElementById('videoCaptureRecordLabel');
  const countEl = document.getElementById('videoCaptureCount');
  const exportBtn = document.getElementById('videoCaptureExportBtn');
  // Export COMPLET (image ré-encodée avec ffmpeg.wasm : ~10 min pour 3 min de vidéo) : bouton retiré de ce panneau le 09/11 (demande de
  // Jules-Antoine) ; il reste dans le Versioning (version rendue), grisé pour tout compte non-admin tant qu'il n'y a pas d'abonnement
  // multicoeur (compression côté serveur, voir la note sur les limites de ffmpeg.wasm). Ici : audio seul et vidéo sans ré-encodage.
  const fullExportLocked = !window.__lpCaptureIsAdmin;
  // Échelle Test in game (15/09, matrice du 27/09) : Rookie = capture seule (frise non modifiable), Warrior = frise
  // modifiable mais rien d'enregistré, Boss = modifiable + enregistré. Le serveur refuse aussi l'enregistrement hors Boss.
  const captureLevel = window.__lpCaptureLevel || 'capture';
  const captureCanEdit = captureLevel !== 'capture';
  const captureCanSave = captureLevel === 'saved';
  const setExportButtonsDisabled = (v) => { exportBtn.disabled = v; };
  const addToLibraryBtn = document.getElementById('videoCaptureAddToLibraryBtn');
  const updateEverywhereBtn = document.getElementById('videoCaptureUpdateEverywhereBtn');
  const keepOldCheckbox = document.getElementById('videoCaptureKeepOld');
  const historyEl = document.getElementById('videoCaptureHistory');
  // Historique des exports du montage (21/10, migration 20261021030000) : les 3 dernières vidéos remplacées, du montage et de ses
  // versions, avec « Revenir à celle-ci » (elle redevient la vidéo affichée partout).
  async function renderExportHistory() {
    if (!savedCaptureId || versioningLevelForHistory() !== 'saved') { historyEl.hidden = true; return; }
    const { data, error } = await window.LayerPitchSupabaseClient.getClient().rpc('list_video_export_history', withStudio({ p_capture_id: savedCaptureId }));
    if (error || !data || !data.length) { historyEl.hidden = true; historyEl.innerHTML = ''; return; }
    // Nom de chaque version, le même que dans le menu des versions (sans titre : « Alternative n° », comptée à partir de 2).
    let versions = [];
    if (data.some(h => h.versionId)) {
      const res = await window.LayerPitchSupabaseClient.getClient().rpc('list_video_capture_versions', withStudio({ p_capture_id: savedCaptureId }));
      versions = res.data || [];
    }
    const versionName = id => {
      const i = versions.findIndex(v => v.id === id);
      if (i < 0) return tr('captureHistoryVersion');
      return window.LayerPlayerCore.escapeHtml(versions[i].title || tr('altDefaultName').replace('{n}', String(i + 2)));
    };
    historyEl.hidden = false;
    historyEl.setAttribute('data-adv', '');
    historyEl.innerHTML = `<div class="video-capture-count">${tr('captureHistoryTitle')}</div>` + data.map(h => `
      <div class="video-capture-history-row"><span>${new Date(h.createdAt).toLocaleString()}${h.versionId ? ' · ' + versionName(h.versionId) : ' · ' + tr('captureHistoryMontage')}${h.sizeBytes ? ' · ' + (h.sizeBytes / 1048576).toFixed(1) + ' Mo' : ''}</span>
        <a class="video-capture-download-btn" href="${h.url}" target="_blank" rel="noopener">${tr('captureHistoryView')}</a>
        <button type="button" class="video-capture-download-btn" data-restore="${h.id}">${tr('captureHistoryRestore')}</button></div>`).join('');
  }
  const versioningLevelForHistory = () => window.__lpVersioningLevel || 'saved';
  historyEl.addEventListener('click', async e => {
    const b = e.target.closest('[data-restore]');
    if (!b) return;
    b.disabled = true;
    const { data, error } = await window.LayerPitchSupabaseClient.getClient().rpc('restore_video_export', withStudio({ p_history_id: Number(b.dataset.restore) }));
    if (error) { exportStatus.textContent = tr('captureExportFailed').replace('{error}', error.message); b.disabled = false; return; }
    await r2DeleteRemovedVideos(data && data.removed);
    exportStatus.textContent = tr('captureHistoryRestored');
    if (versioning) versioning.refresh();
    renderExportHistory();
  });
  const exportStatus = document.getElementById('videoCaptureExportStatus');
  const additiveLabel = document.getElementById('videoCaptureAdditiveLabel');
  const additiveCheckbox = document.getElementById('videoCaptureAdditiveCheckbox');
  const creditCheckbox = document.getElementById('videoCaptureCreditCheckbox');
  const titleInput = document.getElementById('videoCaptureTitleInput');
  const defaultMontageName = (file.name || '').replace(/\.[^.]+$/, ''); // sans nom choisi, le montage porte le nom de sa vidéo (plus de « Sans titre »)
  titleInput.value = defaultMontageName;
  const loadSelect = document.getElementById('videoCaptureLoadSelect');
  const loadBtn = document.getElementById('videoCaptureLoadBtn');
  const saveStatus = document.getElementById('videoCaptureSaveStatus');
  const timelineEl = document.getElementById('videoCaptureTimeline');
  const stopFadeInput = document.getElementById('videoCaptureStopFade');
  stopFadeInput.value = captureStopFadePref();
  window.__lpStopFadeSec = Number(stopFadeInput.value) || 0;
  stopFadeInput.addEventListener('change', () => {
    const v = Math.max(0, Math.min(10, parseFloat(stopFadeInput.value) || 0));
    stopFadeInput.value = v;
    window.__lpStopFadeSec = v;
    try { localStorage.setItem(CAPTURE_STOP_FADE_KEY, String(v)); } catch (e) {}
  });
  let lastEvents = [];
  let lastExportBlob = null; // dernier export réussi, en attente d'un envoi optionnel vers la bibliothèque
  let lastExportName = ''; // dernier nom donné à un export (proposé à nouveau, et pour la bibliothèque)
  // Enregistrement automatique et publication du montage (06/11) : voir « Enregistrement automatique » plus bas.
  let autosaveTimer = 0;
  let autosaveRunning = null;
  let lastSavedKey = null;     // état de la prise à la dernière sauvegarde réussie (ou au chargement) : rien à renvoyer s'il n'a pas bougé
  let lastPublishedKey = null; // état du son publié la dernière fois (null : pas publié dans cette séance)
  let publishRunning = null;
  // Identifiant de la prise sauvegardée en cours (null tant qu'aucune sauvegarde n'a encore été faite
  // pour CETTE prise -- généré au premier clic sur Sauvegarder, réutilisé ensuite pour que les
  // sauvegardes successives mettent à jour la même ligne plutôt que d'en créer une nouvelle à chaque
  // fois). Remplacé par l'id chargé si le compositeur reprend une prise existante via "Charger".
  let currentCaptureId = null;
  // Montage réellement présent en base (sauvegarde réussie ou chargement) -- les versions vidéo (Versioning) s'y
  // rattachent ; null tant que la prise en cours n'a jamais été sauvegardée.
  let savedCaptureId = null;
  let versioning = null; // section Versioning (capture-versioning.js), admin seulement -- montée plus bas
  const packId = window.__lpTrackContext && window.__lpTrackContext.id;
  // Noms de piste retouchés pour cette prise (ex. "Ca va, c'est cool" -> "Intensité basse") -- persistent
  // tant que ce panneau reste ouvert (plusieurs prises successives sur la même vidéo gardent les mêmes
  // noms), remis à zéro à la prochaine ouverture d'un nouveau fichier. Voir captureLaneLabel().
  let laneOverrides = {};
  // Groupes repliés (par clé "track:<id>" ou "sfx:<id>") -- persistent tant que ce panneau reste ouvert,
  // même logique que laneOverrides ci-dessus.
  let collapsedGroups = {};
  // Marqueurs de la frise (05/11) : { id, t, label }, enregistrés avec le montage -- voir renderCaptureTimeline. Gardés d'une prise
  // à l'autre tant que le panneau reste ouvert (ce sont des repères sur la vidéo, pas sur la musique).
  let timelineMarkers = [];
  // Pistes de la frise propres à cette version (10/11, migration 20261110040000) : { hidden: [morceaux du pack retirés], extra: [morceaux ajoutés] }.
  const normLayout = o => ({ hidden: Array.isArray(o && o.hidden) ? o.hidden.slice() : [], extra: Array.isArray(o && o.extra) ? o.extra.slice() : [], mix: (o && o.mix && typeof o.mix === 'object' && !Array.isArray(o.mix)) ? JSON.parse(JSON.stringify(o.mix)) : {} });
  let laneLayout = normLayout(null);
  // Versions alternatives (10/11) : la version affichée dans l'atelier. null = le montage lui-même (version alternative n° 1). Sur une autre version,
  // les variables de travail ci-dessus (événements, noms de pistes, groupes, marqueurs) contiennent SA frise, et le montage est mis de côté dans baseSnap.
  let activeAltId = null, baseSnap = null;
  const workState = () => ({ events: lastEvents, laneOverrides, collapsedGroups, markers: timelineMarkers, laneLayout, title: titleInput.value });
  // « Bouger aussi les marqueurs des autres versions » (10/11) : un marqueur déplacé ici est décalé du même écart dans les autres versions
  // (retrouvé par son identifiant, copié avec la frise) ; leurs retouches individuelles sont donc gardées. Seuls les déplacements se propagent.
  let markerMemo = new Map();
  const memoMarkers = () => { markerMemo = new Map(timelineMarkers.map(m => [m.id, m.t])); };
  function markersMoved() {
    const box = document.getElementById('videoAltPropagate');
    const linked = !!box && box.getAttribute('aria-pressed') === 'true';
    const deltas = new Map();
    const added = [], removedIds = new Set();
    const nowIds = new Set(timelineMarkers.map(m => m.id));
    timelineMarkers.forEach(m => { if (!markerMemo.has(m.id)) added.push(m); else if (markerMemo.get(m.id) !== m.t) deltas.set(m.id, m.t - markerMemo.get(m.id)); });
    markerMemo.forEach((t, id) => { if (!nowIds.has(id)) removedIds.add(id); });
    memoMarkers();
    if (!(deltas.size || added.length || removedIds.size) || !linked || !versioning || !versioning.alternatives || historyRestoring) return;
    // Marqueurs liés : un marqueur posé ou effacé ici l'est aussi dans les autres versions (11/11, retour de Jules-Antoine : posé sur une version, il n'apparaissait pas sur l'autre) ;
    // un marqueur déplacé est décalé du même écart. Ce qui existe déjà (même identifiant) n'est jamais dupliqué.
    const shift = list => {
      let ch = false;
      if (removedIds.size) { const n = list.length; for (let i = list.length - 1; i >= 0; i--) if (removedIds.has(list[i].id)) list.splice(i, 1); if (list.length !== n) ch = true; }
      list.forEach(m => { if (deltas.has(m.id)) { m.t = Math.max(0, Math.round((m.t + deltas.get(m.id)) * 1000) / 1000); ch = true; } });
      added.forEach(m => { if (!list.some(x => x.id === m.id)) { list.push(Object.assign({}, m)); ch = true; } });
      if (ch) list.sort((a, b) => a.t - b.t);
      return ch;
    };
    const alts = versioning.alternatives;
    alts.list().forEach(v => {
      if (v.id === activeAltId || !v.events) return; // une version à l'ancienne n'a pas de marqueurs à elle
      const mk = JSON.parse(JSON.stringify(v.markers || []));
      if (shift(mk)) alts.saveAlt(v.id, { events: v.events, laneOverrides: v.laneOverrides || {}, collapsedGroups: v.collapsedGroups || {}, markers: mk, laneLayout: v.laneLayout || null }).catch(e => console.error(e));
    });
    if (activeAltId && baseSnap && shift(baseSnap.markers)) {
      saveVideoCapture(packId, currentCaptureId, baseSnap.title, file.name, baseSnap.events, baseSnap.laneOverrides, baseSnap.collapsedGroups, baseSnap.markers, baseSnap.laneLayout).catch(e => console.error(e));
    }
  }
  const baseState = () => (activeAltId && baseSnap) ? baseSnap : workState(); // ce qui est publié et versionné reste toujours le montage
  // Écraser ou passe additive (2026-09-16, demande explicite de Jules-Antoine : "la possibilité d'écraser
  // ou de faire des passes additives") -- pendingBaseEvents porte les événements de la prise précédente à
  // fusionner au prochain arrêt de capture, vide = la prochaine capture remplace tout (comportement
  // d'origine). Réglé au moment où l'enregistrement DÉMARRE (voir recordBtn ci-dessous), pas à l'arrêt --
  // la case à cocher ne doit plus pouvoir changer d'avis une fois l'enregistrement en cours.
  let pendingBaseEvents = [];
  // Annuler / rétablir (10/11, demande de Jules-Antoine : Cmd+Z) : un instantané de l'état de la frise (événements, noms de pistes, groupes repliés,
  // marqueurs) est gardé à chaque retouche ; annuler ou rétablir en rejoue un. Une prise enregistrée en direct est une retouche comme une autre.
  // Les actions qui sortent de l'atelier (export, envoi au client) ne s'annulent pas. L'historique repart de zéro à chaque chargement de montage.
  const HISTORY_MAX = 100;
  let historyStack = [], historyIdx = -1, historyRestoring = false;
  const historySnapshot = () => JSON.stringify({ e: lastEvents, l: laneOverrides, g: collapsedGroups, m: timelineMarkers, y: laneLayout });
  const undoBtn = document.getElementById('videoCaptureUndoBtn');
  const redoBtn = document.getElementById('videoCaptureRedoBtn');
  function syncHistoryButtons() {
    undoBtn.disabled = historyIdx <= 0 || !!videoCaptureState;
    redoBtn.disabled = historyIdx >= historyStack.length - 1 || !!videoCaptureState;
  }
  function historyReset() { historyStack = [historySnapshot()]; historyIdx = 0; syncHistoryButtons(); }
  function historyPush() {
    if (historyRestoring) return;
    const snap = historySnapshot();
    if (historyStack[historyIdx] === snap) return;
    historyStack = historyStack.slice(0, historyIdx + 1); // une retouche après un « annuler » efface ce qu'on aurait pu rétablir
    historyStack.push(snap);
    if (historyStack.length > HISTORY_MAX) historyStack.shift();
    historyIdx = historyStack.length - 1;
    syncHistoryButtons();
  }
  function historyGo(delta) {
    const target = historyIdx + delta;
    if (videoCaptureState || target < 0 || target >= historyStack.length) return;
    historyIdx = target;
    const snap = JSON.parse(historyStack[historyIdx]);
    historyRestoring = true;
    try {
      lastEvents = snap.e; laneOverrides = snap.l; collapsedGroups = snap.g; timelineMarkers = snap.m; laneLayout = normLayout(snap.y);
      countEl.textContent = captureCountText(lastEvents);
      refreshActionButtons();
      renderEditableTimeline();
    } finally { historyRestoring = false; }
    syncHistoryButtons();
  }
  undoBtn.addEventListener('click', () => historyGo(-1));
  redoBtn.addEventListener('click', () => historyGo(1));
  const onHistoryKey = (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || String(e.key).toLowerCase() !== 'z') return;
    const t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return; // dans un champ de texte, Cmd+Z reste celui du champ
    e.preventDefault();
    historyGo(e.shiftKey ? 1 : -1);
  };
  document.addEventListener('keydown', onHistoryKey);
  cleanups.push(() => document.removeEventListener('keydown', onHistoryKey));
  // Signature de ce qui fait le SON (les gestes de la frise) : seule une retouche du son jette la musique calculée et coupe l'écoute.
  // Poser, nommer ou déplacer un marqueur, renommer une piste, replier un groupe ne coupent plus l'écoute en cours (12/11).
  let soundSig = '';
  // kind 'view' (groupe replié / déplié) : enregistré avec le montage, mais pas une étape d'annulation.
  function refreshActionButtons(kind) {
    markersMoved();
    if (kind !== 'view') historyPush();
    syncHistoryButtons();
    setExportButtonsDisabled(lastEvents.length === 0);
    // Le mix (M / S / volume, morceaux et Sfx) fait partie du son : le changer jette aussi la musique calculée et coupe l'écoute.
    const sig = JSON.stringify(lastEvents) + '|' + JSON.stringify((laneLayout && laneLayout.mix) || {});
    if (sig !== soundSig) {
      soundSig = sig;
      montageBuffer = null; montageGen++; // la frise a changé : la musique calculée n'est plus à jour
      if (montageListen) stopMontageListen(); // ... ni l'écoute en cours
    }
    if (!montageListen && !montagePreparing) listenBtn.disabled = lastEvents.length === 0 || !!videoCaptureState;
    scheduleAutosave(); // toute retouche de la prise ou de la frise passe par ici : enregistrement automatique (06/11)
    // La case "Passe additive" n'a de sens que s'il existe déjà quelque chose à préserver.
    additiveLabel.hidden = lastEvents.length === 0;
    if (lastEvents.length === 0) additiveCheckbox.checked = false;
  }
  // Nombre de gestes affiché : les repères techniques de la capture (générations, arrêts, commandes de volume) ne
  // comptent pas.
  function captureCountText(evs) { return tr('captureEventCount').replace('{n}', evs.filter(e => CAPTURE_MARK_NAMES.indexOf(e.name) === -1 && e.name.indexOf('embr_') !== 0 || e.name === 'embr_loop_select').length); }
  // Écouter le montage (05/11, montage à la souris) : la musique de la frise est calculée (même rendu que l'export), puis jouée avec la
  // vidéo depuis la tête de lecture. Pause de la vidéo = fin de l'écoute. Une retouche de la frise demande une nouvelle écoute.
  const listenBtn = document.getElementById('videoCaptureListenBtn');
  let montageListen = null;
  let montagePreparing = false;
  // Musique du montage déjà calculée (05/11) : resservie tant que la frise ne change pas (vidée par refreshActionButtons), pour que
  // la lecture de la vidéo et les sauts dans l'image relancent le son sans attendre un nouveau calcul.
  let montageBuffer = null;
  let montageGen = 0; // change à chaque retouche : un calcul lancé avant n'est pas gardé
  const stopMontageListen = () => {
    const l = montageListen; montageListen = null;
    if (l) l.stop();
    lpIconLabel(listenBtn, 'play', tr('captureListenBtn'));
    listenBtn.disabled = lastEvents.length === 0 || !!videoCaptureState;
  };
  async function startMontageListen() {
    if (montageListen || montagePreparing || videoCaptureState || !lastEvents.length) return;
    if (versioning) versioning.stop(); // et l'inverse : une écoute de version en cours s'arrête
    const P = window.LayerPlayerCore;
    P.resumeAudio(); // pendant le geste : Safari refuse de réveiller le son plus tard
    montagePreparing = true;
    listenBtn.disabled = true;
    listenBtn.textContent = tr('versioningPreparingListen');
    try {
      // Retouche pendant le calcul : on recalcule, la musique jouée est toujours celle de la frise affichée.
      let buffer = null;
      while (!buffer) {
        const gen = montageGen;
        const b = montageBuffer || await window.LayerCaptureRender.render(
          window.LayerCapturePlan.buildPlan(lastEvents, { findTrack: findCaptureTrack, findSfx: findCaptureSfx, trackMix: laneLayout.mix }).plan,
          { fetchBytes: fetchAsUint8Array, onProgress: (i, n) => { listenBtn.textContent = tr('captureEngineProgress').replace('{i}', i).replace('{n}', n); } });
        if (disposed) return;
        if (gen === montageGen) { montageBuffer = b; buffer = b; }
      }
      await P.resumeAudio();
      // L'image d'abord : le son la suit dès qu'elle joue vraiment (layerpitch-av-sync.js), à l'instant qu'elle affiche, et se recale
      // après un saut, une attente de données, un changement de vitesse ou une dérive.
      await videoEl.play().catch(() => {});
      if (disposed || videoCaptureState) return;
      if (videoEl.paused) { listenBtn.disabled = false; lpIconLabel(listenBtn, 'play', tr('captureListenBtn')); return; } // lecture refusée par le navigateur
      // La pause est écoutée APRÈS le départ de l'image : celle posée par le bouton lecture de l'image (plus bas) arrive en retard et
      // couperait aussitôt l'écoute (lecture → pause → lecture… en boucle).
      const sync = window.LayerPitchAVSync.follow(videoEl, { buffers: [buffer], onEnded: () => stopMontageListen() });
      const onPause = () => stopMontageListen();
      videoEl.addEventListener('pause', onPause);
      montageListen = { stop() {
        videoEl.removeEventListener('pause', onPause);
        sync.stop();
        if (!videoEl.paused) videoEl.pause();
      } };
      listenBtn.disabled = false;
      lpIconLabel(listenBtn, 'square', tr('captureStopListenBtn'));
    } catch (e) {
      console.error(e);
      montageListen = null;
      lpIconLabel(listenBtn, 'play', tr('captureListenBtn'));
      listenBtn.disabled = false;
      countEl.textContent = tr('versioningListenFailed').replace('{error}', e.message);
    } finally {
      montagePreparing = false;
    }
  }
  listenBtn.addEventListener('click', () => {
    if (montageListen) { stopMontageListen(); return; }
    startMontageListen();
  });
  // Bouton lecture de l'image (05/11, retour de Jules-Antoine : « je n'ai pas de son », la vidéo est muette et la musique ne partait
  // qu'avec « Écouter le montage ») : lire la vidéo joue aussi le montage, depuis la tête de lecture. Rien ne change pendant une capture,
  // une écoute de version (elles lancent l'image elles-mêmes) ou avec une frise vide. Réservé aux admins tant que le feu vert n'est pas donné.
  videoEl.addEventListener('play', () => {
    if (!window.__lpCaptureIsAdmin) return;
    if (montageListen || montagePreparing || videoCaptureState || !lastEvents.length) return;
    if (versioning && versioning.isListening && versioning.isListening()) return;
    // L'image attend le son : startMontageListen la relance une fois la musique prête, au même endroit.
    videoEl.pause();
    startMontageListen();
  });
  // Fin de la vidéo pendant une prise (05/11, retour de Jules-Antoine) : la capture s'arrête toute seule, comme au clic sur « Arrêter
  // la capture » (la musique s'arrête aussi) -- sinon la musique continuait et la frise s'allongeait bien au-delà de l'image.
  videoEl.addEventListener('ended', () => { if (videoCaptureState) recordBtn.click(); });
  // Choix « Fusionner / Remplacer » (13/11, remplace la case « Passe additive » pour l'admin) : demandé au clic sur Enregistrer, seulement
  // s'il y a déjà une prise sur la frise. Renvoie 'merge', 'replace', ou null (annulé).
  let takeModeAsking = false;
  const askTakeMode = () => new Promise(resolve => {
    const doc = recordBtn.ownerDocument;
    const esc = window.LayerPlayerCore.escapeHtml;
    const d = doc.createElement('dialog');
    d.className = 'video-test-dialog';
    d.innerHTML = `<div class="video-test-form">
      <div class="video-test-dialog-title">${esc(tr('takeModeTitle'))}</div>
      <p class="video-test-dialog-hint">${esc(tr('takeModeHint'))}</p>
      <div class="video-test-dialog-actions">
        <button type="button" class="video-test-btn-secondary" data-v="">${esc(tr('cancel'))}</button>
        <button type="button" class="video-test-btn-secondary" data-v="replace">${esc(tr('takeModeReplace'))}</button>
        <button type="button" class="video-test-btn-primary" data-v="merge">${esc(tr('takeModeMerge'))}</button>
      </div></div>`;
    let done = false;
    const finish = v => { if (done) return; done = true; if (d.open) d.close(); d.remove(); resolve(v || null); };
    d.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button[data-v]'); if (b) finish(b.dataset.v); });
    d.addEventListener('cancel', e => { e.preventDefault(); finish(null); }); // Échap = annuler
    doc.body.appendChild(d);
    d.showModal();
  });
  recordBtn.addEventListener('click', async () => {
    if (videoCaptureState) {
      // Fusionne avec la prise précédente (passe additive) si demandé à l'armement de CET enregistrement
      // -- voir la branche "else" ci-dessous. materializeLayerSegments accepte sans problème un mélange
      // d'événements déjà matérialisés (layer_segment de la passe précédente) et bruts (intensity_change/
      // track_play de la passe qui vient de s'arrêter) : seuls ces derniers sont (re)convertis, le reste
      // traverse tel quel -- voir son propre commentaire plus haut dans le fichier.
      const newPassEvents = stopCapture();
      lastEvents = materializeCapture(pendingBaseEvents.concat(newPassEvents));
      pendingBaseEvents = [];
      // Arrêter la capture doit vraiment arrêter la musique en cours (2026-09-16, même retour direct de
      // Jules-Antoine que pour Démarrer). 'stop-track' est l'événement global que player.js écoute déjà
      // pour arrêter n'importe quelle piste (mécanisme "une seule piste à la fois" de playThisTrack) --
      // réutilisé tel quel plutôt que de deviner l'état interne (playing) depuis l'extérieur du closure
      // de player.js, qu'aucun signal DOM fiable n'expose. Sans effet si la piste n'était déjà plus en
      // train de jouer. Couvre tous les morceaux lancés pendant la prise (04/11 : la leçon Versioning
      // passe de la rue au club en changeant de morceau, le second continuait de jouer après l'arrêt).
      new Set(newPassEvents.map(e => e.detail && e.detail.trackId).filter(Boolean))
        .forEach(id => document.dispatchEvent(new CustomEvent('stop-track', { detail: id })));
      videoEl.pause();
      recordBtn.classList.remove('recording');
      recordLabel.textContent = tr('captureStartBtn');
      countEl.textContent = captureCountText(lastEvents);
      additiveCheckbox.disabled = false;
      refreshActionButtons();
      renderAltSelect();
      renderEditableTimeline();
    } else {
      // Écraser ou passe additive : décidé ICI, au démarrage -- la case reste figée pendant tout
      // l'enregistrement (voir additiveCheckbox.disabled ci-dessous), pas de changement d'avis en cours
      // de route. Décochée ou rien à préserver (lastEvents vide) : comportement d'origine, la nouvelle
      // capture remplacera tout à l'arrêt.
      let additive = additiveCheckbox.checked && lastEvents.length > 0;
      if (stepsV2) {
        // Barre d'étapes (admin) : plus de case ; une prise existe déjà → on demande, sinon l'enregistrement démarre directement.
        additive = false;
        if (lastEvents.length > 0) {
          if (takeModeAsking) return;
          takeModeAsking = true;
          let choice = null;
          try { choice = await askTakeMode(); } finally { takeModeAsking = false; }
          if (!choice || videoCaptureState) return; // annulé (ou une prise a démarré entre-temps)
          additive = choice === 'merge';
        }
      }
      pendingBaseEvents = additive ? lastEvents.slice() : [];
      // Une passe additive DOIT repartir du tout début de la vidéo (2026-09-16, Jules-Antoine) : les
      // horaires de la passe précédente (pendingBaseEvents) sont comptés depuis t=0 -- si la nouvelle
      // passe démarrait ailleurs (ex. la vidéo laissée en cours de lecture après la passe précédente),
      // ses propres événements seraient décalés par rapport à ceux déjà acquis, et la fusion produirait
      // une frise incohérente. Pas de remise à zéro en mode écrasement -- rien à réaligner puisqu'il n'y
      // a alors qu'une seule passe.
      if (montageListen) stopMontageListen(); // une écoute en cours s'arrête : la prise joue la musique en direct
      if (versioning) versioning.stop();
      if (additive) videoEl.currentTime = 0;
      startCapture(videoEl);
      syncHistoryButtons(); renderAltSelect(); listenBtn.disabled = true;
      // Démarrer la capture lance la vidéo (geste synchrone avec le clic, sinon le navigateur refuse la lecture). Rien d'autre
      // n'est lancé : les morceaux et Sfx sont déclenchés à la main pendant la prise, et chacun est enregistré.
      videoEl.play().catch(() => {}); // ignore un refus navigateur (rare -- ex. vidéo déjà en lecture)
      recordBtn.classList.add('recording');
      recordLabel.textContent = tr('captureStopBtn');
      countEl.textContent = tr('captureInProgress');
      setExportButtonsDisabled(true);
      clearTimeout(autosaveTimer); // pas d'enregistrement pendant que la prise s'écrit
      additiveCheckbox.disabled = true;
      exportStatus.textContent = '';
      // Un nouvel export sera nécessaire pour la nouvelle prise -- l'ancien Blob n'a plus de sens.
      lastExportBlob = null;
      addToLibraryBtn.hidden = true;
      // Une nouvelle capture EN MODE ÉCRASEMENT = une nouvelle prise à sauvegarder (jamais un écrasement
      // silencieux d'une sauvegarde précédente) -- currentCaptureId reparti à zéro, un nouveau clic sur
      // Sauvegarder créera une ligne distincte plutôt que de mettre à jour l'ancienne. Une passe ADDITIVE,
      // elle, continue de construire la MÊME prise -- currentCaptureId (et son titre) sont conservés, un
      // Sauvegarder après coup met à jour la même ligne.
      // Étape 0 de la page unique (03/12, admin avec la barre d'étapes) : « Remplacer » remplace vraiment la prise du montage ouvert,
      // sans créer un second projet du même nom ; Cmd/Ctrl + Z revient à l'ancienne prise. Les autres gardent la règle ci-dessus.
      if (!additive && !stepsV2) {
        currentCaptureId = null;
        savedCaptureId = null;
        lastSavedKey = null; lastPublishedKey = null; // nouvelle prise : ni enregistrée ni publiée
        saveStatus.textContent = ''; saveStatus.dataset.state = '';
        if (versioning) versioning.refresh();
      }
      const tick = setInterval(() => {
        if (!videoCaptureState) { clearInterval(tick); return; }
        // En passe additive, on affiche la prise précédente (déjà matérialisée) ET les événements bruts
        // de la passe en cours superposés -- pour une piste touchée uniquement dans la passe précédente,
        // la frise reste fidèle à ce qui est déjà acquis ; limite connue : une piste retouchée dans LES
        // DEUX passes ne montre pas encore l'aperçu en direct de la seconde tant qu'elle n'est pas
        // matérialisée à l'arrêt (le résultat final, lui, est toujours correct).
        const liveEvents = pendingBaseEvents.concat(videoCaptureState.events);
        countEl.textContent = captureCountText(liveEvents);
        renderCaptureTimeline(timelineEl, liveEvents, false, null, laneOverrides, collapsedGroups, videoEl, timelineMarkers, laneLayout);
      }, 500);
    }
  });
  // Tête de lecture en continu pendant que la vidéo avance -- repositionne juste la ligne (pas de ré-affichage complet de la frise).
  // 12/11 : à chaque image de l'écran pendant la lecture (timeupdate n'arrive que 4 fois par seconde : la ligne sautait par à-coups),
  // dans la fenêtre où se trouve la vidéo (fenêtre détachée comprise) ; timeupdate et seeked restent pour les sauts à l'arrêt.
  let headRaf = 0, headWin = null;
  const headFrame = () => {
    headRaf = 0;
    if (disposed) return;
    positionCapturePlayhead(timelineEl, videoEl);
    if (!videoEl.paused) { headWin = videoEl.ownerDocument.defaultView || window; headRaf = headWin.requestAnimationFrame(headFrame); }
  };
  const kickHead = () => { if (!headRaf) headFrame(); };
  ['play', 'playing', 'seeked', 'timeupdate'].forEach(ev => videoEl.addEventListener(ev, kickHead));
  cleanups.push(() => { if (headRaf && headWin) headWin.cancelAnimationFrame(headRaf); headRaf = 0; });
  async function runExport(mode, keys) {
    if (mode === 'video' && fullExportLocked) return; // garde-fou : même si le bouton était réactivé à la main
    // Nom du fichier (09/11, demande de Jules-Antoine : « export-nombre » à chaque fois) : demandé AVANT l'export (il peut durer longtemps),
    // proposé d'après le nom du montage. Annuler = pas d'export. Le même nom sert de proposition si on ajoute ensuite l'export à la bibliothèque.
    const askedName = await window.LayerPitchNotify.prompt(tr('captureDownloadNamePrompt'), { inputValue: lastExportName || titleInput.value || '' });
    if (askedName === null) return;
    const fileBase = askedName.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/\.(mp4|wav)$/i, '').trim().replace(/^\.+/, '') || ('export-' + Date.now());
    lastExportName = askedName.trim();
    setExportButtonsDisabled(true);
    try {
      // Sélecteur de palier retiré du panneau le 16 septembre (retour direct de Jules-Antoine : "ça ne
      // sert à rien" -- confusion en testant, aucun palier réel n'existe encore pour lui donner du
      // sens) -- "on le garde pour les vrais réglages que personne ne verra". La mécanique de filigrane
      // dans exportCaptureVideo reste intacte, juste plus exposée en UI : figé sur 'boss' (aucun
      // filigrane) en attendant un vrai palier compositeur à brancher ici, invisible pour l'instant.
      const exportOptions = { tier: window.__lpNoWatermark ? 'boss' : 'warrior', showComposerCredit: creditCheckbox.checked, mode };
      // Versions alternatives (10/11) : on peut cocher plusieurs versions ; chacune donne son fichier (nom + « - nom de la version » si plusieurs).
      const targets = (keys && keys.length) ? keys : [activeAltId || ''];
      let blob = null;
      for (let ti = 0; ti < targets.length; ti++) {
        const st = await altExportState(targets[ti]);
        if (!st) continue;
        const prefix = targets.length > 1 ? (ti + 1) + '/' + targets.length + ' — ' : '';
        blob = await exportCaptureVideo(st.events, file, (msg) => { exportStatus.textContent = prefix + msg; }, st.laneOverrides, Object.assign({}, exportOptions, { trackMix: st.laneLayout && st.laneLayout.mix }));
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${fileBase}${targets.length > 1 ? ' - ' + st.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-') : ''}.${mode === 'audio' ? 'wav' : 'mp4'}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
      if (!blob) return;
      exportStatus.textContent = tr(mode === 'audio' ? 'captureAudioDone' : 'captureExportDone');
      // Garde le Blob pour un envoi optionnel vers la bibliothèque vidéo (voir addToLibraryBtn ci-dessous) -- distinct du téléchargement
      // local ci-dessus, jamais automatique (2026-09-16). Un export audio seul n'est pas une vidéo : rien à envoyer à la bibliothèque.
      // (06/11 : ce que les AdReels et les Projets affichent, c'est le montage lui-même, publié par « Sauvegarder / publier ».)
      if (mode === 'audio') { lastExportBlob = null; addToLibraryBtn.hidden = true; }
      else { lastExportBlob = blob; addToLibraryBtn.hidden = false; }
    } catch (e) {
      console.error(e);
      exportStatus.textContent = tr('captureExportFailed').replace('{error}', e.message);
    } finally {
      setExportButtonsDisabled(lastEvents.length === 0);
    }
  }
  // Un seul bouton « Exporter… » (09/11, demande de Jules-Antoine) : les choix (audio seul ou vidéo, crédit compositeur) se posent
  // au moment de l'export, dans ce petit dialogue, plutôt que d'encombrer la barre de commandes.
  const exportDialog = document.createElement('dialog');
  exportDialog.className = 'video-test-dialog';
  const esc = window.LayerPlayerCore.escapeHtml;
  exportDialog.innerHTML = `<form method="dialog" class="video-test-form">
      <div class="video-test-dialog-title">${esc(tr('captureExportMenuTitle'))}</div>
      <label class="atelier-export-opt"><input type="radio" name="atelierExportMode" value="audio" checked> ${esc(tr('captureExportAudioBtn'))}</label>
      <label class="atelier-export-opt"><input type="radio" name="atelierExportMode" value="copy"> ${esc(tr('captureExportCopyBtn'))}</label>
      <label class="atelier-export-opt" data-adv title="${esc(tr('captureCreditHelp'))}"><input type="checkbox" id="atelierExportCredit"> ${esc(tr('captureCreditLabel'))}</label>
      <div class="video-test-dialog-actions">
        <button type="button" class="video-test-btn-secondary" value="cancel">${esc(tr('cancel'))}</button>
        <button type="submit" class="video-test-btn-primary" value="go">${esc(tr('captureExportGoBtn'))}</button>
      </div>
    </form>`;
  panel.appendChild(exportDialog);
  // Quelles versions alternatives exporter (10/11) : rempli à l'ouverture du dialogue, masqué s'il n'y a qu'une version.
  const exportAltBox = document.createElement('div');
  exportAltBox.className = 'atelier-export-alts'; exportAltBox.hidden = true;
  exportDialog.querySelector('.video-test-dialog-actions').before(exportAltBox);
  async function altExportState(key) {
    if (!key || key === '') {
      const b = baseState();
      return { events: b.events, laneOverrides: b.laneOverrides, laneLayout: b.laneLayout, name: origName() };
    }
    if (key === activeAltId) return { events: lastEvents, laneOverrides, laneLayout, name: (altList().find(v => v.id === key) || {}).title || key };
    const v = altList().find(x => x.id === key);
    if (!v) return null;
    const mat = await versioning.alternatives.materialize(v);
    return { events: mat.events, laneOverrides: v.events ? (v.laneOverrides || {}) : baseState().laneOverrides, laneLayout: v.events ? normLayout(v.laneLayout) : baseState().laneLayout, name: v.title || key };
  }
  exportDialog.querySelector('[value="cancel"]').addEventListener('click', () => exportDialog.close('cancel'));
  function openExportDialog() {
    exportDialog.querySelector('#atelierExportCredit').checked = creditCheckbox.checked;
    const alts = altList();
    exportAltBox.hidden = alts.length === 0;
    exportAltBox.innerHTML = alts.length ? `<div class="video-test-dialog-title">${esc(tr('altExportWhich'))}</div>`
      + [{ id: '', label: origName() }].concat(alts.map((v, i) => ({ id: v.id, label: altName(v, i) })))
          .map(o => `<label class="atelier-export-opt"><input type="checkbox" data-alt-export="${esc(o.id)}" ${o.id === (activeAltId || '') ? 'checked' : ''}> ${esc(o.label)}</label>`).join('') : '';
    exportDialog.showModal();
  }
  // Un seul bouton « Publier ou télécharger… » (03/12, demande de Jules-Antoine, à la manière d'Audacity) : la différence entre les deux
  // gestes s'explique au moment de choisir. Sans enregistrement (palier), il n'y a rien à publier : le bouton reste « Exporter… ».
  const finishDialog = document.createElement('dialog');
  finishDialog.className = 'video-test-dialog atelier-finish-dialog';
  finishDialog.innerHTML = `<div class="video-test-form">
      <div class="video-test-dialog-title">${esc(tr('captureFinishTitle'))}</div>
      <div class="atelier-finish-cols">
        <div class="atelier-finish-col" data-finish="publish">
          <strong>${esc(tr('captureFinishPublishTitle'))}</strong>
          <p>${esc(tr('captureFinishPublishText'))}</p>
          <label class="atelier-export-opt" data-adv title="${esc(tr('captureCreditHelp'))}"><input type="checkbox" id="atelierPublishCredit"> ${esc(tr('captureCreditLabel'))}</label>
          <label class="atelier-export-opt" data-adv title="${esc(tr('captureKeepOldHelp'))}"><input type="checkbox" id="atelierExportKeepOld"> ${esc(tr('captureKeepOldLabel'))}</label>
        </div>
        <div class="atelier-finish-col">
          <strong>${esc(tr('captureFinishDownloadTitle'))}</strong>
          <p>${esc(tr('captureFinishDownloadText'))}</p>
          <button type="button" class="video-test-btn-secondary" value="download">${esc(tr('captureFinishDownloadBtn'))}</button>
        </div>
      </div>
      <div class="video-test-dialog-actions"><button type="button" class="video-test-btn-secondary" value="cancel">${esc(tr('cancel'))}</button></div>
    </div>`;
  panel.appendChild(finishDialog);
  updateEverywhereBtn.className = 'video-test-btn-primary';
  finishDialog.querySelector('[data-finish="publish"]').appendChild(updateEverywhereBtn);
  updateEverywhereBtn.addEventListener('click', () => { // avant la publication elle-même (branchée plus bas) : reprend les deux cases
    creditCheckbox.checked = finishDialog.querySelector('#atelierPublishCredit').checked;
    keepOldCheckbox.checked = finishDialog.querySelector('#atelierExportKeepOld').checked;
    finishDialog.close();
  });
  finishDialog.querySelector('[value="cancel"]').addEventListener('click', () => finishDialog.close());
  finishDialog.querySelector('[value="download"]').addEventListener('click', () => { finishDialog.close(); openExportDialog(); });
  if (captureCanSave && packId) exportBtn.textContent = tr('captureFinishBtn');
  exportBtn.addEventListener('click', () => {
    if (!captureCanSave || !packId) { openExportDialog(); return; }
    finishDialog.querySelector('#atelierPublishCredit').checked = creditCheckbox.checked;
    finishDialog.querySelector('#atelierExportKeepOld').checked = keepOldCheckbox.checked;
    finishDialog.showModal();
  });
  exportDialog.addEventListener('close', () => {
    if (exportDialog.returnValue !== 'go') return;
    creditCheckbox.checked = exportDialog.querySelector('#atelierExportCredit').checked;
    const keys = [...exportAltBox.querySelectorAll('[data-alt-export]')].filter(c => c.checked).map(c => c.dataset.altExport);
    runExport(exportDialog.querySelector('input[name="atelierExportMode"]:checked').value, keys.length ? keys : null);
  });
  // Dépose l'export dans la bibliothèque vidéo du compositeur (2026-09-16, voir composer_videos) --
  // action séparée et volontaire, jamais automatique après un export (un compositeur peut vouloir
  // exporter plusieurs essais avant de choisir lequel garder). Réutilise le champ "Nom de la prise"
  // déjà présent pour Sauvegarder -- même prise, même nom.
  addToLibraryBtn.addEventListener('click', async () => {
    if (!lastExportBlob || !packId) return;
    // Nom de la vidéo (6/11, demande de Jules-Antoine) : demandé à l'ajout, proposé d'après le nom de la prise ; renommable ensuite
    // dans la bibliothèque. Annuler = on n'envoie rien.
    const exportName = await window.LayerPitchNotify.prompt(tr('captureExportNamePrompt'), { inputValue: lastExportName || titleInput.value || '' });
    if (exportName === null) return;
    addToLibraryBtn.disabled = true;
    exportStatus.textContent = tr('captureAddingToLibrary');
    try {
      const videoId = await saveExportToVideoLibrary(lastExportBlob, packId, exportName.trim(), videoEl.duration || null, undefined, (msg) => { exportStatus.textContent = msg; });
      // (Vidéo complète : à télécharger ou publier ailleurs. Les pages LayerPitch, elles, jouent la vidéo muette du montage et le son de
      // chaque version : voir « Mettre à jour la vidéo partout ».)
      exportStatus.textContent = tr('captureAddedToLibrary');
      addToLibraryBtn.hidden = true; // évite un second envoi du même export
    } catch (e) {
      console.error(e);
      exportStatus.textContent = tr('captureAddToLibraryFailed').replace('{error}', e.message);
    } finally {
      addToLibraryBtn.disabled = false;
    }
  });
  // « Mettre à jour la vidéo partout » (21/10) : après une retouche, refait l'export rapide (image d'origine + nouveau son, sans
  // incrustation, quelques secondes), le dépose dans la bibliothèque et y relie le montage avec ses nouvelles étiquettes. Partout où le
  // montage est affiché (AdReels, espace Projet), la nouvelle vidéo et la nouvelle étiquette apparaissent, sans rien republier.
  // Vidéo muette une fois + un son par version (21/10, migration 20261021040000) : la première publication d'un montage range sa vidéo
  // muette (l'image d'origine sans son) ; ensuite, chaque export n'est plus qu'un fichier son (+ étiquettes), joué sur cette image.
  // Un seul envoi à la fois par montage : une publication lancée pendant l'envoi automatique (plus bas) attend le même.
  const basePending = new Map();
  function ensureMontageBase(onStatus, replace) {
    const captureId = savedCaptureId;
    if (basePending.has(captureId)) { onStatus(tr('captureMakingSilentVideo')); return basePending.get(captureId); }
    const montageTitle = titleInput.value || file.name;
    const run = (async () => {
      const client = window.LayerPitchSupabaseClient.getClient();
      const cur = await client.rpc('video_capture_base', withStudio({ p_capture_id: captureId }));
      if (!replace && !cur.error && cur.data) return cur.data;
      onStatus(tr('captureMakingSilentVideo'));
      const blob = await makeSilentVideo(file, onStatus);
      const id = await saveExportToVideoLibrary(blob, packId, montageTitle + ' — ' + tr('captureSilentVideoSuffix'), videoEl.duration || null, 'capture_base', onStatus);
      const { error } = await client.rpc('set_video_capture_base', withStudio({ p_capture_id: captureId, p_video_id: id }));
      if (error) throw error;
      return id;
    })().finally(() => basePending.delete(captureId));
    basePending.set(captureId, run);
    return run;
  }
  // Image du montage gardée en ligne DÈS le choix de la vidéo (01/12, retour de Jules-Antoine : un projet jamais publié n'avait aucune
  // image, il fallait retrouver le fichier sur son disque). Envoi en arrière-plan de la même copie sans le son que la publication.
  // Jamais sur un montage déjà publié. Admin seulement, comme la relecture depuis la bibliothèque.
  const mayKeepPicture = !!window.__lpCaptureIsAdmin && captureCanSave && !!packId && !(typeof atelierParams !== 'undefined' && atelierParams.has('tuto'));
  const pictureStatus = document.getElementById('videoCapturePictureStatus');
  const setPictureStatus = text => { pictureStatus.hidden = !text; pictureStatus.textContent = text; };
  const warnLeave = e => { e.preventDefault(); e.returnValue = ''; };
  async function keepMontagePicture(capture, published) {
    if (!mayKeepPicture || published) return;
    const sameVideo = capture.videoFilename === file.name;
    // Autre nom de fichier : seulement si la vidéo a été choisie pour CE montage (pas un autre montage pris dans la liste).
    if (!sameVideo && capture.id !== opts.montageId) return;
    const client = window.LayerPitchSupabaseClient.getClient();
    try {
      const cur = await client.rpc('video_capture_base', withStudio({ p_capture_id: capture.id }));
      if (cur.error || (cur.data && sameVideo) || savedCaptureId !== capture.id) return;
      if (!sameVideo) { // le montage retient la vidéo choisie
        const st = baseState();
        await saveVideoCapture(packId, capture.id, st.title, file.name, st.events, st.laneOverrides, st.collapsedGroups, st.markers, st.laneLayout);
      }
      if (opts.fromLibrary) { // déjà en ligne : on oublie seulement l'image de la vidéo précédente
        if (cur.data) await client.rpc('set_video_capture_base', withStudio({ p_capture_id: capture.id, p_video_id: null }));
        return;
      }
      window.addEventListener('beforeunload', warnLeave);
      await ensureMontageBase(msg => setPictureStatus(msg), !!cur.data);
      setPictureStatus(tr('capturePictureKept'));
    } catch (e) {
      console.error(e);
      setPictureStatus(tr('capturePictureFailed').replace('{error}', e.message));
    } finally {
      window.removeEventListener('beforeunload', warnLeave);
    }
  }
  async function publishMontageSound(events, title) {
    const onStatus = (msg) => { exportStatus.textContent = msg; };
    await ensureMontageBase(onStatus);
    const exportOptions = { tier: window.__lpNoWatermark ? 'boss' : 'warrior', showComposerCredit: creditCheckbox.checked, mode: 'audio' };
    const wav = await exportCaptureVideo(events, file, onStatus, laneOverrides, exportOptions);
    onStatus(tr('captureEncodingSound'));
    const sound = await encodeSoundForLibrary(wav, onStatus);
    onStatus(tr('captureAddingToLibrary'));
    return saveExportToVideoLibrary(sound, packId, title || '', videoEl.duration || null, 'capture_audio', onStatus);
  }
  // --- Enregistrement automatique et publication du montage (06/11, décidé avec Jules-Antoine) -------------------------------------
  // Plus de bouton « Sauvegarder » : toute retouche (prise, frise, noms, repères, titre) est enregistrée toute seule, sans geste, une
  // seconde et demie après la dernière modification. La clé d'état (captureStateKey) évite de renvoyer ce qui n'a pas changé (chargement,
  // retouche annulée). Boss seulement (captureCanSave) : le serveur refuse l'enregistrement des autres paliers.
  // Publication : « tout enregistrer » du Backstage demande à l'atelier de terminer le montage (message finishMontage, voir
  // 20-demarrage-atelier.js) ; dans le studio (pas de bouton global), « Publier le montage » fait la même chose à la main.
  const captureStateKey = () => JSON.stringify({ e: lastEvents, l: laneOverrides, g: collapsedGroups, m: timelineMarkers, y: laneLayout, t: titleInput.value });
  const creditNameForCues = () => (creditCheckbox.checked && window.__lpCaptureLibrary && window.__lpCaptureLibrary.composerName) || '';
  const soundKey = () => JSON.stringify({ e: baseState().events, l: baseState().laneOverrides, c: creditNameForCues() }); // ce qui change le son et les étiquettes publiés
  const montageNeedsPublish = () => captureCanSave && !!packId && ((baseState().events.length > 0 && soundKey() !== lastPublishedKey) || !!(versioning && versioning.hasPending && versioning.hasPending()));
  const hostPublishes = typeof atelierEmbedded !== 'undefined' && atelierEmbedded && !atelierAsStudio; // composeur dans le Backstage : son bouton global publie
  const setSaveState = (state, text) => { saveStatus.dataset.state = state; saveStatus.textContent = text; };
  function scheduleAutosave() {
    if (!captureCanSave || !packId) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { saveCaptureNow().catch(() => { /* déjà affiché dans la zone d'état */ }); }, 1500);
  }
  // Enregistrement raté (audit robustesse I4, 8/12) : nouvel essai tout seul, bandeau rouge tant que ce n'est pas enregistré, et question du
  // navigateur avant de fermer ou de quitter l'onglet tant qu'une retouche (ou une prise en cours) n'est pas en base.
  const SAVE_RETRY_MS = 10000, SAVE_RETRY_MAX_MS = 60000; // 10 s, puis de plus en plus espacé jusqu'à 1 minute (session expirée, montage supprimé ailleurs : inutile de marteler)
  let retryDelay = SAVE_RETRY_MS;
  const inTuto = typeof atelierParams !== 'undefined' && atelierParams.has('tuto');
  let retryTimer = 0;
  let unsavedBanner = null;
  const montageUnsaved = () => captureCanSave && !!packId && !inTuto && (!!videoCaptureState || ((lastEvents.length > 0 || !!savedCaptureId) && captureStateKey() !== lastSavedKey));
  function clearSaveFailure() {
    clearTimeout(retryTimer); retryDelay = SAVE_RETRY_MS;
    if (unsavedBanner) { unsavedBanner.remove(); unsavedBanner = null; }
  }
  function retrySave() {
    clearTimeout(retryTimer);
    if (disposed) return;
    if (videoCaptureState) { retryTimer = setTimeout(retrySave, retryDelay); return; } // pas pendant qu'une prise s'écrit
    saveCaptureNow().catch(() => { /* le bandeau reste, un nouvel essai est programmé */ });
  }
  function showSaveFailure(message) {
    if (disposed || inTuto) return;
    if (!unsavedBanner) {
      unsavedBanner = document.createElement('div');
      unsavedBanner.className = 'atelier-unsaved';
      unsavedBanner.setAttribute('role', 'alert');
      unsavedBanner.innerHTML = '<span></span><button type="button"></button>';
      unsavedBanner.querySelector('button').addEventListener('click', retrySave);
      document.body.appendChild(unsavedBanner);
    }
    unsavedBanner.querySelector('span').textContent = tr('captureUnsavedBanner').replace('{error}', message);
    unsavedBanner.querySelector('button').textContent = tr('captureRetryNow');
    clearTimeout(retryTimer);
    retryTimer = setTimeout(retrySave, retryDelay);
    retryDelay = Math.min(SAVE_RETRY_MAX_MS, retryDelay * 2);
  }
  const warnUnsaved = e => { if (montageUnsaved()) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', warnUnsaved);
  window.addEventListener('online', onBackOnline);
  function onBackOnline() { if (unsavedBanner) retrySave(); }
  cleanups.push(() => { window.removeEventListener('beforeunload', warnUnsaved); window.removeEventListener('online', onBackOnline); clearSaveFailure(); });
  async function saveCaptureNow() {
    if (autosaveRunning) { try { await autosaveRunning; } catch (e) { /* l'erreur a été montrée ; on réessaie ci-dessous */ } }
    // Frise vidée (audit M6) : enregistrée si le montage existe déjà en base, sinon rien à enregistrer.
    if (!captureCanSave || !packId || (!lastEvents.length && !savedCaptureId)) { clearSaveFailure(); return; }
    const key = captureStateKey();
    if (key === lastSavedKey) { clearSaveFailure(); return; }
    autosaveRunning = (async () => {
      setSaveState('saving', tr('captureSaving'));
      try {
        if (activeAltId && versioning) {
          // Sur une version alternative : l'enregistrement va dans la ligne de cette version (frise complète), pas dans le montage.
          const altId = activeAltId;
          await versioning.alternatives.saveAlt(altId, { events: lastEvents, laneOverrides, collapsedGroups, markers: timelineMarkers, laneLayout });
          if (altId === activeAltId) lastSavedKey = key;
          clearSaveFailure();
          setSaveState('saved', tr(hostPublishes ? 'captureSavedAutoHost' : 'captureSavedAutoStudio'));
          return;
        }
        if (!currentCaptureId) {
          currentCaptureId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2));
        }
        await saveVideoCapture(packId, currentCaptureId, titleInput.value, file.name, lastEvents, laneOverrides, collapsedGroups, timelineMarkers, laneLayout);
        lastSavedKey = key;
        clearSaveFailure();
        setSaveState('saved', tr(hostPublishes ? 'captureSavedAutoHost' : 'captureSavedAutoStudio'));
        refreshLoadOptions();
        if (versioning && versioning.syncIngredients) versioning.syncIngredients();
        if (savedCaptureId !== currentCaptureId) {
          savedCaptureId = currentCaptureId; if (versioning) versioning.refresh(); renderExportHistory(); refreshCoverRow();
          keepMontagePicture({ id: savedCaptureId, videoFilename: file.name }, false); // en arrière-plan
        }
      } catch (e) {
        console.error(e);
        setSaveState('error', tr('captureSaveFailed').replace('{error}', e.message));
        showSaveFailure(e.message);
        throw e;
      }
    })();
    try { await autosaveRunning; } finally { autosaveRunning = null; }
  }
  titleInput.addEventListener('input', scheduleAutosave);
  titleInput.addEventListener('input', () => { if (typeof renderAltSelect === 'function') renderAltSelect(); }); // le menu des versions montre le nom de la version n° 1 en direct
  // Un seul nom : renommer le montage renomme aussi sa vidéo muette dans la bibliothèque vidéo (« <nom> — montage »), à la sortie du champ.
  titleInput.addEventListener('change', async () => {
    try {
      const name = titleInput.value.trim();
      if (!name) { titleInput.value = defaultMontageName; scheduleAutosave(); return; }
      await saveCaptureNow();
      if (!savedCaptureId) return;
      const client = window.LayerPitchSupabaseClient.getClient();
      const cur = await client.rpc('video_capture_base', withStudio({ p_capture_id: savedCaptureId }));
      if (cur.error || !cur.data) return;
      await client.rpc('rename_video', withStudio({ p_id: cur.data, p_title: name + ' — ' + tr('captureSilentVideoSuffix') }));
    } catch (e) { console.warn('LayerPitch — renommage de la vidéo muette :', e); }
  });
  // Publie le montage : son (+ image muette la première fois) et étiquettes, reliés au montage ; les AdReels et les Projets qui l'affichent
  // le montrent aussitôt, sans rien republier. Renvoie 'none' (rien à publier) ou 'done'. force : republier même sans changement.
  async function publishMontageNow(opts) {
    opts = opts || {};
    if (!captureCanSave || !packId) return 'none';
    if (publishRunning) return publishRunning;
    clearTimeout(autosaveTimer);
    publishRunning = (async () => {
      await saveCaptureNow(); // ce qui est publié est toujours ce qui est enregistré
      if (!savedCaptureId || !baseState().events.length) return 'none';
      const key = soundKey();
      if (!opts.force && key === lastPublishedKey) return 'none';
      const videoId = await publishMontageSound(baseState().events, baseState().title);
      const { data, error } = await window.LayerPitchSupabaseClient.getClient().rpc('set_video_capture_export', withStudio({ p_capture_id: savedCaptureId, p_video_id: videoId, p_cues: buildCaptureCues(baseState().events, baseState().laneOverrides, creditNameForCues()), p_keep_old: keepOldCheckbox.checked }));
      if (error) throw error;
      await r2DeleteRemovedVideos(data && data.removed); // exports trop anciens (au-delà de 3) ou ancienne vidéo non gardée
      lastPublishedKey = key;
      renderExportHistory();
      return 'done';
    })();
    try { return await publishRunning; } finally { publishRunning = null; }
  }
  // Le montage, puis ses versions enregistrées qui ont changé (09/11) : un seul geste publie tout ce qui concerne ce montage.
  async function publishEverythingNow(opts) {
    const r = await publishMontageNow(opts);
    const n = versioning && versioning.publishPending ? await versioning.publishPending(opts) : 0;
    return (r === 'done' || n > 0) ? 'done' : 'none';
  }
  updateEverywhereBtn.addEventListener('click', async () => {
    if (!lastEvents.length || !packId) return;
    updateEverywhereBtn.disabled = true; setExportButtonsDisabled(true);
    try {
      await publishEverythingNow({ force: true });
      exportStatus.textContent = tr('captureUpdatedEverywhere');
    } catch (e) {
      console.error(e);
      exportStatus.textContent = tr('captureExportFailed').replace('{error}', e.message);
    } finally {
      updateEverywhereBtn.disabled = false; setExportButtonsDisabled(lastEvents.length === 0);
    }
  });
  // Dans le Backstage, le bouton global « Sauvegarder / publier » publie aussi, mais l'étape « Publier » garde son propre bouton (13/11, retour de
  // Jules-Antoine : « pas clair » sans). Doublon voulu ; seule la case « garder l'ancien » reste cachée.
  if (hostPublishes || !captureCanSave) document.getElementById('videoCaptureKeepOldLabel').hidden = true;
  if (!captureCanSave) updateEverywhereBtn.hidden = true;
  // Appelée par 20-demarrage-atelier.js quand le Backstage demande de terminer le montage ; 'none' : rien à publier.
  window.__lpFinishMontage = async () => {
    setExportButtonsDisabled(true);
    try {
      const r = await publishEverythingNow();
      if (r === 'done') exportStatus.textContent = tr('captureUpdatedEverywhere');
      return r;
    } catch (e) {
      console.error(e);
      exportStatus.textContent = tr('captureExportFailed').replace('{error}', e.message);
      throw e;
    } finally {
      setExportButtonsDisabled(lastEvents.length === 0);
    }
  };
  window.__lpAtelierBusy = () => !!videoCaptureState || basePending.size > 0; // prise ou envoi de l'image en cours : l'atelier ne se recharge pas
  window.__lpFlushAutosave = async () => { clearTimeout(autosaveTimer); await saveCaptureNow(); }; // avant un rechargement (pack republié)
  window.__lpDisposeMontage = () => {
    disposed = true;
    clearTimeout(autosaveTimer);
    if (montageListen) stopMontageListen();
    window.__lpFinishMontage = null; window.__lpDisposeMontage = null; window.__lpAtelierBusy = null; window.__lpFlushAutosave = null;
    window.__lpRerenderVersioning = null; window.__lpReloadZones = null;
    cleanups.splice(0).forEach(fn => { try { fn(); } catch (e) { console.warn('LayerPitch — fermeture du panneau :', e); } });
  };
  // Prise chargée (depuis la liste, ou montage « détaché » d'une version vidéo) : elle devient la prise en cours.
  function applyLoadedCapture(capture) {
    activeAltId = null; baseSnap = null; titleInput.disabled = false; // un autre montage : on repart de sa version n° 1
    currentCaptureId = capture.id;
    savedCaptureId = capture.id;
    refreshCoverRow();
    setTimeout(renderExportHistory, 0); // historique des exports de ce montage
    lastEvents = capture.events || [];
    laneOverrides = capture.laneOverrides || {};
    collapsedGroups = capture.collapsedGroups || {};
    timelineMarkers = Array.isArray(capture.markers) ? capture.markers.map(m => Object.assign({}, m)) : []; // copie : la frise les modifie sur place
    laneLayout = normLayout(capture.laneLayout);
    titleInput.value = capture.title || defaultMontageName;
    // Prise tout juste chargée : rien à enregistrer. Déjà publiée (elle a une vidéo exportée) : rien à publier tant qu'on ne la retouche pas.
    // (Avant le 01/12 on regardait son image : elle existe désormais dès le choix de la vidéo, publiée ou non.)
    lastSavedKey = captureStateKey();
    lastPublishedKey = null;
    setPictureStatus('');
    { const loadedId = capture.id, loadedSound = soundKey();
      listVideoCaptures(packId).then(list => {
        const row = list.find(c => c.id === loadedId);
        if (!row || currentCaptureId !== loadedId) return;
        if (row.lastExportVideoId && lastPublishedKey === null) lastPublishedKey = loadedSound;
        keepMontagePicture(capture, !!row.lastExportVideoId);
      }).catch(e => console.warn('LayerPitch — état du montage :', e)); }
    setSaveState('', '');
    countEl.textContent = captureCountText(lastEvents);
    memoMarkers();
    refreshActionButtons();
    historyReset();
    renderEditableTimeline();
    // La vidéo elle-même n'est jamais sauvegardée (voir la migration) -- seul son nom d'origine permet
    // de vérifier qu'on a bien réimporté le bon fichier avant de faire confiance aux horaires chargés.
    saveStatus.textContent = capture.videoFilename && capture.videoFilename !== file.name
      ? tr('captureLoadedVideoMismatch').replace('{video}', capture.videoFilename)
      : tr('captureLoaded');
    if (versioning) versioning.refresh();
  }
  loadSelect.addEventListener('change', () => { loadBtn.disabled = !loadSelect.value; });
  loadBtn.addEventListener('click', async () => {
    if (!loadSelect.value) return;
    loadBtn.disabled = true;
    try { clearTimeout(autosaveTimer); await saveCaptureNow(); } // la retouche en cours est enregistrée avant d'ouvrir un autre montage
    catch (e) { loadBtn.disabled = false; window.LayerPitchNotify.error(tr('captureUnsavedKeepOpen')); return; }
    saveStatus.textContent = tr('captureLoading');
    try {
      applyLoadedCapture(await loadVideoCapture(loadSelect.value));
    } catch (e) {
      console.error(e);
      saveStatus.textContent = tr('captureLoadFailed').replace('{error}', e.message);
    } finally {
      loadBtn.disabled = false;
    }
  });
  async function refreshLoadOptions() {
    if (!packId) return;
    try {
      const captures = await listVideoCaptures(packId);
      const current = loadSelect.value;
      // Un montage sans nom : « Montage N », N = rang de création (jamais « Sans titre »).
      const untitledRank = c => captures.filter(q => !q.title && (q.createdAt || q.updatedAt) <= (c.createdAt || c.updatedAt)).length;
      loadSelect.innerHTML = `<option value="">${tr('captureLoadOptionDefault')}</option>` + captures.map(c =>
        `<option value="${c.id}">${window.LayerPlayerCore.escapeHtml(c.title || tr('captureDefaultName').replace('{n}', String(Math.max(1, untitledRank(c)))))} — ${new Date(c.updatedAt).toLocaleString()}</option>`
      ).join('');
      loadSelect.value = captures.some(c => c.id === current) ? current : '';
      loadSelect.disabled = captures.length === 0;
      loadBtn.disabled = !loadSelect.value;
    } catch (e) {
      console.error('Échec de la liste des prises sauvegardées', e);
    }
  }
  // « Charger une prise » (le menu + « Charger ») ouvrait un AUTRE montage : c'est exactement ce que fait la colonne « Projets » du Backstage.
  // Dans le Backstage il est donc masqué (11/11, retour de Jules-Antoine : « je n'ai toujours pas compris à quoi ça sert »). Il reste pour l'atelier seul.
  if (typeof atelierEmbedded !== 'undefined' && atelierEmbedded && !atelierAsStudio) { loadSelect.hidden = true; loadBtn.hidden = true; }
  // Hors Boss : pas d'enregistrement de montage (barre masquée, explication à la place).
  if (!captureCanSave) {
    [loadSelect, loadBtn, titleInput].forEach(el => { el.hidden = true; });
    saveStatus.textContent = tr(captureLevel === 'edit' ? 'captureSaveTierNoteWarrior' : 'captureSaveTierNoteRookie');
  } else {
    refreshLoadOptions();
  }
  // Versioning (26/09) : les versions vidéo d'un montage -- même montage rejoué sur d'autres morceaux / Sfx
  // (capture-retarget.js, capture-versioning.js). Droit lu dans la matrice (28/09) : Boss = versions enregistrées
  // (rattachées au montage sauvegardé) ; Warrior = versions de la séance, gardées en mémoire, perdues à la fermeture.
  // Feu vert 'versioning' : admin seulement d'ici là ; les fonctions serveur le vérifient aussi.
  const versioningHost = document.getElementById('videoCaptureVersioning');
  const versioningLevel = window.__lpVersioningLevel;
  if (versioningLevel && window.LayerCaptureVersioning) {
    versioningHost.hidden = false;
    versioning = window.LayerCaptureVersioning.mount(versioningHost, {
      sessionOnly: versioningLevel !== 'saved',
      tr, videoEl, fetchBytes: fetchAsUint8Array, fullExportLocked,
      library: capturePackLibrary(), otherPacks: (window.__lpCaptureLibrary.otherPacks || []),
      extraPackContent: (pid) => { const L = window.__lpCaptureLibrary, pk = (L.otherPacks || []).find(x => x.id === pid); if (!pk) return null;
        const t = new Set(pk.trackIds), sx = new Set(pk.sfxIds); return { tracks: (L.library || []).filter(x => t.has(x.id)), sfx: (L.sfxLibrary || []).filter(x => sx.has(x.id)) }; },
      // Remarques du client (9/11) : drapeaux bleus sur la frise de l'atelier, mis à jour avec le panneau Versioning.
      // Redessinée seulement si les drapeaux ont changé : chaque enregistrement relit les remarques, et redessiner à chaque fois refermait
      // le détail du bloc ou le nom de piste en cours de saisie (12/11).
      onReviewComments: marks => {
        if (JSON.stringify(marks) === JSON.stringify(timelineEl.__vctReviewMarks || [])) return;
        timelineEl.__vctReviewMarks = marks;
        if (videoCaptureState) return; // pendant une prise, la frise en direct se redessine toute seule
        try { renderEditableTimeline(); } catch (e) { /* frise pas encore prête */ }
      },
      findTrack: findCaptureTrack, findSfx: findCaptureSfx,
      getEvents: () => baseState().events, onVersionsChanged: () => renderAltSelect(), getCaptureId: () => (versioningLevel === 'saved' ? savedCaptureId : 'session'), getCaptureTitle: () => titleInput.value,
      exportEvents: (events, mode, onProgress, lane) => exportCaptureVideo(events, file, onProgress, lane || baseState().laneOverrides, { tier: window.__lpNoWatermark ? 'boss' : 'warrior', showComposerCredit: creditCheckbox.checked, mode }),
      saveToLibrary: (blob, title) => saveExportToVideoLibrary(blob, packId, title, videoEl.duration || null),
      cuesOf: (events, lane) => buildCaptureCues(events, lane || baseState().laneOverrides, creditNameForCues()), // étiquettes rangées avec la vidéo d'une version (21/10)
      publishMontage: () => publishMontageNow(), // « Envoyer au client » : la version n° 1 est publiée d'abord
      getSoundKey: soundKey, onProgress: (msg) => { exportStatus.textContent = msg; }, // publication automatique des versions (09/11)
      keepOld: () => keepOldCheckbox.checked, // garder ou non l'ancienne vidéo d'une version dans l'historique
      publishVersion: (events, title) => publishMontageSound(events, title), // une version publiée = un son, joué sur la vidéo muette
      afterExport: (result) => { r2DeleteRemovedVideos(result && result.removed); renderExportHistory(); },
      // « Détacher » : la version devient un montage indépendant (sauvegardé tout de suite), ouvert à la place de celui-ci.
      detach: async (events, title) => {
        const id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2));
        await saveVideoCapture(packId, id, title, file.name, events, {}, collapsedGroups, timelineMarkers, laneLayout);
        applyLoadedCapture({ id, title, videoFilename: file.name, events, laneOverrides: {}, collapsedGroups, markers: timelineMarkers.map(m => Object.assign({}, m)), laneLayout: normLayout(laneLayout) });
        saveStatus.textContent = tr('versioningDetachedLoaded');
        refreshLoadOptions();
      },
    });
    window.__lpRerenderVersioning = () => { if (versioning && versioning.render) versioning.render(); };
    capturePanelVersioning = versioning;
    // Une seule musique à la fois (05/11, retour de Jules-Antoine : les deux se superposaient) : tout bouton du Versioning (créer une
    // version, l'écouter…) arrête d'abord l'écoute du montage.
    versioningHost.addEventListener('click', e => { if (montageListen && e.target.closest && e.target.closest('[data-act]')) stopMontageListen(); }, true);
  }
  // ---- Versions alternatives (10/11) : menu déroulant dans l'en-tête, comme les prises d'une région dans Logic, mais pour tout le montage ----
  const altSelect = document.getElementById('videoAltSelect');
  let altBusy = false; // une opération sur les versions alternatives en cours (voir le menu plus bas)
  const altList = () => (versioning && versioning.alternatives ? versioning.alternatives.list() : []);
  // La version n° 1 porte le nom du montage : le renommer la renomme partout (menu, export, AdReels, Projets, relecture).
  const origName = () => (baseState().title || '').trim() || tr('altOriginal');
  const altName = (v, i) => v.title || tr('altDefaultName').replace('{n}', String(i + 2));
  // Vignette du montage (19/11) : une image par montage, lue partout où il est affiché. Prise sur l'image de la vidéo (à la tête de lecture)
  // ou importée ; visible dès que le montage est enregistré (Boss, comme l'enregistrement lui-même).
  const coverRow = document.getElementById('atelierCoverRow');
  let coverUrl = null, coverFor = null, coverBusy = false;
  const coverEsc = window.LayerPlayerCore.escapeHtml;
  function renderCoverRow() {
    if (!coverRow) return;
    coverRow.innerHTML = `<span class="atelier-cover-label">${coverEsc(tr('captureCoverLabel'))}</span>
      ${coverUrl ? `<img class="atelier-cover-thumb" src="${coverEsc(coverUrl)}" alt="">` : `<span class="atelier-cover-none">${coverEsc(tr('captureCoverNone'))}</span>`}
      <button type="button" class="video-capture-download-btn" id="atelierCoverFrame" title="${coverEsc(tr('captureCoverFrameHelp'))}" ${coverBusy ? 'disabled' : ''}>${coverEsc(tr('captureCoverFrame'))}</button>
      <button type="button" class="video-capture-download-btn" id="atelierCoverImport" ${coverBusy ? 'disabled' : ''}>${coverEsc(tr('captureCoverImport'))}</button>
      ${coverUrl ? `<button type="button" class="video-capture-download-btn" id="atelierCoverRemove" ${coverBusy ? 'disabled' : ''}>${coverEsc(tr('captureCoverRemove'))}</button>` : ''}
      <span class="atelier-cover-status" id="atelierCoverStatus"></span>`;
    const st = msg => { const el = document.getElementById('atelierCoverStatus'); if (el) el.textContent = msg || ''; };
    const run = async (work, doneKey) => {
      const id = savedCaptureId; if (!id || coverBusy) return;
      coverBusy = true; renderCoverRow(); st(tr('captureCoverBusy'));
      try { coverUrl = await work(id); coverFor = id; renderCoverRow(); st(tr(doneKey)); }
      catch (e) { console.error(e); coverBusy = false; renderCoverRow(); st(tr('captureCoverFailed').replace('{error}', e.message || e)); return; }
      coverBusy = false; renderCoverRow(); st(tr(doneKey));
    };
    const fr = document.getElementById('atelierCoverFrame');
    if (fr) fr.onclick = () => run(async id => {
      const w = videoEl.videoWidth, h = videoEl.videoHeight; if (!w || !h) throw new Error('image de la vidéo indisponible');
      const scale = Math.min(1, 1280 / w), cv = document.createElement('canvas'); cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
      cv.getContext('2d').drawImage(videoEl, 0, 0, cv.width, cv.height);
      const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.85)); if (!blob) throw new Error('image illisible');
      return uploadMontageCover(id, blob, 'jpg');
    }, 'captureCoverSaved');
    const im = document.getElementById('atelierCoverImport');
    if (im) im.onclick = () => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
      inp.onchange = () => {
        const f = inp.files && inp.files[0]; if (!f) return;
        const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[f.type];
        if (!ext) return st(tr('captureCoverNotImage'));
        run(id => uploadMontageCover(id, f, ext), 'captureCoverSaved');
      };
      inp.click();
    };
    const rm = document.getElementById('atelierCoverRemove');
    if (rm) rm.onclick = () => run(async id => { await clearMontageCover(id); return null; }, 'captureCoverRemoved');
  }
  async function refreshCoverRow() {
    if (!coverRow) return;
    const on = captureCanSave && !!savedCaptureId && !disposed; // ouvert à tous les comptes qui enregistrent leurs montages (19/11)
    coverRow.hidden = !on;
    if (!on || coverFor === savedCaptureId) return;
    const id = savedCaptureId; coverFor = id; coverUrl = null; renderCoverRow();
    const r = await window.LayerPitchSupabaseClient.getClient().rpc('get_video_capture_cover', withStudio({ p_capture_id: id })).catch(() => ({ error: true }));
    if (savedCaptureId !== id) return; // un autre montage a été ouvert entre-temps
    coverUrl = r && !r.error && r.data ? r.data : null; renderCoverRow();
  }
  function renderAltSelect() {
    if (!altSelect) return;
    const on = !!(versioning && versioningLevel === 'saved' && savedCaptureId && captureCanSave);
    altSelect.hidden = !on;
    const grp = document.getElementById('videoAltGroup'); if (grp) grp.hidden = !on; // le groupe (cadre + libellé) n'apparaît qu'avec le menu des versions
    if (!on) return;
    const esc = window.LayerPlayerCore.escapeHtml;
    altSelect.innerHTML = `<option value="">${esc(origName())}</option>` + altList().map((v, i) => `<option value="${esc(v.id)}">${esc(altName(v, i))}</option>`).join('')
      + `<option disabled>──────────</option><option value="__new">${esc(tr('altNew'))}</option><option value="__rename">${esc(tr('altRename'))}</option>` + (activeAltId ? `<option value="__delete">${esc(tr('altDelete'))}</option>` : '');
    const pl = document.getElementById('videoAltPropagate'); if (pl) pl.hidden = altList().length === 0;
    const rb = document.getElementById('videoAltRefBtn'); if (rb) rb.hidden = altList().length === 0;
    altSelect.value = activeAltId || '';
    altSelect.disabled = !!videoCaptureState || altBusy;
    // Bloqué : on le dit (grisé + info-bulle) au lieu de laisser un menu qui ne répond pas.
    altSelect.title = altSelect.disabled ? (videoCaptureState ? tr('altBlockedTake') : tr('altBlockedBusy')) : tr('altSelectTitle');
  }
  async function switchAlt(id) {
    id = id || null;
    if (id === activeAltId || videoCaptureState) return;
    if (montageListen) stopMontageListen();
    if (versioning && versioning.stop) versioning.stop();
    clearTimeout(autosaveTimer);
    try { await saveCaptureNow(); } catch (e) { renderAltSelect(); return; } // la retouche en cours est enregistrée avant de changer de version
    const alts = versioning.alternatives;
    let next;
    if (id) {
      const v = alts.list().find(x => x.id === id);
      if (!v) { renderAltSelect(); return; }
      saveStatus.textContent = tr('captureLoading');
      const mat = await alts.materialize(v);
      const from = baseSnap || workState();
      const own = !!v.events;
      next = { events: mat.events,
        laneLayout: normLayout(own ? v.laneLayout : from.laneLayout),
        laneOverrides: JSON.parse(JSON.stringify(own ? (v.laneOverrides || {}) : from.laneOverrides)),
        collapsedGroups: JSON.parse(JSON.stringify(own ? (v.collapsedGroups || {}) : from.collapsedGroups)),
        markers: JSON.parse(JSON.stringify(own ? (v.markers || []) : from.markers)) };
      if (!baseSnap) baseSnap = workState();
    } else { next = baseSnap; baseSnap = null; }
    lastEvents = next.events; laneOverrides = next.laneOverrides; collapsedGroups = next.collapsedGroups; timelineMarkers = next.markers; laneLayout = normLayout(next.laneLayout);
    if (!id && next.title != null) titleInput.value = next.title;
    activeAltId = id;
    titleInput.disabled = !!id;
    lastSavedKey = captureStateKey();
    setSaveState('', '');
    countEl.textContent = captureCountText(lastEvents);
    memoMarkers();
    refreshActionButtons();
    historyReset();
    renderEditableTimeline();
    renderAltSelect();
  }
  async function newAlt() {
    if (!savedCaptureId) return;
    try { await saveCaptureNow(); } catch (e) { return; }
    const alts = versioning.alternatives;
    let n = alts.list().length + 2, title;
    const names = new Set(alts.list().map(v => v.title));
    do { title = tr('altDefaultName').replace('{n}', String(n++)); } while (names.has(title));
    const copy = o => JSON.parse(JSON.stringify(o));
    const id = alts.newId();
    try {
      await alts.createAlt(id, title, { events: copy(lastEvents), laneOverrides: copy(laneOverrides), collapsedGroups: copy(collapsedGroups), markers: copy(timelineMarkers), laneLayout: copy(laneLayout) });
    } catch (e) { console.error(e); saveStatus.textContent = tr('captureSaveFailed').replace('{error}', e.message); renderAltSelect(); return; }
    await switchAlt(id);
  }
  async function renameAlt() {
    if (!activeAltId) { titleInput.focus(); titleInput.select(); return; } // la version n° 1 porte le nom du montage
    const v = altList().find(x => x.id === activeAltId);
    const name = await window.LayerPitchNotify.prompt(tr('altRenamePrompt'), { inputValue: v ? v.title : '' });
    if (!name || !name.trim()) return;
    try { await versioning.alternatives.rename(activeAltId, name.trim()); } catch (e) { console.error(e); saveStatus.textContent = tr('captureSaveFailed').replace('{error}', e.message); }
    renderAltSelect();
  }
  // Marqueurs de référence (11/11, idée de Jules-Antoine) : on choisit la version dont on reprend les marqueurs, et si on les AJOUTE à ceux de la version
  // affichée (ceux qu'elle n'a pas déjà, retrouvés par identifiant) ou si on les REMPLACE. Annulable (Cmd/Ctrl + Z).
  async function referenceMarkers() {
    if (!versioning || videoCaptureState) return;
    const alts = altList();
    const sources = [];
    if (activeAltId) sources.push({ id: '', label: origName() });
    alts.forEach((v, i) => { if (v.id !== activeAltId) sources.push({ id: v.id, label: altName(v, i) }); });
    if (!sources.length) return;
    const esc = window.LayerPlayerCore.escapeHtml;
    const dlg = document.createElement('dialog');
    dlg.className = 'video-test-dialog';
    dlg.innerHTML = `<form method="dialog" class="video-test-form"><div class="video-test-dialog-title">${esc(tr('altRefTitle'))}</div>
      <select id="altRefSource" class="video-capture-load-select">${sources.map(o => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('')}</select>
      <label class="atelier-export-opt"><input type="radio" name="altRefMode" value="add" checked> ${esc(tr('altRefAdd'))}</label>
      <label class="atelier-export-opt"><input type="radio" name="altRefMode" value="replace"> ${esc(tr('altRefReplace'))}</label>
      <div class="video-test-dialog-actions"><button type="button" class="video-test-btn-secondary" value="cancel">${esc(tr('cancel'))}</button><button type="submit" class="video-test-btn-primary" value="go">${esc(tr('altRefGo'))}</button></div></form>`;
    panel.appendChild(dlg);
    dlg.querySelector('[value="cancel"]').addEventListener('click', () => dlg.close('cancel'));
    dlg.addEventListener('close', () => {
      const go = dlg.returnValue === 'go', src = dlg.querySelector('#altRefSource').value, mode = dlg.querySelector('input[name="altRefMode"]:checked').value;
      dlg.remove();
      if (!go) return;
      const v = src ? alts.find(x => x.id === src) : null;
      const from = !src ? (baseSnap || workState()).markers : (v && v.events ? (v.markers || []) : (baseSnap || workState()).markers); // une version à l'ancienne a les marqueurs du montage
      const copy = JSON.parse(JSON.stringify(from));
      if (mode === 'replace') timelineMarkers = copy;
      else { const have = new Set(timelineMarkers.map(m => m.id)); copy.forEach(m => { if (!have.has(m.id)) timelineMarkers.push(m); }); timelineMarkers.sort((a, b) => a.t - b.t); }
      memoMarkers();
      renderEditableTimeline();
      refreshActionButtons(); // enregistre aussi, et entre dans l'historique (annulable)
    });
    dlg.showModal();
  }
  document.getElementById('videoAltRefBtn').addEventListener('click', referenceMarkers);
  async function deleteAlt() {
    if (!activeAltId) return;
    const id = activeAltId, v = altList().find(x => x.id === id);
    if (!await window.LayerPitchNotify.confirm(tr('altDeleteConfirm').replace('{name}', v ? v.title : ''), { okLabel: tr('altDelete'), danger: true })) return;
    await switchAlt(null);
    try { await versioning.alternatives.remove(id); } catch (e) { console.error(e); saveStatus.textContent = tr('captureSaveFailed').replace('{error}', e.message); }
    renderAltSelect();
  }
  // Une opération à la fois (12/11) : deux bascules rapprochées se croisaient pendant le chargement de la version (await), et la seconde
  // pouvait prendre la frise de la PREMIÈRE version pour celle du montage (baseSnap) -- puis l'enregistrer dans le montage. Le menu est
  // grisé pendant l'opération.
  altSelect.addEventListener('change', async () => {
    const val = altSelect.value;
    if (altBusy) { altSelect.value = activeAltId || ''; return; }
    altBusy = true;
    altSelect.disabled = true;
    altSelect.title = tr('altBlockedBusy');
    try {
      if (val === '__new') await newAlt();
      else if (val === '__rename') await renameAlt();
      else if (val === '__delete') await deleteAlt();
      else await switchAlt(val);
    } catch (e) {
      console.error(e);
      saveStatus.textContent = tr('captureLoadFailed').replace('{error}', e.message);
    } finally {
      altBusy = false;
      renderAltSelect();
    }
  });
  const propBtn = document.getElementById('videoAltPropagate');
  propBtn.addEventListener('click', () => { const on = propBtn.getAttribute('aria-pressed') !== 'true'; propBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  renderAltSelect();
  // Montage demandé à l'ouverture (lien du Backstage) : chargé tout de suite, puis la section Versioning est amenée à l'écran.
  // Frise prête dès l'ouverture (montage à la souris, 05/11) : les morceaux du pack et leurs couches vides, à remplir au double-clic.
  // Redessinée quand la vidéo connaît sa durée (la frise couvre toute la vidéo).
  // Le seul affichage de la frise éditable (toujours l'état COURANT : les variables sont relues à chaque appel).
  function renderEditableTimeline() {
    renderCaptureTimeline(timelineEl, lastEvents, captureCanEdit, kind => {
      countEl.textContent = captureCountText(lastEvents);
      refreshActionButtons(kind);
    }, laneOverrides, collapsedGroups, videoEl, timelineMarkers, laneLayout);
  }
  renderEditableTimeline();
  historyReset();
  videoEl.addEventListener('loadedmetadata', () => { if (!videoCaptureState) renderEditableTimeline(); });
  if (opts.montageId) {
    saveStatus.textContent = tr('captureLoading');
    loadVideoCapture(opts.montageId).then(capture => {
      applyLoadedCapture(capture);
      loadSelect.value = capture.id;
      // Pas en tutoriel : la leçon montre d'abord l'image et la frise, ce défilement les emportait hors de l'écran.
      if (versioning && !new URLSearchParams(location.search).has('tuto')) setTimeout(() => versioningHost.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    }).catch(e => { console.error(e); saveStatus.textContent = tr('captureLoadFailed').replace('{error}', e.message); });
  }
  // « Changer de vidéo » (nouvelle barre) : le montage reste ouvert tant qu'aucune autre vidéo n'est choisie ; elle rouvre CE montage.
  document.getElementById('atelierChangeVideoBtn').addEventListener('click', async () => {
    if (videoCaptureState) return;
    try { if (window.__lpFlushAutosave) await window.__lpFlushAutosave(); } catch (e) { window.LayerPitchNotify.error(tr('atelierRefreshSaveFailed')); return; }
    openVideoCaptureDialog(savedCaptureId || atelierParams.get('montage') || undefined, { pick: true });
  });
  document.getElementById('videoCaptureCloseBtn').addEventListener('click', async () => {
    // Panneau détaché (06/11) : la croix du panneau fait comme la croix de la fenêtre -- le lecteur se raccroche à la page, il ne se perd jamais.
    if (capturePanelDetachedWindow && !capturePanelDetachedWindow.closed) { capturePanelDetachedWindow.close(); return; }
    // Montage retouché mais pas encore publié : une fois le panneau fermé, la vidéo d'origine n'est plus là pour fabriquer le son.
    if (montageNeedsPublish() && !(typeof atelierParams !== 'undefined' && atelierParams.has('tuto'))
        && await window.LayerPitchNotify.confirm(tr('captureCloseUnpublishedAsk'), { okLabel: tr('captureClosePublishBtn'), cancelLabel: tr('captureCloseWithoutBtn') })) {
      try { await window.__lpFinishMontage(); } catch (e) { return; } // l'erreur est affichée dans le panneau, qui reste ouvert
    }
    try { clearTimeout(autosaveTimer); await saveCaptureNow(); } catch (e) { /* affiché ; la question suit */ }
    if (montageUnsaved() && !(await window.LayerPitchNotify.confirm(tr('captureCloseUnsavedAsk'), { okLabel: tr('captureCloseUnsavedBtn'), danger: true }))) return;
    closeCapturePanel();
  });
  // Trois zones à afficher ou non (09/11), comme les trois boutons de Guitar Pro : gauche = menu du Backstage (si l'atelier y est ouvert),
  // bas = frise + Versioning, droite = colonne (pack, étapes, morceaux). Bleu = zone affichée. Droite et bas sont retenus sur cet appareil.
  const zoneBtn = { left: document.getElementById('atelierZoneLeft'), right: document.getElementById('atelierZoneRight') };
  let zonesHidden = {};
  try { zonesHidden = JSON.parse(localStorage.getItem('lpAtelierZonesHidden') || '{}') || {}; } catch (e) {}
  const setZoneBtn = (k, shown) => { zoneBtn[k].classList.toggle('active', shown); zoneBtn[k].setAttribute('aria-pressed', shown ? 'true' : 'false'); };
  const applyZones = () => {
    ['right'].forEach(k => { document.body.classList.toggle('atelier-hide-' + k, !!zonesHidden[k]); setZoneBtn(k, !zonesHidden[k]); });
    try { localStorage.setItem('lpAtelierZonesHidden', JSON.stringify(zonesHidden)); } catch (e) {}
  };
  ['right'].forEach(k => zoneBtn[k].addEventListener('click', () => { zonesHidden[k] = !zonesHidden[k]; applyZones(); }));
  applyZones();
  window.__lpReloadZones = () => { try { zonesHidden = JSON.parse(localStorage.getItem('lpAtelierZonesHidden') || '{}') || {}; } catch (e) {} applyZones(); };
  // Gauche : le menu du Backstage est dans la page qui contient ce cadre (même site) ; seul dans son onglet, l'atelier n'en a pas.
  let hostRoot = null;
  try { if (window.parent && window.parent !== window) hostRoot = window.parent.document.documentElement; } catch (e) {}
  const hostToggle = hostRoot && hostRoot.ownerDocument.querySelector('.lp-collapse-btn-own');
  if (!hostToggle) zoneBtn.left.hidden = true;
  else {
    // Dans le Backstage, les icônes de zones sont celles de la barre au-dessus du contenu : on retire ce groupe-ci.
    const zonesGroup = panel.querySelector('.atelier-zones'); if (zonesGroup) zonesGroup.hidden = true;
    const syncLeft = () => setZoneBtn('left', !hostRoot.classList.contains('lp-sidebar-collapsed'));
    zoneBtn.left.addEventListener('click', () => { hostToggle.click(); syncLeft(); });
    const hostObserver = new MutationObserver(syncLeft);
    hostObserver.observe(hostRoot, { attributes: true, attributeFilter: ['class'] });
    cleanups.push(() => hostObserver.disconnect());
    syncLeft();
  }
  document.getElementById('videoCaptureDetachBtn').addEventListener('click', detachCapturePanel);
  wireCaptureImageHiding(panel, videoEl);
  wireAtelierFullscreenButtons(panel);
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

