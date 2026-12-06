// LayerPitchVersionCheck — prévient un onglet resté ouvert sur une ancienne version du site (1/12) : après une
// correction, un Backstage ouvert depuis la veille continuait d'exécuter l'ancien code (et reproduisait le défaut).
//
// Principe : toutes les pages portent le même numéro « ?v= » sur leurs scripts (scripts/bump-version.js). On relit de
// temps en temps la page en ligne, sans cache, et si son numéro est PLUS GRAND que celui de l'onglet, un bandeau
// propose de recharger. Rien n'est jamais rechargé tout seul (une saisie en cours serait perdue).
//
// À charger après layerpitch-i18n.js. Rien ne s'affiche dans une page intégrée (iframe) : la page qui l'entoure s'en charge.
(function () {
  const MARK = /layerpitch-i18n\.js\?v=(\d+)/;
  const EVERY = 5 * 60 * 1000;

  function versionIn(html) { const m = MARK.exec(html || ''); return m ? Number(m[1]) : 0; }
  window.LayerPitchVersionCheck = { versionIn };

  if (window.top !== window.self) return;
  const tag = document.querySelector('script[src*="layerpitch-i18n.js?v="]');
  const mine = versionIn(tag && tag.getAttribute('src'));
  if (!mine || location.protocol === 'file:') return;

  let lastCheck = Date.now(), dismissed = 0, banner = null;

  function text(key, fallback) {
    const dict = window.LAYERPITCH_I18N || {};
    const lang = (document.documentElement.lang || 'fr').slice(0, 2);
    return (dict[lang] && dict[lang].shared && dict[lang].shared[key]) || (dict.fr && dict.fr.shared && dict.fr.shared[key]) || fallback;
  }

  function show(version) {
    if (banner) banner.remove();
    banner = document.createElement('div');
    banner.id = 'lpNewVersion';
    banner.setAttribute('role', 'status');
    banner.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:100002;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;'
      + 'width:max-content;max-width:calc(100vw - 32px);box-sizing:border-box;padding:10px 14px;border-radius:8px;border:1px solid var(--accent,#2f80c0);'
      + 'background:var(--bg-card,#fff);color:var(--text,#24262b);box-shadow:0 6px 20px rgba(0,0,0,.18);font:13px/1.45 inherit;font-family:system-ui,sans-serif;';
    const msg = document.createElement('span');
    msg.textContent = text('newVersionMessage', 'Une nouvelle version est disponible. Enregistre ton travail, puis recharge la page.');
    const button = (label, primary, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'padding:5px 12px;border-radius:6px;font:inherit;cursor:pointer;border:1px solid ' + (primary
        ? 'var(--accent,#2f80c0);background:var(--accent,#2f80c0);color:#fff;'
        : 'var(--border,#e2e2e6);background:transparent;color:inherit;');
      b.addEventListener('click', onClick);
      return b;
    };
    banner.append(msg,
      // Un travail non enregistré reste protégé par la confirmation habituelle du navigateur (beforeunload).
      button(text('newVersionReload', 'Recharger'), true, () => location.reload()),
      button(text('newVersionLater', 'Plus tard'), false, () => { dismissed = version; banner.remove(); banner = null; }));
    document.body.appendChild(banner);
  }

  async function check() {
    if (document.hidden || Date.now() - lastCheck < EVERY) return;
    lastCheck = Date.now();
    try {
      // Adresse différente à chaque fois : ni le navigateur ni le cache du site ne peuvent resservir l'ancienne page.
      const res = await fetch(location.pathname + '?versioncheck=' + lastCheck, { cache: 'no-store' });
      if (!res.ok) return;
      const online = versionIn(await res.text());
      if (online > mine && online > dismissed) show(online);
    } catch (e) { /* hors ligne : on réessaiera */ }
  }
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  setInterval(check, 60 * 1000);
})();
