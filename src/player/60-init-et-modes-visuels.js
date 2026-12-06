/* ---------------- Init ---------------- */



/* ---------------- Modes visuels visiteur : contraste renforcé + mode nuit ---------------- */
// Deux cases à cocher indépendantes (mémorisées sur ce navigateur via localStorage), purement client,
// aucune dépendance backend -- mais qui se RECOMPOSENT au lieu de s'écraser silencieusement l'une
// l'autre (Chantier Apparence Phase 3, 4 septembre) : le contraste renforcé forçait un fond blanc pur,
// ce qui annulerait l'objectif même du mode nuit (éviter un écran blanc en pleine nuit) si les deux
// étaient actives en même temps. applyVisualModes() est le point de composition unique -- appelé par
// les DEUX toggles à chaque changement (pas seulement par le sien), pas seulement par sa propre case --
// pour qu'activer/désactiver l'un recalcule toujours l'état complet à partir de zéro. Ordre : thème de
// base (couleurs de l'AdReel/pack/collection) -> mode nuit (si actif) -> contraste renforcé (si actif,
// variante sombre si le mode nuit est actif, claire sinon).
const HIGH_CONTRAST_VARS = {
  '--bg': '#ffffff', '--bg-card': '#ffffff', '--text': '#000000', '--text-title': '#000000',
  '--text-dim': '#1a1a1a', '--text-dimmer': '#3a3a3a', '--border': '#000000',
  '--accent': '#a3390f', '--accent-soft': '#f4d9cb'
};
// Variante sombre du contraste renforcé (fond noir pur/texte blanc pur) -- sans elle, cocher les deux
// cases en même temps redonnerait le fond blanc ci-dessus malgré le mode nuit actif.
const DARK_HIGH_CONTRAST_VARS = {
  '--bg': '#000000', '--bg-card': '#000000', '--text': '#ffffff', '--text-title': '#ffffff',
  '--text-dim': '#e6e6e6', '--text-dimmer': '#c2c2c2', '--border': '#ffffff',
  '--accent': '#ff8a5c', '--accent-soft': '#3a1f12'
};
// Palette fixe du mode nuit -- reprend les valeurs du preset "Nuit" (Chantier Apparence Phase 3,
// layerpitch-backstage.html) pour qu'un AdReel/Pack/Collection déjà sombre ne change quasiment pas
// visuellement quand un visiteur active ce mode en plus. N'affecte jamais --accent/--accent-soft, comme
// les presets eux-mêmes (l'accent reste la couleur de marque du site, jamais personnalisable).
const NIGHT_MODE_VARS = {
  '--bg': '#121212', '--bg-card': '#1c1c1c', '--text': '#c9c9ce', '--text-title': '#ffffff',
  '--text-dim': '#9a9aa0', '--text-dimmer': '#707078', '--border': '#3a3a40'
};
const VISUAL_MODE_VAR_KEYS = ['--bg', '--bg-card', '--text', '--text-title', '--text-dim', '--text-dimmer', '--border', '--accent', '--accent-soft'];
// ---- Couleurs secondaires tirées du thème (03/12) ----------------------------------------------------
// Le thème ne réglait que fond / titres / contenu ; tout le reste (texte atténué de la bio et des blocs
// texte, fond des cartes de couches, boutons S/M, bordures, curseurs de volume, barres de niveau, barre de
// lecture, liens « Pack »...) restait sur les valeurs fixes de la feuille de style, pensées pour un fond
// clair et la couleur bleue du site : illisible ou « pas raccord » sur un thème sombre comme Cramoisi.
// Ici, un seul calcul pour tout le monde (AdReel, Pack, Collection, réglage par bloc) :
//  - texte atténué : couleur du contenu en partie transparente (suit la couleur, s'adapte au fond) ;
//  - fond sombre seulement : cartes et bordures tirées du fond et du contenu (sur fond clair, on garde le
//    blanc et le gris clair d'origine, rien ne change pour les thèmes clairs) ;
//  - couleur des commandes : réglage « Couleur des commandes » s'il existe, sinon la couleur des titres si
//    elle est vraiment colorée (Cramoisi, Ambre, Néon...), sinon le bleu du site (thèmes neutres).
function themeHexToRgb(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const full = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function themeIsDark(hex) {
  const c = themeHexToRgb(hex);
  if (!c) return false;
  const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return (0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)) < 0.2;
}
function themeIsColorful(hex) {
  const c = themeHexToRgb(hex);
  if (!c) return false;
  const max = Math.max(c.r, c.g, c.b), min = Math.min(c.r, c.g, c.b);
  return max > 40 && (max - min) / max > 0.35;
}
// Couleurs calculées ici en valeurs simples (#rrggbb / rgba), jamais en color-mix() : les formes d'onde
// sont dessinées dans des <canvas> qui relisent ces variables, et un canvas ignore color-mix() (tout
// finissait dessiné de la même couleur, la progression devenait invisible).
function themeMixHex(a, b, weightA) {
  const ca = themeHexToRgb(a), cb = themeHexToRgb(b);
  if (!ca || !cb) return null;
  const m = k => Math.round(ca[k] * weightA + cb[k] * (1 - weightA)).toString(16).padStart(2, '0');
  return '#' + m('r') + m('g') + m('b');
}
function themeAlpha(hex, alpha) {
  const c = themeHexToRgb(hex);
  return c ? 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + alpha + ')' : null;
}
function themeDerivedColorVars(bg, text, title, accent) {
  const vars = {};
  const put = (k, v) => { if (v) vars[k] = v; };
  if (text) {
    put('--text-dim', themeAlpha(text, 0.7));
    put('--text-dimmer', themeAlpha(text, 0.45));
  }
  if (bg && text && themeIsDark(bg)) {
    put('--bg-card', themeMixHex(bg, text, 0.88));
    put('--border', themeMixHex(bg, text, 0.72));
  }
  const acc = themeHexToRgb(accent) ? accent : (themeIsColorful(title) ? title : null);
  if (acc) {
    put('--accent', acc);
    put('--accent-soft', themeMixHex(acc, bg || '#ffffff', 0.2));
  }
  return vars;
}
function applyVisualModes(customBg, customText, customTitleColor, customAccent) {
  const root = document.documentElement;
  const contrastToggle = document.getElementById('contrastToggle');
  const nightToggle = document.getElementById('nightModeToggle');
  const contrastOn = !!(contrastToggle && contrastToggle.checked);
  const nightOn = !!(nightToggle && nightToggle.checked);
  VISUAL_MODE_VAR_KEYS.forEach(key => root.style.removeProperty(key));
  if (customBg) root.style.setProperty('--bg', customBg);
  if (customText) root.style.setProperty('--text', customText);
  const derived = themeDerivedColorVars(customBg, customText, customTitleColor, customAccent);
  Object.keys(derived).forEach(key => root.style.setProperty(key, derived[key]));
  if (customTitleColor) root.style.setProperty('--text-title', customTitleColor);
  if (nightOn) Object.keys(NIGHT_MODE_VARS).forEach(key => root.style.setProperty(key, NIGHT_MODE_VARS[key]));
  if (contrastOn) {
    const vars = nightOn ? DARK_HIGH_CONTRAST_VARS : HIGH_CONTRAST_VARS;
    Object.keys(vars).forEach(key => root.style.setProperty(key, vars[key]));
  }
  document.body.classList.toggle('night-mode', nightOn);
  document.body.classList.toggle('high-contrast', contrastOn);
  document.dispatchEvent(new CustomEvent('layerpitch-contrast-changed'));
}
function setupContrastToggle(toggleId, customBg, customText, customTitleColor, customAccent) {
  const toggle = document.getElementById(toggleId);
  if (!toggle) return;
  let saved = false;
  try { saved = localStorage.getItem('layerpitch-high-contrast') === '1'; } catch (e) {}
  toggle.checked = saved;
  applyVisualModes(customBg, customText, customTitleColor, customAccent);
  toggle.addEventListener('change', () => {
    applyVisualModes(customBg, customText, customTitleColor, customAccent);
    try { localStorage.setItem('layerpitch-high-contrast', toggle.checked ? '1' : '0'); } catch (e) {}
  });
}
// Mode nuit visiteur (Chantier Apparence Phase 3) : objectif différent de la bascule de contraste
// ci-dessus (confort visuel dans le noir, pas accessibilité WCAG) -- ne la fusionne ni ne la réutilise
// telle quelle, mais partage applyVisualModes() pour que les deux restent lisibles ensemble. Disponible
// sur tout AdReel/Pack/Collection publié quel que soit le palier du compositeur -- un contrôle du
// confort d'affichage du visiteur, pas une personnalisation du compositeur.
function setupNightModeToggle(toggleId, customBg, customText, customTitleColor, customAccent) {
  const toggle = document.getElementById(toggleId);
  if (!toggle) return;
  let saved = false;
  try { saved = localStorage.getItem('layerpitch-night-mode') === '1'; } catch (e) {}
  toggle.checked = saved;
  applyVisualModes(customBg, customText, customTitleColor, customAccent);
  toggle.addEventListener('change', () => {
    applyVisualModes(customBg, customText, customTitleColor, customAccent);
    try { localStorage.setItem('layerpitch-night-mode', toggle.checked ? '1' : '0'); } catch (e) {}
  });
}

