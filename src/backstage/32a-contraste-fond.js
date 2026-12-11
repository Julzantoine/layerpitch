/* ---------------- Contraste avec le fond réellement visible (10/12) ---------------- */
// Avant, les avertissements de contraste comparaient la couleur du texte à la seule couleur de fond du
// thème, en ignorant l'image de fond : avec une image, le ratio affiché ne correspondait à rien de visible
// (retour de Jules-Antoine). Ici on reconstitue ce que la page publique affiche vraiment : l'image est
// posée PAR-DESSUS la couleur de fond avec l'opacité choisie (src/reel/40-moteur.js et
// 30-themes-et-apparence.js), donc chaque point visible = fond × (1 − opacité) + pixel × opacité.
// On lit l'image en petit (48 × 48), on calcule le contraste du texte sur chaque point, et on retient le
// cas défavorable en ignorant les 10 % de points les pires (une petite tache isolée ne doit pas tout
// condamner, mais une grande zone claire derrière un texte clair, si).

const BG_SAMPLE_SIZE = 48;
const BG_WORST_PERCENTILE = 0.1;
const bgImageSampleCache = new Map(); // clé (objet File ou nom de fichier publié) -> Promise<[{r,g,b}] | null>

// Lit l'image (fichier choisi pas encore publié, ou fichier publié sur media.layerpitch.com, servi avec
// Access-Control-Allow-Origin: *) et renvoie ses pixels réduits. null si illisible : on retombe alors sur
// la seule couleur de fond, comme avant.
function sampleBgImage(source) {
  if (!source) return Promise.resolve(null);
  if (bgImageSampleCache.has(source)) return bgImageSampleCache.get(source);
  const p = new Promise(resolve => {
    const img = new Image();
    let objectUrl = null;
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = BG_SAMPLE_SIZE; c.height = BG_SAMPLE_SIZE;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, BG_SAMPLE_SIZE, BG_SAMPLE_SIZE);
        const d = ctx.getImageData(0, 0, BG_SAMPLE_SIZE, BG_SAMPLE_SIZE).data;
        const px = [];
        // Un pixel transparent de l'image laisse voir la couleur de fond : on le pondère par son alpha.
        for (let i = 0; i < d.length; i += 4) px.push({ r: d[i], g: d[i + 1], b: d[i + 2], a: d[i + 3] / 255 });
        resolve(px);
      } catch (e) { resolve(null); }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    img.onerror = () => { if (objectUrl) URL.revokeObjectURL(objectUrl); resolve(null); };
    if (typeof source === 'string') img.src = MEDIA_BASE + 'images/' + source;
    else { objectUrl = URL.createObjectURL(source); img.src = objectUrl; }
  });
  bgImageSampleCache.set(source, p);
  return p;
}

const rgbToHex = ({ r, g, b }) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

// Ratio de contraste « défavorable » d'une couleur de texte sur un fond = couleur + image éventuelle.
// pixels : résultat de sampleBgImage (ou null = pas d'image / pas encore lue).
function visibleContrastRatio(textHex, bgHex, opacity, pixels) {
  if (!pixels || !pixels.length || !(opacity > 0)) return contrastRatio(textHex, bgHex);
  const bg = hexToRgb(bgHex);
  const ratios = pixels.map(p => {
    const k = opacity * p.a;
    return contrastRatio(textHex, rgbToHex({ r: bg.r * (1 - k) + p.r * k, g: bg.g * (1 - k) + p.g * k, b: bg.b * (1 - k) + p.b * k }));
  }).sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length * BG_WORST_PERCENTILE)];
}

// Fond de la page entière : source de l'image (fichier en attente d'abord, sinon fichier publié).
function themeBgImageSource() {
  return themeBgImagePendingFile || (profile.theme && profile.theme.bgImage) || null;
}
function themeBgOpacity() {
  const v = profile.theme && profile.theme.bgImageOpacity;
  return (v != null) ? Number(v) : DEFAULT_THEME.bgImageOpacity;
}

// Fond derrière un bloc : sa propre couleur/image s'il en a, sinon celles de la page. Un bloc qui a sa
// propre couleur de fond cache l'image de la page (il est opaque).
function blockBgContext(block) {
  const ap = (block && block.appearance) || {};
  const ownImage = block && (block._pending_bgImage || ap.bgImage);
  if (ownImage) {
    return { bgColor: ap.bgColor || effectiveThemeValue('bgColor'), source: ownImage, opacity: ap.bgImageOpacity != null ? Number(ap.bgImageOpacity) : 1 };
  }
  if (ap.bgColor) return { bgColor: ap.bgColor, source: null, opacity: 0 };
  return { bgColor: effectiveThemeValue('bgColor'), source: themeBgImageSource(), opacity: themeBgOpacity() };
}

// ---- Avertissements sous les couleurs générales (Titres, Contenu) -- admin seulement tant que pas de feu vert
const THEME_CONTRAST_FIELDS = [
  { key: 'titleColor', labelKey: 'themeContrastTitles' },
  { key: 'contentColor', labelKey: 'themeContrastContent' }
];
let themeContrastSeq = 0;
let themeAutoTextNote = ''; // phrase « couleurs foncées automatiquement », effacée dès qu'il retouche ces couleurs
function updateThemeContrastWarning() {
  const host = document.getElementById('appThemeContrastWarn');
  if (!host) return;
  if (!currentUserIsAdmin || !profile.theme) { host.hidden = true; host.textContent = ''; return; }
  const seq = ++themeContrastSeq;
  const source = themeBgImageSource();
  sampleBgImage(source).then(pixels => {
    if (seq !== themeContrastSeq) return; // un réglage plus récent est passé entre-temps
    const bgHex = effectiveThemeValue('bgColor');
    const lines = [];
    THEME_CONTRAST_FIELDS.forEach(f => {
      const color = effectiveThemeValue(f.key);
      const ratio = visibleContrastRatio(color, bgHex, source ? themeBgOpacity() : 0, pixels);
      if (ratio < WCAG_AA_TEXT_RATIO) lines.push(tr(source ? 'themeContrastWarnWithImage' : 'themeContrastWarn', { what: tr(f.labelKey), ratio: ratio.toFixed(2) }));
    });
    host.hidden = !lines.length && !themeAutoTextNote;
    host.innerHTML = (themeAutoTextNote ? `<div class="theme-contrast-note">${escapeHtml(themeAutoTextNote)}</div>` : '')
      + lines.map(l => `<div class="theme-contrast-warn">${escapeHtml(l)}</div>`).join('');
  });
}

// ---- Nouvelle image de fond de la page (admin seulement tant que pas de feu vert) ----------------------
// 1) opacité mise à 15 % (le réglage qui réussit le mieux à Jules-Antoine) ; les AdReels déjà en ligne ne
//    bougent pas, seul le choix d'une nouvelle image déclenche ce réglage.
// 2) si les titres ou le contenu deviennent difficiles à lire, ils passent à un quasi-noir (ou quasi-blanc
//    si c'est plus lisible, cas d'un fond sombre), visiblement dans les cases couleur : il peut revenir dessus.
// Jamais pendant un tutoriel : les leçons font faire ces gestes à la main.
const NEW_BG_IMAGE_OPACITY = 0.15;
const AUTO_DARK_TEXT = '#111111';
const AUTO_LIGHT_TEXT = '#f5f5f5';
function onNewThemeBgImage(file) {
  if (!file || !currentUserIsAdmin || (typeof isTutoMode === 'function' && isTutoMode())) { updateThemeContrastWarning(); return; }
  const opacityInput = document.getElementById('appThemeBgImageOpacity');
  opacityInput.value = NEW_BG_IMAGE_OPACITY;
  document.getElementById('appThemeBgImageOpacityValue').textContent = Math.round(NEW_BG_IMAGE_OPACITY * 100) + '%';
  handleThemeFieldChange('bgImageOpacity', NEW_BG_IMAGE_OPACITY);
  sampleBgImage(file).then(pixels => {
    if (themeBgImagePendingFile !== file) return; // une autre image a été choisie entre-temps
    const bgHex = effectiveThemeValue('bgColor');
    const darkR = visibleContrastRatio(AUTO_DARK_TEXT, bgHex, NEW_BG_IMAGE_OPACITY, pixels);
    const lightR = visibleContrastRatio(AUTO_LIGHT_TEXT, bgHex, NEW_BG_IMAGE_OPACITY, pixels);
    const target = darkR >= lightR ? AUTO_DARK_TEXT : AUTO_LIGHT_TEXT;
    const changed = [];
    THEME_CONTRAST_FIELDS.forEach(f => {
      const color = effectiveThemeValue(f.key);
      if (visibleContrastRatio(color, bgHex, NEW_BG_IMAGE_OPACITY, pixels) >= WCAG_AA_TEXT_RATIO) return;
      handleThemeFieldChange(f.key, target);
      changed.push(tr(f.labelKey));
    });
    if (changed.length) {
      document.getElementById('appThemeTitleColor').value = effectiveThemeValue('titleColor');
      document.getElementById('appThemeContentColor').value = effectiveThemeValue('contentColor');
      themeAutoTextNote = tr(target === AUTO_DARK_TEXT ? 'themeAutoDarkened' : 'themeAutoLightened', { what: changed.join(', ') });
    }
    updateThemeContrastWarning();
  });
}

['appThemeBgColor', 'appThemeTitleColor', 'appThemeContentColor', 'appThemeBgImageOpacity'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    if (id === 'appThemeTitleColor' || id === 'appThemeContentColor') themeAutoTextNote = '';
    updateThemeContrastWarning();
  });
});
