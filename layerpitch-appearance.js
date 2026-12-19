// layerpitch-appearance.js — LayerPitch, apparence de l'INTERFACE (29/09, demande de Jules-Antoine : « tous les backstage
// doivent pouvoir être modifiés dans leur apparence, comme le backstage compositeur »).
//
// Une seule implémentation pour toutes les pages d'espace (Backstage compositeur, studio, Projets, fan, compte,
// catalogue…) : thème Jour / Nuit, taille des vignettes, contraste renforcé. Réglages LOCAUX à cet ordinateur (localStorage),
// communs à toutes les pages ; sans rapport avec l'apparence publique (AdReels, vitrines). La clé du thème est celle que le
// Backstage compositeur utilisait déjà : le réglage existant est conservé. Couleur de fond, image en filigrane et décor
// d'équipe d'un Projet ont été retirés le 19/12 (retour d'Alexandre : inutiles ; tous les réglages au même endroit).
//
//   LayerPitchAppearance.mountPanel(élément)   dessine le panneau de réglage dans l'élément (Backstage : onglet Réglages ;
//                                              autres pages : fenêtre « Apparence » de la barre latérale, layerpitch-shell.js)
//   LayerPitchAppearance.getTheme() / setTheme('light'|'dark')
//
// Pages dont --bg désigne les BLOCS (et non le fond de page), comme le Backstage : classe lp-bg-blocks sur <html>.
(function () {
  const KEYS = {
    theme: 'layerpitch_backstage_theme', thumb: 'layerpitch_thumb_size', contrast: 'layerpitch_contrast',
  };
  const html = document.documentElement;
  const CHARTE_KEY = 'lp_charte_on';
  const read = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }; // stockage plein ou bloqué : le réglage reste appliqué pour la session, sans être mémorisé
  const drop = k => { try { localStorage.removeItem(k); } catch (e) { /* rien à retirer */ } };

  const lang = () => {
    const q = new URLSearchParams(location.search).get('lang');
    return (q || read('layerpitch_lang') || 'fr') === 'en' ? 'en' : 'fr';
  };
  function tr(key) {
    const I = window.LAYERPITCH_I18N || { fr: {}, en: {} };
    return ((I[lang()] || {}).shell || {})[key] || ((I.fr || {}).shell || {})[key] || key;
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Thème nuit : même hiérarchie de surfaces à trois niveaux qu'en plein jour (barre la plus sombre < fond de page < blocs),
  // juste inversée. Couleurs sémantiques (accent, succès) laissées telles quelles.
  const STYLE = `
  html[data-theme="dark"] { --bg-card: #2c2c31; --text-dim: #b3b1ac; --text-dimmer: #7d7b76; --border: #3d3d42; --accent-soft: #1c2f47;
    --backstage-bg: #1a1a1d; --bg-sidebar: #131315; --text: #ece9e2; color-scheme: dark; }
  html[data-theme="dark"]:not(.lp-bg-blocks) { --bg: #1a1a1d; }
  html[data-theme="dark"].lp-bg-blocks { --bg: #26262a; }
  body { background: var(--backstage-bg, var(--bg)); }
  /* Charte jour / nuit de la landing (08/12, feu vert « charte_jour_nuit ») : jour clair et bleu, nuit graphite et vert.
     Tout est conditionné à la classe lp-charte : sans elle, rien ne change. */
  html.lp-charte[data-theme="light"] { --bg-card: #fff; --text: #22252b; --text-dim: #575c66; --text-dimmer: #7c828d; --border: #dfe2e8;
    --accent: #2f80c0; --accent-soft: #e6eef8; --backstage-bg: #f5f6f8; --bg-sidebar: #eceef2; --on-accent: #fff; }
  html.lp-charte[data-theme="dark"] { --bg-card: #1f2327; --text: #eceeef; --text-dim: #a3abb2; --text-dimmer: #808890; --border: #30353b;
    --accent: #c4f25a; --accent-soft: #27301a; --backstage-bg: #111315; --bg-sidebar: #17191c; --on-accent: #10150a;
    --nn-layer1: #c4f25a; --nn-layer2: #5ee0b0; --nn-hl: #46601f; }
  html.lp-charte[data-theme="light"]:not(.lp-bg-blocks) { --bg: #f5f6f8; }
  html.lp-charte[data-theme="light"].lp-bg-blocks { --bg: #fff; }
  html.lp-charte[data-theme="dark"]:not(.lp-bg-blocks) { --bg: #111315; }
  html.lp-charte[data-theme="dark"].lp-bg-blocks { --bg: #191c1f; }
  /* Nuit : liseré vert très fin autour de la colonne de gauche. */
  html.lp-charte[data-theme="dark"] .backstage-sidebar, html.lp-charte[data-theme="dark"] .lp-nav { border: 1px solid rgba(196, 242, 90, .55); }
  html.lp-charte[data-theme="dark"] .lp-framed .lp-nav.lp-nav-new a.lp-item[aria-current="page"], html.lp-charte[data-theme="dark"] .lp-nav a.lp-item[aria-current="page"] { background: var(--accent); color: var(--on-accent); }
  /* Contraste renforcé (19/12, pour les personnes malvoyantes) : textes presque noirs (ou presque blancs en Nuit), bordures bien visibles, accent
     assombri en Jour, liens soulignés, anneau de focus épais. Posé APRÈS les thèmes et plus spécifique : il l'emporte, charte ou non. */
  html.lp-contrast[data-theme="light"]:root { --text: #000; --text-dim: #1a1a1a; --text-dimmer: #333; --border: #5c6068; --accent: #1b5f99; --on-accent: #fff; }
  html.lp-contrast[data-theme="dark"]:root { --text: #fff; --text-dim: #ececec; --text-dimmer: #c4c4c4; --border: #9a9aa0; }
  html.lp-contrast a { text-decoration: underline; }
  html.lp-contrast :focus-visible { outline: 3px solid var(--text); outline-offset: 2px; }
  .lp-ap { font-size: 13px; color: var(--text, #24262b); }
  .lp-ap label.lp-ap-label { display: block; font-weight: 600; margin: 12px 0 6px; }
  .lp-ap label.lp-ap-label:first-child { margin-top: 0; }
  .lp-ap-row { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
  .lp-ap button { font: inherit; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--border, #e2e2e6); background: var(--bg-card, #fff); color: var(--text, #24262b); cursor: pointer; }
  .lp-ap button.on { background: var(--accent, #2f80c0); border-color: var(--accent, #2f80c0); color: var(--on-accent, #fff); }
  .lp-ap input[type=range] { width: 100%; }
  .lp-ap-hint { font-size: 12px; color: var(--text-dim, #5f636b); margin-top: 6px; line-height: 1.4; }
  .lp-ap-err { font-size: 12px; color: #b23; margin-top: 6px; }`;
  const styleEl = document.createElement('style');
  styleEl.textContent = STYLE;
  document.head.appendChild(styleEl);

  // Taille des vignettes (19/12, retour d'Alexandre) : 50 à 100 % de la largeur minimale d'une carte (Moodboard : 300 px, galeries : 230 px).
  // Confort d'écran personnel, mémorisé sur cet ordinateur ; les pages lisent --thumb-scale (1 = taille d'origine).
  function getThumbSize() { const n = parseInt(read(KEYS.thumb), 10); return isNaN(n) ? 100 : Math.min(100, Math.max(50, n)); }
  // Sous 100 %, la largeur des cartes est FIXE (min = max) : ouvrir le tchat ou changer de fenêtre ajoute ou retire des colonnes, mais ne regonfle
  // pas les cartes (retour d'Alexandre, 19/12). À 100 %, comportement d'origine : les cartes s'étirent pour remplir la ligne.
  function applyThumb() {
    const p = getThumbSize() / 100;
    html.style.setProperty('--thumb-scale', String(p));
    if (p < 1) { html.style.setProperty('--thumb-max-mood', Math.round(300 * p) + 'px'); html.style.setProperty('--thumb-max-grid', Math.round(230 * p) + 'px'); }
    else { html.style.removeProperty('--thumb-max-mood'); html.style.removeProperty('--thumb-max-grid'); }
  }
  function setThumbSize(n) { n = Math.min(100, Math.max(50, parseInt(n, 10) || 100)); if (n === 100) drop(KEYS.thumb); else write(KEYS.thumb, String(n)); applyThumb(); }
  applyThumb();
  function getTheme() { return read(KEYS.theme) === 'dark' ? 'dark' : 'light'; }
  function apply() {
    html.setAttribute('data-theme', getTheme() === 'dark' ? 'dark' : 'light');
    html.classList.toggle('lp-contrast', read(KEYS.contrast) === '1');
  }
  function changed() { apply(); document.dispatchEvent(new CustomEvent('lp-appearance-change')); }
  function getContrast() { return read(KEYS.contrast) === '1'; }
  function setContrast(on) { if (on) write(KEYS.contrast, '1'); else drop(KEYS.contrast); changed(); }
  function setTheme(t) { write(KEYS.theme, t === 'dark' ? 'dark' : 'light'); changed(); }
  // Charte jour / nuit : posée tant que le feu vert est ouvert pour ce compte. Le dernier état connu est gardé dans ce navigateur
  // pour que la page ne change pas de couleurs une fois les droits lus.
  function setCharte(on) {
    if (on) write(CHARTE_KEY, '1'); else drop(CHARTE_KEY);
    html.classList.toggle('lp-charte', !!on);
  }
  html.classList.toggle('lp-charte', read(CHARTE_KEY) === '1');
  apply();

  function mountPanel(host) {
    if (!host) return;
    function draw(errKey) {
      const dark = getTheme() === 'dark';
      host.innerHTML = `<div class="lp-ap">
        <label class="lp-ap-label">${esc(tr('appearanceTheme'))}</label>
        <div class="lp-ap-row"><button type="button" data-theme="light" class="${dark ? '' : 'on'}"><span class="lp-i lp-i-sun" aria-hidden="true"></span> ${esc(tr('appearanceLight'))}</button><button type="button" data-theme="dark" class="${dark ? 'on' : ''}"><span class="lp-i lp-i-moon" aria-hidden="true"></span> ${esc(tr('appearanceDark'))}</button></div>
        <label class="lp-ap-label">${esc(tr('appearanceThumbSize'))} <span id="lpApThumbVal">${getThumbSize()} %</span></label>
        <input type="range" id="lpApThumb" min="50" max="100" step="5" value="${getThumbSize()}" aria-label="${esc(tr('appearanceThumbSize'))}">
        <label class="lp-ap-label">${esc(tr('appearanceContrast'))}</label>
        <div class="lp-ap-row"><button type="button" id="lpApContrast" class="${getContrast() ? 'on' : ''}" aria-pressed="${getContrast()}"><span class="lp-i lp-i-contrast" aria-hidden="true"></span> ${esc(tr(getContrast() ? 'appearanceContrastOn' : 'appearanceContrastOff'))}</button></div>
        ${errKey ? `<div class="lp-ap-err">${esc(tr(errKey))}</div>` : ''}
        <div class="lp-ap-hint">${esc(tr('appearanceHint'))}</div></div>`;
      host.querySelectorAll('[data-theme]').forEach(b => { b.onclick = () => setTheme(b.dataset.theme); });
      host.querySelector('#lpApContrast').onclick = () => setContrast(!getContrast());
      const th = host.querySelector('#lpApThumb');
      if (th) th.oninput = () => { setThumbSize(th.value); host.querySelector('#lpApThumbVal').textContent = getThumbSize() + ' %'; };
    }
    draw();
    // Un autre panneau de la même page (ou l'autre onglet) a changé le réglage : on se redessine.
    document.addEventListener('lp-appearance-change', () => { if (host.isConnected) draw(); });
  }

  window.LayerPitchAppearance = { mountPanel, getTheme, setTheme, getThumbSize, setThumbSize, getContrast, setContrast, setCharte };
})();
