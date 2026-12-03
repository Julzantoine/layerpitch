/* Affichage : mode nuit + contraste élevé, pour les pages de la vitrine qui utilisent les variables de couleur communes.
   Le choix du visiteur est retenu sur son appareil ; sinon on suit les réglages de son appareil. */
(function () {
  var root = document.documentElement, fr = (root.lang || 'fr').indexOf('fr') === 0;
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var t = read('lp_theme'), c = read('lp_contrast');
  if (!t && matchMedia('(prefers-color-scheme: dark)').matches) t = 'night';
  if (!c && matchMedia('(prefers-contrast: more)').matches) c = 'high';
  if (t === 'night') root.setAttribute('data-theme', 'night');
  if (c === 'high') root.setAttribute('data-contrast', 'high');

  var css = document.createElement('style');
  css.textContent =
    '.lp-tools{display:inline-flex;gap:6px;align-items:center}' +
    '.lp-tool{font:500 12px/1 var(--font-mono,monospace);border:1px solid var(--border,#ccc);background:var(--bg-card,#fff);color:var(--text,#222);border-radius:999px;padding:6px 11px;cursor:pointer}' +
    '.lp-tool[aria-pressed="true"]{background:var(--text,#222);color:var(--bg,#fff);border-color:var(--text,#222)}' +
    'html[data-theme="night"]{color-scheme:dark;--bg:#0f1318;--bg-card:#171d25;--border:#2a3340;--text:#e8edf3;--text-title:#e8edf3;--text-dim:#aab5c3;--text-dimmer:#8593a5;--accent:#4a96e0;--accent-soft:#18304a;--accent-dark:#8fc4f5;--accent-2-soft:#16342a;--shadow-card:0 1px 2px rgba(0,0,0,.4),0 8px 24px rgba(0,0,0,.35)}' +
    'html[data-theme="night"] .nav{background:rgba(15,19,24,.88)}' +
    'html[data-theme="night"] .btn-primary,html[data-theme="night"] .nav-tuto{background:#2a6fc0;border-color:#2a6fc0;color:#fff}' +
    'html[data-theme="night"] .legal .draft{background:#2b2616;border-color:#5c4b1e;color:#e9d9a5}' +
    'html[data-contrast="high"]{--text-dim:#14161a;--text-dimmer:#2d3037;--border:#55575e;--accent:#0b4a7a;--accent-dark:#06304f}' +
    'html[data-contrast="high"][data-theme="night"]{--text:#fff;--text-dim:#fff;--text-dimmer:#e4eaf1;--border:#aab5c3;--accent:#a9d8fa;--accent-dark:#d3ebfc}' +
    // Contraste élevé de jour : fond de page blanc, sans halo coloré. Le bandeau sombre du bas garde un texte blanc.
    'html[data-contrast="high"]:not([data-theme="night"]){--bg:#fff}' +
    'html[data-contrast="high"]:not([data-theme="night"]) .nav{background:#fff}' +
    'html[data-contrast="high"]:not([data-theme="night"]) .hero{background:none}' +
    'html[data-contrast="high"]{--text-on-dark-dim:#fff}' +
    'html[data-contrast="high"] .join-small{opacity:1}' +
    'html[data-contrast="high"] body{font-size:17px}' +
    'html[data-contrast="high"] a{text-decoration:underline;text-underline-offset:3px}' +
    'html[data-contrast="high"] :focus-visible{outline:3px solid #ffbf00;outline-offset:3px}' +
    'html[data-contrast="high"] .btn-primary,html[data-contrast="high"] .nav-tuto{background:#0b4a7a;color:#fff;box-shadow:none}' +
    'html[data-contrast="high"][data-theme="night"] .btn-primary,html[data-contrast="high"][data-theme="night"] .nav-tuto{background:#a9d8fa;color:#000}' +
    'html[data-contrast="high"] .door-eyebrow,html[data-contrast="high"] .eyebrow{font-size:12.5px}' +
    'html[data-contrast="high"] .lp-tool{border-width:2px}';
  document.head.appendChild(css);

  document.addEventListener('DOMContentLoaded', function () {
    var anchor = document.querySelector('.nav-account') || document.querySelector('.nav-inner') || document.querySelector('nav');
    if (!anchor) return;
    var box = document.createElement('span');
    box.className = 'lp-tools';
    function make(label, attr, val, key) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'lp-tool'; b.textContent = label;
      function sync() { b.setAttribute('aria-pressed', root.getAttribute(attr) === val ? 'true' : 'false'); }
      sync();
      b.addEventListener('click', function () {
        var on = root.getAttribute(attr) !== val;
        if (on) root.setAttribute(attr, val); else root.removeAttribute(attr);
        write(key, on ? val : 'off'); sync();
      });
      box.appendChild(b);
    }
    make(fr ? 'Mode nuit' : 'Night mode', 'data-theme', 'night', 'lp_theme');
    make(fr ? 'Contraste élevé' : 'High contrast', 'data-contrast', 'high', 'lp_contrast');
    if (anchor.classList.contains('nav-account')) anchor.parentNode.insertBefore(box, anchor); else anchor.appendChild(box);
  });
})();
