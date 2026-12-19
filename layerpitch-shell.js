// layerpitch-shell.js — LayerPitch, barre latérale commune des pages d'espace (28/09, demande de Jules-Antoine :
// « reprendre le concept de backstage partout, avec une hiérarchie allant de gauche à droite »).
//
// Gauche : la barre (toujours la même, organisée par casquette : Compositeur / Studio / Commun ; chacun ne voit que
// ses casquettes). Droite : un fil d'Ariane cliquable (sert de retour) puis la page. Pour l'admin : un bloc « Voir
// en tant que » (casquette, palier compositeur, palier studio, masquer ce qui n'est pas encore ouvert), mémorisé côté
// serveur (migration 20260928110000) et donc actif sur toutes les pages. Sans session : aucune barre (pages
// publiques ou écran de connexion). Téléphone : la barre se replie derrière un bouton « Menu ».
// Ordinateur : la barre se replie en icônes seules (bouton en haut de la barre, choix mémorisé dans le navigateur et
// commun à toutes les pages). Le Backstage garde sa propre barre mais réutilise ce même bouton :
//   LayerPitchShell.collapsible(navElement, { selector: '.nav-item' })
//
// Utilisation (après supabase-js, layerpitch-i18n.js, api/supabase-client.js, api/auth.js) :
//   LayerPitchShell.mount({ active: 'studio.team', crumbs: [{ label, href }, { label }] });
//   LayerPitchShell.mount({ active, crumbs, bare: true })  // page plein écran (lecteur) : ni marge ni fil d'Ariane
//   LayerPitchShell.mount({ active, crumbs, header: 'headerProject' }) // bandeau « LayerPitch — … » façon Backstage (28/11)
//   LayerPitchShell.update({ active, crumbs })        // changement d'onglet sans rechargement
//   LayerPitchShell.onNavigate(url => true|false)     // la page gère elle-même un lien de la barre (même page)
(function () {
  const lang = () => {
    const q = new URLSearchParams(location.search).get('lang');
    let stored = null;
    try { stored = localStorage.getItem('layerpitch_lang'); } catch (e) { /* stockage indisponible */ }
    return (q || stored || 'fr') === 'en' ? 'en' : 'fr';
  };
  function tr(key, vars) {
    const I = window.LAYERPITCH_I18N || { fr: {}, en: {} };
    let s = ((I[lang()] || {}).shell || {})[key] || ((I.fr || {}).shell || {})[key] || key;
    if (vars) Object.keys(vars).forEach(k => { s = s.split('{' + k + '}').join(vars[k]); });
    return s;
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const withLang = href => (lang() === 'en' ? href + (href.includes('?') ? '&' : '?') + 'lang=en' : href);

  // Icônes au trait (même esprit que la barre du Backstage).
  // Icônes de la barre : tracés de Feather (https://feathericons.com, licence MIT, Cole Bemis), mentionnés dans « Crédits et
  // licences » (lot 3, 16/12). Les boutons du reste du site utilisent Lucide, son successeur (layerpitch-icons.css).
  const ICONS = {
    home: '<path d="M4 11l8-7 8 7"/><path d="M6 10v10h4v-6h4v6h4V10"/>',
    backstage: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    sales: '<path d="M17 5.5A7 7 0 1 0 17 18.5M3 10h10M3 14h10"/>',
    purchases: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0"/>',
    catalog: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/>',
    directory: '<circle cx="9" cy="9" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 6.3a3 3 0 0 1 0 5.4"/><path d="M17.5 14a5.5 5.5 0 0 1 3 5"/>',
    custom: '<path d="M21 16V8l-9-5-9 5v8l9 5 9-5zM3.3 7 12 12l8.7-5M12 22V12"/>',
    team: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    plan: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    projects: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    inviter: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6"/>',
    invitations: '<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6"/>',
    albums: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>',
    collections: '<rect x="3.5" y="8.5" width="11" height="11" rx="2"/><rect x="9.5" y="4.5" width="11" height="11" rx="2"/>',
    video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m22 8-6 4 6 4z"/>',
    account: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8"/>',
    appearance: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
    tutorials: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5 3.5-5 3.5z"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    sfx: '<path d="M3 10v4M7 6v12M11 3v18M15 8v8M19 11v2"/>',
    adreels: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="m10 9 5 3-5 3z"/>',
    montage: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M8 5v14M15 10v9"/>',
    analytics: '<path d="M4 20V11M12 20V4M20 20v-7"/>',
    socials: '<path d="M8.1 7.4l7.6-2M8.4 15.7l7.3 3M8 11.5h8"/><circle cx="6" cy="6" r="2.3"/><circle cx="6" cy="12" r="2.3"/><circle cx="18" cy="18" r="2.3"/>',
    feedback: '<path d="M4 5.5h16a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H9.5l-4 4V16H4a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1z"/>',
    swap: '<path d="M7 7h13l-3-3M17 17H4l3 3"/>',
    pricing: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01"/>',
  };
  const icon = k => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ''}</svg>`;

  const CSS = `
  body.lp-shell-on { padding: 0 !important; }
  .lp-shell { display: flex; min-height: 100vh; align-items: stretch; }
  .lp-nav { width: 232px; flex: 0 0 232px; background: var(--bg-sidebar, #eef0f3); border-right: 1px solid var(--border, #e2e2e6); padding: 18px 12px 24px;
    position: sticky; top: 0; height: 100vh; overflow-y: auto; box-sizing: border-box; font-family: var(--font-body, 'Inter', system-ui, sans-serif); }
  .lp-nav-brand { display: block; font-family: var(--font-title, 'Space Grotesk', sans-serif); font-weight: 700; font-size: 17px; color: var(--text, #24262b); text-decoration: none; padding: 2px 10px 14px; }
  .lp-nav-section { font-size: 10.5px; letter-spacing: .12em; text-transform: uppercase; color: var(--text-dimmer, #9a9ea6); margin: 16px 10px 6px; font-weight: 600; }
  .lp-nav a.lp-item { display: flex; align-items: center; gap: 9px; padding: 7px 10px; border-radius: 8px; color: var(--text, #24262b); text-decoration: none; font-size: 13.5px; line-height: 1.25; }
  .lp-nav a.lp-item:hover { background: rgba(47, 128, 192, .08); }
  .lp-nav a.lp-item[aria-current="page"] { background: var(--bg-card, #ffffff); color: var(--accent, #2f80c0); font-weight: 600; box-shadow: 0 0 0 1px var(--border, #e2e2e6); }
  .lp-nav a.lp-item.lp-highlight { background: rgba(47, 128, 192, .12); color: var(--accent, #2f80c0); font-weight: 600; box-shadow: 0 0 0 1px rgba(47, 128, 192, .35); margin-bottom: 4px; }
  .lp-nav a.lp-item.lp-highlight:hover { background: rgba(47, 128, 192, .2); }
  .lp-nav a.lp-item.lp-highlight svg { opacity: 1; }
  .lp-nav a.lp-item svg { flex: 0 0 auto; opacity: .8; }
  .lp-nav a.lp-sub { padding: 5px 10px 5px 35px; font-size: 12.5px; color: var(--text-dim, #5f636b); }
  .lp-nav a.lp-sub[aria-current="page"] { box-shadow: none; background: transparent; }
  .lp-badge { margin-left: auto; background: var(--accent, #2f80c0); color: var(--on-accent, #fff); font-size: 10.5px; font-weight: 600; border-radius: 999px; padding: 1px 7px; }
  .lp-ap-btn { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 10px; margin-top: 6px; border: 0; border-radius: 8px; background: none; color: var(--text, #24262b); font: inherit; font-size: 13.5px; cursor: pointer; text-align: left; }
  .lp-ap-btn:hover { background: rgba(47, 128, 192, .08); }
  .lp-ap-pop { position: fixed; left: 244px; bottom: 16px; z-index: 1100; width: min(320px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow-y: auto; box-sizing: border-box;
    background: var(--bg-card, #fff); border: 1px solid var(--border, #e2e2e6); border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,.18); padding: 14px; }
  .lp-ap-pop.from-gear { left: auto; right: 16px; top: 64px; bottom: auto; }
  .lp-ap-pop-head { font-weight: 600; font-size: 13px; margin-bottom: 10px; color: var(--text, #24262b); }
  html.lp-sidebar-collapsed .lp-ap-pop { left: 76px; }
  html.lp-sidebar-collapsed .lp-ap-btn span { display: none; }
  @media (max-width: 860px) { .lp-ap-pop { left: 16px; right: 16px; width: auto; } }
  .lp-nav-foot { margin-top: 18px; padding: 10px; border-top: 1px solid var(--border, #e2e2e6); font-size: 12px; color: var(--text-dim, #5f636b); }
  .lp-nav-legal { margin-top: 8px; font-size: 11px; opacity: .75; }
  .lp-nav-legal a { color: inherit; }
  .lp-nav-foot button { background: none; border: 0; padding: 0; color: var(--text-dim, #5f636b); cursor: pointer; font: inherit; text-decoration: underline; }
  .lp-preview { margin: 16px 0 0; padding: 10px; border-radius: 10px; background: var(--bg-card, #ffffff); border: 1px dashed var(--accent, #2f80c0); font-size: 12px; }
  .lp-preview-title { font-weight: 600; color: var(--accent, #2f80c0); margin-bottom: 6px; }
  .lp-preview label { display: block; color: var(--text-dim, #5f636b); margin: 7px 0 3px; font-size: 11.5px; }
  .lp-preview select { width: 100%; font: inherit; padding: 4px 6px; border: 1px solid var(--border, #e2e2e6); border-radius: 6px; background: var(--bg-card, #fff); color: var(--text, #24262b); }
  .lp-preview .lp-check { display: flex; gap: 6px; align-items: flex-start; margin-top: 8px; color: var(--text, #24262b); }
  .lp-preview .lp-check input { margin: 2px 0 0; }
  .lp-deletion { margin: 0 0 14px; padding: 9px 14px; border-radius: 8px; background: rgba(178, 34, 51, .1); border: 1px solid #b23; color: var(--text, #24262b); font-size: 13px; }
  .lp-deletion a { color: #b23; font-weight: 600; }
  .lp-main { flex: 1 1 auto; min-width: 0; padding: 22px 28px 60px; box-sizing: border-box; }
  .lp-crumbs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; color: var(--text-dim, #5f636b); margin: 0 auto 14px; max-width: var(--lp-page-width, 1040px); min-height: 22px; }
  .lp-crumbs a { color: var(--accent, #2f80c0); text-decoration: none; }
  .lp-crumbs a:hover { text-decoration: underline; }
  .lp-crumbs .lp-back { font-size: 16px; line-height: 1; margin-right: 2px; }
  .lp-crumb-sep { color: var(--text-dimmer, #9a9ea6); }
  .lp-preview-banner { margin-left: auto; font-size: 11.5px; background: #e6eef8; color: var(--accent, #2f80c0); border-radius: 999px; padding: 3px 10px; }
  .lp-menu-btn { display: none; border: 1px solid var(--border, #e2e2e6); background: var(--bg-card, #fff); border-radius: 999px; padding: 5px 12px; font: inherit; font-size: 13px; cursor: pointer; color: var(--text, #24262b); }
  .lp-nav-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 6px; }
  .lp-nav, .lp-nav a.lp-item { transition: width .15s ease, flex-basis .15s ease, padding .15s ease; }
  @media (min-width: 821px) {
    html.lp-sidebar-collapsed .lp-nav { width: 60px; flex-basis: 60px; padding: 14px 10px 24px; overflow-x: hidden; }
    html.lp-sidebar-collapsed .lp-nav-top { justify-content: center; margin-bottom: 4px; }
    html.lp-sidebar-collapsed .lp-nav-brand,
    html.lp-sidebar-collapsed .lp-nav a.lp-sub,
    html.lp-sidebar-collapsed .lp-preview,
    html.lp-sidebar-collapsed .lp-nav-foot,
    html.lp-sidebar-collapsed .lp-nav a.lp-item > span:not(.lp-badge) { display: none; }
    html.lp-sidebar-collapsed .lp-nav-section { font-size: 0; height: 1px; margin: 12px 4px; background: var(--border, #e2e2e6); }
    html.lp-sidebar-collapsed .lp-nav a.lp-item { justify-content: center; padding: 9px 0; position: relative; }
    html.lp-sidebar-collapsed .lp-nav a.lp-item svg { opacity: 1; }
    html.lp-sidebar-collapsed .lp-badge { position: absolute; top: 2px; right: 2px; margin: 0; font-size: 9px; padding: 0 5px; }
  }
  .lp-crumbs .lp-bell-host { margin-left: auto; }
  .lp-preview-banner + .lp-bell-host { margin-left: 8px; }
  .lp-bell-host { position: relative; }
  .lp-bell-floating { position: fixed; top: 10px; right: 14px; z-index: 900; }
  .lp-bell { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 50%;
    border: 1px solid var(--border, #e2e2e6); background: var(--bg-card, #fff); color: var(--text-dim, #5f636b); cursor: pointer; }
  .lp-bell:hover, .lp-bell[aria-expanded="true"] { color: var(--accent, #2f80c0); border-color: var(--accent, #2f80c0); }
  .lp-bell-badge { position: absolute; top: -6px; right: -7px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 999px; background: var(--accent, #2f80c0);
    color: #fff; font-size: 10px; font-weight: 700; line-height: 17px; text-align: center; box-sizing: border-box; }
  .lp-bell-panel { position: absolute; right: 0; top: 40px; width: min(380px, calc(100vw - 32px)); max-height: 70vh; overflow-y: auto; background: var(--bg-card, #fff);
    border: 1px solid var(--border, #e2e2e6); border-radius: 12px; box-shadow: 0 12px 32px rgba(20, 22, 30, .16); z-index: 1200; text-align: left; }
  .lp-bell-head { font-weight: 600; font-size: 13px; padding: 12px 14px; border-bottom: 1px solid var(--border, #e2e2e6); color: var(--text, #24262b); }
  .lp-bell-item { display: block; padding: 10px 14px 10px 26px; border-bottom: 1px solid var(--border, #e2e2e6); color: var(--text, #24262b); text-decoration: none; position: relative; }
  a.lp-bell-item:hover { background: rgba(47, 128, 192, .06); }
  .lp-crumbs a.lp-bell-item, .lp-crumbs a.lp-bell-item:hover { color: var(--text, #24262b); text-decoration: none; }
  .lp-bell-item.unread::before { content: ''; position: absolute; left: 11px; top: 16px; width: 7px; height: 7px; border-radius: 50%; background: var(--accent, #2f80c0); }
  .lp-bell-item-title { font-size: 13px; font-weight: 600; line-height: 1.35; }
  .lp-bell-item-text { font-size: 12.5px; color: var(--text-dim, #5f636b); margin-top: 2px; line-height: 1.4; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  div.lp-bell-item:has(.lp-bell-item-text) { cursor: pointer; }
  .lp-bell-item-text { white-space: pre-line; }
  .lp-bell-item-text a { color: var(--accent, #2f80c0); }
  .lp-bell-item-text.expanded { display: block; -webkit-line-clamp: unset; overflow: visible; }
  .lp-bell-item-time { font-size: 11px; color: var(--text-dimmer, #9a9ea6); margin-top: 4px; }
  .lp-bell-empty { padding: 18px 14px; font-size: 13px; color: var(--text-dim, #5f636b); text-align: center; }
  .lp-header-actions { display: flex; gap: 8px; align-items: center; }
  .lp-header-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 27px; min-width: 32px; padding: 0 10px; box-sizing: border-box; border-radius: 999px;
    border: 1px solid var(--border, #d0d0d5); background: var(--bg-card, #fff); color: var(--text-dim, #5f636b); font: inherit; font-size: 12px; text-decoration: none; cursor: pointer; }
  .lp-header .lp-bell { width: 27px; height: 27px; border-radius: 50%; }
  .lp-header-btn svg, .lp-header-btn .lp-i { width: 14px; height: 14px; }
  .lp-header-btn:hover, .lp-header-btn[aria-expanded="true"] { color: var(--accent, #2f80c0); border-color: var(--accent, #2f80c0); }
  .lp-header-menu { position: relative; }
  .lp-header-pop { position: absolute; right: 0; top: 40px; min-width: 190px; padding: 6px; background: var(--bg-card, #fff); border: 1px solid var(--border, #e2e2e6);
    border-radius: 12px; box-shadow: 0 12px 32px rgba(20, 22, 30, .16); z-index: 1200; }
  .lp-header-pop a, .lp-header-pop button { display: block; width: 100%; padding: 8px 10px; box-sizing: border-box; border: 0; border-radius: 7px; background: transparent; text-align: left;
    font: inherit; font-size: 13px; color: var(--text, #24262b); text-decoration: none; cursor: pointer; }
  .lp-header-pop a:hover, .lp-header-pop button:hover { background: rgba(47, 128, 192, .08); }
  .lp-header-pop[hidden] { display: none; }
  .lp-version-row { margin-top: 4px; padding: 6px 4px 2px; border-top: 1px solid var(--border, #e2e2e6); font-size: 11.5px; color: var(--muted, #6b6f78); }
  .lp-version-label { display: block; padding: 0 6px 2px; }
  .lp-header-pop .lp-version-row button { display: flex; align-items: center; gap: 6px; padding: 5px 6px; font-size: 12px; color: inherit; }
  /* Disposition « Backstage » (28/11, mode Projet) : bandeau sur toute la largeur, puis barre de gauche en bloc et contenu,
     mêmes dimensions et mêmes couleurs que layerpitch-backstage.html (src/backstage/02-styles.css). */
  :where(html.lp-framed) { --backstage-bg: #f2f3f5; --bg-sidebar: #e9ebef; }
  html.lp-framed body.lp-shell-on { background: var(--backstage-bg); }
  .lp-header, .lp-framed .lp-nav { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
  .lp-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; position: sticky; top: 12px; z-index: 900; box-sizing: border-box;
    padding: 8px 12px; border-radius: 12px; box-shadow: 0 1px 3px rgba(20,22,28,.08);
    background: color-mix(in srgb, var(--backstage-bg, #f2f3f5) 72%, transparent); -webkit-backdrop-filter: blur(14px) saturate(1.2); backdrop-filter: blur(14px) saturate(1.2); }
  .lp-header-title { font-size: 18px; font-weight: 700; color: var(--text, #24262b); }
  .lp-logo-title .lp-home-link { display: inline-flex; align-items: center; color: inherit; text-decoration: none; }
  .lp-framed .lp-crumbs, .lp-framed .lp-main .page { max-width: none; }
  @media (min-width: 821px) {
    .lp-shell.lp-framed { display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto 1fr; align-content: start; gap: 20px 28px;
      width: min(1400px, 92vw); margin: 0 auto; padding: 28px 0 0; }
    .lp-framed .lp-header { grid-column: 1 / -1; }
    .lp-framed .lp-nav { width: 196px; flex: none; align-self: start; top: 84px; height: auto; max-height: calc(100vh - 124px); border: 0; border-radius: 10px; padding: 16px 14px; scrollbar-width: thin; }
    .lp-framed .lp-main { padding: 0 0 80px; }
    .lp-framed .lp-nav-brand { display: none; }
    .lp-framed .lp-nav-top { justify-content: flex-end; margin: -6px -4px 8px 0; }
    .lp-framed .lp-nav-section { margin: 20px 0 8px; font-size: 10px; letter-spacing: .08em; }
    .lp-framed .lp-nav a.lp-item, .lp-framed .lp-ap-btn { border: 1px solid var(--border, #e2e2e6); border-radius: 6px; margin-bottom: 6px; padding: 9px 10px; font-size: 13px; box-sizing: border-box; }
    .lp-framed .lp-nav a.lp-item:hover { background: var(--bg-card, #fff); }
    .lp-framed .lp-nav a.lp-item[aria-current="page"] { background: #24262b; border-color: #262521; color: #fff; box-shadow: none; }
    .lp-framed .lp-nav a.lp-item.lp-highlight { background: var(--accent-soft, #e6eef8); border-color: var(--accent, #2f80c0); box-shadow: none; margin-bottom: 8px; }
    .lp-framed .lp-nav a.lp-sub { border: 0; padding: 5px 10px 5px 35px; font-size: 12.5px; }
    .lp-framed .lp-nav a.lp-sub[aria-current="page"] { background: transparent; color: var(--text, #24262b); }
    .lp-framed .lp-ap-pop { left: calc(4vw + 208px); }
    html.lp-sidebar-collapsed .lp-framed .lp-nav { width: 48px; padding: 12px 6px; }
    html.lp-sidebar-collapsed .lp-framed .lp-nav-top { justify-content: center; margin: 0 0 10px; flex-direction: column; align-items: center; }
    html.lp-sidebar-collapsed .lp-framed .lp-nav a.lp-item { padding: 8px 0; }
  }
  /* Nouvelle barre (feu vert new_nav) */
  .lp-space { display: flex; gap: 2px; padding: 2px; margin: 0 0 10px; border: 1px solid var(--border, #e2e2e6); border-radius: 8px; }
  .lp-space-tab { flex: 1; text-align: center; padding: 5px 4px; border-radius: 6px; font-size: 12px; font-weight: 600; color: var(--text-dim, #5f636b); text-decoration: none; }
  .lp-space-tab[aria-current="true"] { background: var(--accent, #2f80c0); color: var(--on-accent, #fff); }
  .lp-group { margin-top: 14px; }
  .lp-group-row { display: flex; align-items: center; gap: 4px; margin-bottom: 4px; }
  .lp-group-title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; padding: 2px 8px; border: 0; background: none; font: inherit; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--text-dimmer, #9a9ea6); cursor: pointer; text-align: left; }
  .lp-group-title:hover { color: var(--text, #24262b); }
  .lp-chevron { margin-left: auto; width: 6px; height: 6px; flex: 0 0 auto; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(45deg) translate(-1px, -1px); }
  .lp-closed .lp-chevron { transform: rotate(-45deg); }
  .lp-closed .lp-group-body { display: none; }
  .lp-group-dot { display: none; width: 7px; height: 7px; border-radius: 50%; background: var(--accent, #2f80c0); }
  .lp-closed .lp-group-dot { display: inline-block; }
  .lp-group-info { display: none; width: 22px; height: 22px; padding: 0; border: 1px solid var(--border, #e2e2e6); border-radius: 50%; background: none; color: var(--text-dimmer, #9a9ea6); font: inherit; font-size: 11px; cursor: pointer; }
  @media (hover: none), (max-width: 820px) { .lp-group-info { display: inline-block; } }
  .lp-group-help { margin: 0 8px 6px; font-size: 11.5px; line-height: 1.4; color: var(--text-dim, #5f636b); }
  .lp-group-help[hidden] { display: none; }
  .lp-nav span.lp-item.lp-disabled { display: flex; align-items: center; gap: 9px; padding: 7px 10px; font-size: 13.5px; color: var(--text-dimmer, #9a9ea6); cursor: default; }
  .lp-soon { margin-left: auto; font-size: 10px; border: 1px solid var(--border, #e2e2e6); border-radius: 999px; padding: 0 6px; }
  .lp-foot-links { margin-top: 18px; padding-top: 10px; border-top: 1px solid var(--border, #e2e2e6); }
  .lp-nav-switch { font-size: 12px; color: var(--text-dim, #5f636b); }
  .lp-nav.lp-nav-new a.lp-item { padding-top: 6px; padding-bottom: 6px; }
  .lp-framed .lp-nav.lp-nav-new a.lp-item, .lp-framed .lp-nav.lp-nav-new span.lp-item { border: 0; margin-bottom: 1px; padding: 6px 8px; font-size: 13px; }
  html[data-theme="dark"] .lp-framed .lp-nav.lp-nav-new a.lp-item[aria-current="page"] { background: var(--accent, #2f80c0); }
  @media (min-width: 821px) {
    html.lp-sidebar-collapsed .lp-space, html.lp-sidebar-collapsed .lp-group-row, html.lp-sidebar-collapsed .lp-group-help,
    html.lp-sidebar-collapsed .lp-soon, html.lp-sidebar-collapsed .lp-nav span.lp-item > span { display: none; }
    html.lp-sidebar-collapsed .lp-closed .lp-group-body { display: block; }
    html.lp-sidebar-collapsed .lp-nav span.lp-item { justify-content: center; padding: 9px 0; }
    html.lp-sidebar-collapsed .lp-group { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border, #e2e2e6); }
  }
  .lp-shell.lp-bare .lp-main { padding: 0; }
  .lp-shell.lp-bare .lp-crumbs { display: none; }
  @media (max-width: 820px) {
    .lp-shell.lp-bare .lp-crumbs { display: flex; padding: 8px 12px 0; margin: 0; }
    .lp-nav { position: fixed; left: 0; top: 0; z-index: 1000; transform: translateX(-100%); transition: transform .2s ease; box-shadow: 0 0 40px rgba(0,0,0,.18); }
    .lp-shell.lp-open .lp-nav { transform: none; }
    .lp-main { padding: 14px 16px 50px; }
    .lp-menu-btn { display: inline-block; }
    .lp-shell.lp-framed { flex-direction: column; }
    .lp-framed .lp-header { position: static; margin: 14px 16px 0; }
  }`;

  // Barre repliée (28/09, demande de Jules-Antoine) : un seul réglage pour toutes les pages, Backstage compris. La classe
  // est posée sur <html> dès le chargement du script, avant l'affichage, pour éviter que la barre saute. Sans effet sur
  // téléphone (la barre y est déjà cachée derrière « Menu »).
  const COLLAPSE_KEY = 'layerpitch_sidebar_collapsed';
  function isCollapsed() { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (e) { return false; } }
  function setCollapsed(on) {
    try { localStorage.setItem(COLLAPSE_KEY, on ? '1' : '0'); } catch (e) { /* stockage indisponible : le temps de la page */ }
    document.documentElement.classList.toggle('lp-sidebar-collapsed', on);
    document.querySelectorAll('.lp-collapse-btn').forEach(syncCollapseBtn);
  }
  document.documentElement.classList.toggle('lp-sidebar-collapsed', isCollapsed());
  // Le réglage suit d'un onglet à l'autre.
  window.addEventListener('storage', e => { if (e.key === COLLAPSE_KEY) setCollapsed(e.newValue === '1'); });

  const COLLAPSE_CSS = `
  .lp-collapse-btn { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; flex: 0 0 auto;
    border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--text-dim, #5f636b); cursor: pointer; }
  .lp-collapse-btn:hover { background: rgba(47, 128, 192, .08); border-color: var(--border, #e2e2e6); color: var(--accent, #2f80c0); }
  .lp-collapse-btn svg, .lp-collapse-btn .lp-i { transition: transform .15s ease; }
  html.lp-sidebar-collapsed .lp-collapse-btn svg, html.lp-sidebar-collapsed .lp-collapse-btn .lp-i { transform: rotate(180deg); }
  @media (max-width: 820px) { .lp-collapse-btn { display: none; } }`;
  function syncCollapseBtn(b) {
    const label = tr(isCollapsed() ? 'expand' : 'collapse');
    b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-expanded', String(!isCollapsed()));
  }
  function collapseButton() {
    if (!document.getElementById('lpCollapseCss')) {
      const st = document.createElement('style'); st.id = 'lpCollapseCss'; st.textContent = COLLAPSE_CSS; document.head.appendChild(st);
    }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lp-collapse-btn';
    b.innerHTML = '<span class="lp-i lp-i-chevrons-left" aria-hidden="true"></span>';
    b.addEventListener('click', () => setCollapsed(!isCollapsed()));
    syncCollapseBtn(b);
    return b;
  }

  // ---- Bouton « ? » : aide contextuelle allumée / éteinte (18/11, feu vert help_toggle) ----
  // Même réglage que « Aide contextuelle » dans les Réglages rapides de l'Accueil (profiles.home_prefs.help_off, repli dans
  // ce navigateur : lp_home_prefs_v1). Posé à côté du bouton de repli de la barre : visible sur toutes les pages qui ont la
  // barre, Backstage compris (l'Atelier, dans son cadre du Backstage, suit par l'événement « storage » et par un message).
  // Les bulles elles-mêmes : Backstage = son propre moteur (12-bulles-d-aide.js), autres pages = layerpitch-help-engine.js.
  const HOME_PREFS_LOCAL = 'lp_home_prefs_v1';
  function helpIsOff() {
    try { return !!(JSON.parse(localStorage.getItem(HOME_PREFS_LOCAL) || '{}') || {}).help_off; } catch (e) { return false; }
  }
  function helpBroadcast() {
    const off = helpIsOff();
    document.querySelectorAll('.lp-help-btn').forEach(syncHelpBtn);
    window.dispatchEvent(new CustomEvent('lp-help-change', { detail: { off } }));
    document.querySelectorAll('iframe').forEach(f => { try { f.contentWindow.postMessage({ source: 'lp-shell', type: 'help', off }, '*'); } catch (e) { /* cadre fermé */ } });
  }
  function helpSetOff(off) {
    try { const cur = JSON.parse(localStorage.getItem(HOME_PREFS_LOCAL) || '{}') || {}; cur.help_off = !!off; localStorage.setItem(HOME_PREFS_LOCAL, JSON.stringify(cur)); } catch (e) { /* stockage indisponible : le temps de la page */ }
    helpBroadcast();
    try {
      const c = window.LayerPitchSupabaseClient && window.LayerPitchSupabaseClient.getClient();
      if (c && !new URLSearchParams(location.search).has('tuto') && !new URLSearchParams(location.search).has('demo')) Promise.resolve(c.rpc('set_my_home_prefs', { p: { help_off: !!off } })).catch(() => { /* le choix reste dans ce navigateur */ });
    } catch (e) { /* idem */ }
  }
  // Le compte fait foi : au chargement, on recopie son choix dans ce navigateur (les autres pages et l'Atelier le lisent ici).
  let helpSynced = false;
  async function helpSyncFromAccount() {
    if (helpSynced) return; helpSynced = true;
    try {
      const c = window.LayerPitchSupabaseClient.getClient();
      const { data, error } = await c.from('profiles').select('home_prefs').maybeSingle();
      if (error || !data || !data.home_prefs || typeof data.home_prefs.help_off !== 'boolean') return;
      if (data.home_prefs.help_off !== helpIsOff()) {
        const cur = JSON.parse(localStorage.getItem(HOME_PREFS_LOCAL) || '{}') || {}; cur.help_off = data.home_prefs.help_off;
        localStorage.setItem(HOME_PREFS_LOCAL, JSON.stringify(cur)); helpBroadcast();
      }
    } catch (e) { /* hors ligne ou migration pas encore appliquée */ }
  }
  // La barre du Backstage est posée avant que la session soit relue : on attend la session, et un échec n'est jamais retenu
  // (on réessaie plutôt que de rester sans « ? » jusqu'au prochain chargement).
  let helpFlagPromise = null;
  function helpFlagAllowed(ctx) {
    if (ctx && ctx.flags) return Promise.resolve(!!ctx.flags.help_toggle);
    if (!helpFlagPromise) helpFlagPromise = (async () => {
      try {
        const { session } = await window.LayerPitchAuth.getSession();
        if (!session) { helpFlagPromise = null; return null; }
        const { data, error } = await window.LayerPitchSupabaseClient.getClient().rpc('my_feature_flags');
        if (error || !data) { helpFlagPromise = null; return null; }
        return !!data.find(f => f.key === 'help_toggle' && f.allowed);
      } catch (e) { helpFlagPromise = null; return null; }
    })();
    return helpFlagPromise;
  }
  const HELP_CSS = `
  .lp-help-btn { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; flex: 0 0 auto;
    border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--text-dim, #5f636b); cursor: pointer; }
  .lp-help-btn[hidden] { display: none !important; }
  .lp-help-btn:hover { background: rgba(47, 128, 192, .08); border-color: var(--border, #e2e2e6); color: var(--accent, #2f80c0); }
  .lp-help-btn[aria-pressed="true"] { background: rgba(47, 128, 192, .14); border-color: var(--accent, #2f80c0); color: var(--accent, #2f80c0); }
  .lp-nav-top .lp-help-btn { margin-left: auto; margin-right: 4px; }
  .lp-help-btn-own { display: flex; margin: -6px -4px 8px auto; }
  html.lp-sidebar-collapsed .lp-help-btn-own { margin: 0 auto 10px; }
  html.lp-sidebar-collapsed .lp-nav-top .lp-help-btn { margin: 4px 0 0; }
  html.lp-sidebar-collapsed .lp-nav-top { flex-wrap: wrap; }
  /* Aide coupée (16/12, retour bêta : « quand désactivé, le point d'interrogation apparaît quand même ») : le bouton reste
     (c'est lui qui la rallume) mais se voit barré et estompé ; les « ? » des sections de la barre disparaissent. */
  .lp-help-btn { position: relative; }
  .lp-help-btn[aria-pressed="false"] svg { opacity: .45; }
  .lp-help-btn[aria-pressed="false"]::after { content: ''; position: absolute; left: 5px; right: 5px; top: 50%; border-top: 1.6px solid currentColor; transform: rotate(-45deg); opacity: .7; pointer-events: none; }
  body.lp-help-off .lp-group-info, body.lp-help-off .lp-group-help { display: none !important; }`;
  function syncHelpBtn(b) {
    const on = !helpIsOff(), label = tr(on ? 'helpOn' : 'helpOff');
    b.setAttribute('aria-pressed', String(on)); b.title = label; b.setAttribute('aria-label', label);
  }
  function helpButton() {
    if (!document.getElementById('lpHelpCss')) {
      const st = document.createElement('style'); st.id = 'lpHelpCss'; st.textContent = HELP_CSS; document.head.appendChild(st);
    }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lp-help-btn'; b.hidden = true;
    b.innerHTML = '<span class="lp-i lp-i-circle-help" aria-hidden="true"></span>';
    b.addEventListener('click', () => helpSetOff(!helpIsOff()));
    syncHelpBtn(b);
    return b;
  }
  // Pose le bouton dans `place(b)` quand le feu vert est ouvert pour cette personne ; sans session ou feu vert fermé : rien.
  function mountHelpButton(place, ctx) {
    const b = helpButton(); place(b);
    const attempt = n => helpFlagAllowed(ctx).then(ok => {
      if (ok) { b.hidden = false; helpSyncFromAccount(); }
      else if (ok === null && n < 3 && !ctx) setTimeout(() => attempt(n + 1), 1500 * (n + 1)); // session pas encore prête : on réessaie
      // sinon : le bouton reste caché (la page peut encore le montrer par setHelpAllowed, voir plus bas)
    });
    attempt(0);
    return b;
  }
  window.addEventListener('storage', e => { if (e.key === HOME_PREFS_LOCAL) helpBroadcast(); });
  // Le Backstage connaît déjà ses feux verts (14-connexion-abonnement-admin.js) : il le dit ici, sans attendre une 2e lecture.
  function setHelpAllowed(ok) {
    helpFlagPromise = Promise.resolve(!!ok);
    document.querySelectorAll('.lp-help-btn').forEach(b => { b.hidden = !ok; });
    if (ok) helpSyncFromAccount();
  }

  // Barre repliée : le libellé caché d'une rubrique apparaît en infobulle au survol (calculé au moment du survol, pour
  // suivre la langue affichée ; une infobulle déjà prévue par la page n'est jamais remplacée).
  function wireCollapsedTooltips(nav, selector) {
    nav.addEventListener('mouseover', e => {
      const it = e.target.closest(selector); if (!it || !nav.contains(it)) return;
      if (isCollapsed()) {
        if (!it.title || it.dataset.lpAutoTitle) { it.title = it.textContent.replace(/\s+/g, ' ').trim(); it.dataset.lpAutoTitle = '1'; }
      } else if (it.dataset.lpAutoTitle) { it.removeAttribute('title'); delete it.dataset.lpAutoTitle; }
    });
  }
  // Pour une page qui a sa propre barre (Backstage) : ajoute le bouton en haut de la barre et les infobulles. La page
  // fournit elle-même l'apparence repliée (règles sous html.lp-sidebar-collapsed).
  function collapsible(nav, { selector } = {}) {
    if (!nav || nav.querySelector(':scope > .lp-collapse-btn')) return;
    const b = collapseButton(); b.classList.add('lp-collapse-btn-own');
    nav.insertBefore(b, nav.firstChild);
    mountHelpButton(hb => { hb.classList.add('lp-help-btn-own'); nav.insertBefore(hb, b.nextSibling); });
    wireCollapsedTooltips(nav, selector || 'a, button');
  }

  // ---- Centre de notifications commun (28/09 soir) ----
  // Une seule cloche partout : pages d'espace (barre commune, en haut à droite) ET Backstage (sa cloche d'en-tête lit les
  // mêmes données via LayerPitchShell.startInbox / onInbox). Sources : annonces LayerPitch, messages reçus par le
  // formulaire de contact des AdReels, nouveautés des Projets depuis ta dernière visite (messages, notes qui te sont
  // adressées, modifications des autres : my_project_updates, migration 20260928190000), invitations en attente.
  // Vérifié toutes les minutes (et au retour sur l'onglet) ; ce qui arrive entretemps fait apparaître une pastille et un
  // petit bandeau (LayerPitchNotify). Rien n'est lu directement dans les tables des Projets : tout passe par les RPC.
  const INBOX_POLL_MS = 60 * 1000;
  const inbox = { items: [], started: false, known: null, listeners: [], timer: null };
  function i18nOf(ns, key, vars) {
    const I = window.LAYERPITCH_I18N || {};
    let s = ((I[lang()] || {})[ns] || {})[key] || ((I.fr || {})[ns] || {})[key] || key;
    if (vars) Object.keys(vars).forEach(k => { s = s.split('{' + k + '}').join(vars[k] == null ? '' : vars[k]); });
    return s;
  }
  const personName = n => n || i18nOf('people', 'unnamed');
  function relTime(iso) {
    try {
      const diff = Math.round((new Date(iso).getTime() - Date.now()) / 1000), abs = Math.abs(diff);
      const rtf = new Intl.RelativeTimeFormat(lang(), { numeric: 'auto' });
      if (abs < 60) return rtf.format(0, 'second');
      if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
      if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
      if (abs < 30 * 86400) return rtf.format(Math.round(diff / 86400), 'day');
      return new Date(iso).toLocaleDateString(lang() === 'en' ? 'en-GB' : 'fr-FR');
    } catch (e) { return ''; }
  }
  // Invitations en attente (co-ayants droit, équipe, Projets) : la liste des co-ayants droit contient aussi les invitations
  // déjà traitées ; équipe et Projets : seulement celles en attente.
  async function countInvitations(client) {
    const counts = await Promise.all([client.rpc('my_rights_invitations'), client.rpc('my_team_invitations'), client.rpc('my_project_invitations'), client.rpc('my_album_invitations')]);
    return counts.reduce((n, r) => n + (Array.isArray(r.data) ? r.data.filter(x => !x.status || x.status === 'pending' || x.status === 'invited').length : 0), 0);
  }
  // Résumé d'un Projet : « 3 nouveaux messages · 2 modifications · 1 note pour toi » + le détail le plus récent.
  function projectItem(u) {
    const parts = [];
    if (u.newMessages) parts.push(tr('inboxMessages', { n: u.newMessages }));
    if (u.addressedNotes) parts.push(tr('inboxNotes', { n: u.addressedNotes }));
    if (u.assignedTasks) parts.push(tr('inboxTasks', { n: u.assignedTasks })); // tâches qui te sont assignées (4/11)
    if (u.addedAssets) parts.push(tr('inboxAssets', { n: u.addedAssets })); // dépôt groupé = une seule mention (lot 10, 18/12)
    if (u.changes - (u.addedAssets || 0) > 0) parts.push(tr('inboxChanges', { n: u.changes - (u.addedAssets || 0) }));
    const c = (u.lastChanges || [])[0];
    const detail = u.lastMessage && (!c || u.lastMessage.createdAt >= c.createdAt)
      ? `${personName(u.lastMessage.authorName)} : « ${u.lastMessage.excerpt || '📎'} »`
      : c ? `${personName(c.actorName)} ${i18nOf('projects', 'act_' + c.kind, { title: (c.payload && (c.payload.title || c.payload.label)) || (/^(member|transfer|project_transferred)/.test(c.kind) ? personName('') : '') })}` : '';
    return { key: 'project:' + u.projectId + ':' + u.latestAt, kind: 'project', unread: true, createdAt: u.latestAt, projectTitle: u.title,
      title: tr('inboxProjectTitle', { title: u.title, what: parts.join(' · ') }), text: detail, href: 'projet.html?id=' + encodeURIComponent(u.projectId) };
  }
  // Canal de section suivi avec du neuf : « Projet · # Section : 2 nouveaux messages » + le dernier message ; mène au canal.
  function sectionItem(u) {
    return { key: 'section:' + u.sectionId + ':' + u.latestAt, kind: 'project', unread: true, createdAt: u.latestAt, projectTitle: u.title,
      title: tr('inboxSectionTitle', { title: u.title, section: u.sectionTitle, n: u.unread }),
      text: u.lastMessage ? `${personName(u.lastMessage.authorName)} : « ${u.lastMessage.excerpt || '📎'} »` : '',
      href: 'projet.html?id=' + encodeURIComponent(u.projectId) + '&channel=' + encodeURIComponent(u.sectionId) };
  }
  // Notification déjà vue (19/12, migration 20261219100000) : événement des 30 derniers jours antérieur à ta dernière visite du Projet ;
  // elle reste dans la cloche, sans point ni compte, et mène au Projet. Feu vert fermé ou base pas migrée = aucune ligne.
  function historyItem(u) {
    const who = personName(u.actorName);
    const what = u.source === 'message' ? `« ${u.excerpt || '📎'} »`
      : i18nOf('projects', 'act_' + u.kind, { title: (u.payload && (u.payload.title || u.payload.label)) || (/^(member|transfer|project_transferred)/.test(u.kind) ? personName('') : '') });
    return { key: 'history:' + u.projectId + ':' + u.kind + ':' + u.createdAt, kind: 'history', unread: false, createdAt: u.createdAt, projectTitle: u.title,
      title: tr('inboxHistoryTitle', { title: u.title }), text: u.source === 'message' ? `${who} : ${what}` : `${who} ${what}`,
      href: 'projet.html?id=' + encodeURIComponent(u.projectId) };
  }
  async function fetchInbox() {
    const client = window.LayerPitchSupabaseClient.getClient();
    const [ann, reads, contact, updates, invitations, sectionUpdates, accessReqs, reviews, history] = await Promise.all([
      client.from('admin_messages').select('id, body, title, created_at').order('created_at', { ascending: false }).limit(20),
      client.from('admin_message_reads').select('message_id'),
      client.from('contact_messages').select('id, ad_reel_label, sender_name, sender_email, created_at, seen_at').order('created_at', { ascending: false }).limit(20),
      client.rpc('my_project_updates'),
      countInvitations(client).catch(() => 0),
      client.rpc('my_section_updates'), // canaux de section suivis (migration 20261007070000) ; absent ou fermé = liste vide
      client.rpc('get_pending_access_requests'), // demandes d'accès à la bêta en attente : liste vide pour un compte non admin (filtrée par is_admin() côté base)
      client.rpc('my_review_updates'), // relecture client (23/11, migration 20261123010000) : remarques et décisions reçues ; base pas migrée = erreur, ignorée
      client.rpc('my_project_history'), // notifications déjà vues, 30 jours (19/12) ; feu vert fermé ou base pas migrée = liste vide
    ]);
    const seen = new Set((reads.data || []).map(r => r.message_id));
    const L = lang();
    const list = [];
    (ann.data || []).forEach(m => list.push({ key: 'ann:' + m.id, kind: 'announcement', createdAt: m.created_at, unread: !seen.has(m.id),
      title: (m.title && (m.title[L] || m.title.fr)) || i18nOf('backstage', 'inboxAnnouncementTitle'), text: (m.body && (m.body[L] || m.body.fr)) || '' }));
    (contact.data || []).forEach(m => list.push({ key: 'contact:' + m.id, kind: 'contact', createdAt: m.created_at, unread: !m.seen_at,
      title: i18nOf('backstage', 'inboxContactTitle', { name: m.sender_name }), text: i18nOf('backstage', 'inboxContactBody', { adreel: m.ad_reel_label, email: m.sender_email }) }));
    (Array.isArray(updates.data) ? updates.data : []).forEach(u => list.push(projectItem(u)));
    (Array.isArray(sectionUpdates && sectionUpdates.data) ? sectionUpdates.data : []).forEach(u => list.push(sectionItem(u)));
    (Array.isArray(history && history.data) ? history.data : []).forEach(u => list.push(historyItem(u)));
    // Demandes d'accès à la bêta en attente (admin) : une seule ligne, dont la clé change à chaque nouvelle demande (donc le bandeau
    // d'arrivée s'affiche) ; un clic mène au panneau admin, famille « Accès et invitations ».
    const pending = Array.isArray(accessReqs && accessReqs.data) ? accessReqs.data : [];
    if (pending.length) {
      const newest = pending.reduce((a, b) => (new Date(b.created_at) > new Date(a.created_at) ? b : a));
      const maxId = pending.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
      list.push({ key: 'access:' + maxId + ':' + pending.length, kind: 'access', unread: true, createdAt: newest.created_at,
        title: pending.length === 1 ? tr('inboxAccessOne', { email: newest.email }) : tr('inboxAccessMany', { n: pending.length }),
        text: pending.length === 1 ? (newest.message || '') : tr('inboxAccessLatest', { email: newest.email }),
        href: 'admin.html?section=access' });
    }
    // Relecture client : une ligne par lien (un client), qui mène au morceau (Backstage) ou au montage (atelier). Elle disparaît quand
    // le propriétaire ouvre les remarques de ce lien.
    (Array.isArray(reviews && reviews.data) ? reviews.data : []).forEach(u => {
      const what = [u.comments ? tr('inboxReviewComments', { n: u.comments }) : '', u.decisions ? tr('inboxReviewDecisions', { n: u.decisions }) : ''].filter(Boolean).join(' · ');
      const excerpt = u.lastKind === 'decision' ? String(u.lastExcerpt || '').replace(/:.*$/, '') : (u.lastExcerpt || '');
      list.push({ key: 'review:' + u.linkId + ':' + u.latestAt, kind: 'review', unread: true, createdAt: u.latestAt,
        title: tr('inboxReviewTitle', { title: u.title || '', who: u.label ? ' (' + u.label + ')' : '', what }),
        text: `${u.kind === 'track' || u.lastAuthor ? u.lastAuthor || '' : personName('')} : « ${excerpt} »`,
        href: u.kind === 'track' ? 'layerpitch-backstage.html?tab=library&review=' + encodeURIComponent(u.targetId)
          : 'atelier.html?' + new URLSearchParams(Object.assign(u.packId ? { id: u.packId } : {}, { montage: u.targetId })).toString() });
    });
    if (invitations) list.push({ key: 'invitations:' + invitations, kind: 'invitation', unread: true, createdAt: new Date().toISOString(),
      title: tr('inboxInvitations', { n: invitations }), text: '', href: 'invitation.html' });
    list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    // Le non lu passe toujours ; les éléments déjà vus (dont l'historique des Projets) complètent jusqu'à 30.
    const room = Math.max(0, 30 - list.filter(it => it.unread).length); let kept = 0;
    return list.filter(it => it.unread || kept++ < room);
  }
  // Début d'un texte pour le petit bandeau d'arrivée : une ligne, coupé proprement sur un mot.
  function toastExcerpt(text, max) {
    max = max || 120;
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max), sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd() + '…';
  }
  // Ouvre la cloche : celle du Backstage (#btnInboxBell, déjà ouverte = on ne la referme pas) ou celle des autres pages.
  function openBell() {
    const bk = document.getElementById('btnInboxBell');
    if (bk) { const dd = document.getElementById('inboxBellDropdown'); if (dd && dd.hidden) bk.click(); return; }
    if (!inbox.open) { const b = document.getElementById('lpBell'); if (b) b.click(); }
  }
  async function refreshInbox() {
    try {
      const { session } = await window.LayerPitchAuth.getSession();
      if (!session) return;
      const list = await fetchInbox();
      // Petit bandeau pour ce qui vient d'arriver (pas au premier chargement de la page).
      let held = [];
      if (inbox.known && window.LayerPitchNotify) {
        // Seules les annonces de LayerPitch ouvrent une carte (8/10, décision de Jules-Antoine) : les autres notifications (messages de contact, Projets, invitations) restent dans la cloche, sans pop-up.
        const fresh = list.filter(it => it.kind === 'announcement' && it.unread && !inbox.known.has(it.key));
        // Carte sous la cloche : le titre et le début du message seulement (une annonce longue montrée en entier faisait un bandeau plus haut que l'écran) ; un clic ouvre la cloche, où le message est en entier.
        // Pendant une visite guidée ou une leçon, pas de carte sous la cloche (16/12, retour bêta : « la cloche qui s'ouvre pendant
        // le tutoriel, c'est confusant ») ; l'annonce reste non lue dans la cloche.
        // La carte attend la fin de la visite : ces messages ne sont pas comptés comme « déjà vus », le relevé suivant les montre.
        const touring = document.body && document.body.classList.contains('lp-guide-active');
        if (touring) held = fresh.map(it => it.key);
        if (fresh.length && !touring) {
          const one = fresh.length === 1 ? fresh[0] : null;
          window.LayerPitchNotify.inbox({
            title: one ? one.title : tr('inboxSeveral', { n: fresh.length }),
            text: one && one.text ? toastExcerpt(one.text) : '',
            anchor: '#btnInboxBell, #lpBell',
            onClick: openBell,
          });
        }
      }
      inbox.known = new Set(list.map(it => it.key).filter(k => !held.includes(k)));
      inbox.items = list;
      inbox.listeners.forEach(fn => { try { fn(list); } catch (e) { console.warn(e); } });
    } catch (e) { console.warn('notifications indisponibles', e); }
  }
  function startInbox() {
    if (inbox.started) return; inbox.started = true;
    refreshInbox();
    inbox.timer = setInterval(() => { if (!document.hidden) refreshInbox(); }, INBOX_POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshInbox(); });
  }
  function onInbox(fn) { inbox.listeners.push(fn); if (inbox.items.length || inbox.known) fn(inbox.items); }
  // Ouvrir la cloche vaut lecture des annonces et des messages de contact (les Projets, eux, sont lus en y allant).
  async function markInboxSeen() {
    const client = window.LayerPitchSupabaseClient.getClient();
    const has = k => inbox.items.some(it => it.unread && it.kind === k);
    await Promise.all([has('announcement') ? client.rpc('mark_admin_messages_seen') : null, has('contact') ? client.rpc('mark_contact_messages_seen') : null]);
    inbox.items.forEach(it => { if (it.kind === 'announcement' || it.kind === 'contact') it.unread = false; });
    inbox.listeners.forEach(fn => { try { fn(inbox.items); } catch (e) {} });
  }
  const BELL_ICON = '<span class="lp-i lp-i-bell" aria-hidden="true" style="width:17px;height:17px"></span>'; // Lucide (lot 3, layerpitch-icons.css)
  function renderBell() {
    const host = document.getElementById('lpBellHost'); if (!host) return;
    const list = inbox.items;
    const unread = list.filter(it => it.unread).length;
    const open = inbox.open;
    host.innerHTML = `<button type="button" class="lp-bell" id="lpBell" aria-haspopup="true" aria-expanded="${open ? 'true' : 'false'}" title="${esc(tr('inboxTitle'))}">${BELL_ICON}${unread ? `<span class="lp-bell-badge">${unread > 9 ? '9+' : unread}</span>` : ''}</button>
      ${open ? `<div class="lp-bell-panel" role="dialog" aria-label="${esc(tr('inboxTitle'))}"><div class="lp-bell-head">${esc(tr('inboxTitle'))}</div>
        ${list.length ? list.map(it => `<${it.href ? `a href="${esc(withLang(it.href))}"` : 'div'} class="lp-bell-item${it.unread ? ' unread' : ''}">
          <div class="lp-bell-item-title">${esc(it.title)}</div>${it.text ? `<div class="lp-bell-item-text">${linkify(it.text)}</div>` : ''}
          <div class="lp-bell-item-time">${esc(relTime(it.createdAt))}</div></${it.href ? 'a' : 'div'}>`).join('') : `<div class="lp-bell-empty">${esc(tr('inboxEmpty'))}</div>`}
      </div>` : ''}`;
    host.querySelector('#lpBell').onclick = e => {
      e.stopPropagation(); inbox.open = !inbox.open; renderBell();
      if (inbox.open && list.some(it => it.unread && (it.kind === 'announcement' || it.kind === 'contact'))) markInboxSeen();
    };
  }
  // Texte cliquable (8/10) : les adresses http(s) d'une annonce deviennent des liens (comme dans la cloche du Backstage).
  function linkify(t) { return esc(t).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>'); }
  // Un clic sur un message l'ouvre en entier (ou le referme) ; un clic sur un lien suit le lien, et une entrée qui est elle-même un lien garde son rôle.
  document.addEventListener('click', e => {
    const item = e.target.closest && e.target.closest('#lpBellHost div.lp-bell-item');
    if (!item || e.target.closest('a')) return;
    const text = item.querySelector('.lp-bell-item-text');
    if (text) text.classList.toggle('expanded');
  });
  document.addEventListener('click', e => { if (inbox.open && !e.target.closest('#lpBellHost')) { inbox.open = false; renderBell(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && inbox.open) { inbox.open = false; renderBell(); } });

  // Fenêtre « Apparence » (jour / nuit, couleur de fond, image de fond) : réglage local et commun à toutes les pages,
  // dessiné par layerpitch-appearance.js.
  function closeAppearance() { const p = document.getElementById('lpApPop'); if (p) p.remove(); }
  // fromGear : ouvert depuis le menu de la roue (pages à barre du haut, 19/12) ; sinon depuis la colonne de gauche (pages sans barre du haut).
  function toggleAppearance(fromGear) {
    if (document.getElementById('lpApPop')) { closeAppearance(); return; }
    const pop = document.createElement('div'); pop.className = 'lp-ap-pop' + (fromGear ? ' from-gear' : ''); pop.id = 'lpApPop'; pop.setAttribute('role', 'dialog');
    pop.innerHTML = `<div class="lp-ap-pop-head">${esc(tr('appearance'))}</div><div id="lpApHost"></div>`;
    document.body.appendChild(pop);
    window.LayerPitchAppearance.mountPanel(pop.querySelector('#lpApHost'));
  }
  // composedPath : le panneau se redessine au clic, l'élément cliqué n'est alors plus dans la page au moment du test.
  document.addEventListener('click', e => { if (!e.composedPath().some(n => n.id === 'lpApPop' || n.id === 'lpApBtn' || n.id === 'lpGearAp')) closeAppearance(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAppearance(); });

  let state = { active: null, crumbs: [], ctx: null, navHandler: null };

  // Session probable (jeton Supabase présent) : on pose la mise en page tout de suite pour éviter un saut à l'affichage.
  function hasStoredSession() {
    try { return Object.keys(localStorage).some(k => /^sb-.*-auth-token$/.test(k)); } catch (e) { return false; }
  }

  function wrap() {
    if (document.querySelector('.lp-shell')) return;
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    // Logo commun (layerpitch-logo.css) : barre latérale et bandeau.
    if (!document.querySelector('link[href^="layerpitch-logo.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'layerpitch-logo.css?v=1'; document.head.appendChild(l); }
    const shell = document.createElement('div'); shell.className = 'lp-shell';
    const nav = document.createElement('nav'); nav.className = 'lp-nav'; nav.setAttribute('aria-label', tr('navLabel'));
    const main = document.createElement('div'); main.className = 'lp-main';
    const crumbs = document.createElement('div'); crumbs.className = 'lp-crumbs';
    main.appendChild(crumbs);
    // Le contenu de la page (hors scripts) passe à droite de la barre.
    [...document.body.childNodes].forEach(n => { if (!(n.nodeType === 1 && n.tagName === 'SCRIPT')) main.appendChild(n); });
    shell.appendChild(nav); shell.appendChild(main);
    wireCollapsedTooltips(nav, 'a.lp-item');
    if (state.bare) shell.classList.add('lp-bare');
    document.body.insertBefore(shell, document.body.firstChild);
    document.body.classList.add('lp-shell-on');
    const pageWidth = getComputedStyle(document.querySelector('.lp-main .page') || main).maxWidth;
    if (pageWidth && pageWidth !== 'none') main.style.setProperty('--lp-page-width', pageWidth);
    // Téléphone : un clic à côté de la barre ouverte la referme.
    main.addEventListener('click', e => { if (shell.classList.contains('lp-open') && !e.target.closest('#lpMenuBtn')) shell.classList.remove('lp-open'); });
  }
  function unwrap() {
    const shell = document.querySelector('.lp-shell'); if (!shell) return;
    const main = shell.querySelector('.lp-main');
    [...main.childNodes].forEach(n => { if (!n.classList || !n.classList.contains('lp-crumbs')) document.body.insertBefore(n, shell); });
    shell.remove(); document.body.classList.remove('lp-shell-on'); document.documentElement.classList.remove('lp-framed');
  }

  async function loadContext() {
    const client = window.LayerPitchSupabaseClient.getClient();
    const A = window.LayerPitchAuth;
    const [{ composerId }, { studioId }, flagsRes, adminRes, preview] = await Promise.all([
      A.getMyComposerId(), A.getMyStudioId(), client.rpc('my_feature_flags'), client.rpc('is_admin'), A.getAdminPreview(),
    ]);
    // Suppression de compte demandée (29/09) : bandeau « suppression prévue le … » sur toutes les pages, avec lien pour annuler.
    let deletion = null;
    try { const d = await client.rpc('account_deletion_status'); if (d.data && d.data.scheduledFor) deletion = d.data.scheduledFor; } catch (e) { /* facultatif */ }
    const flags = {};
    (flagsRes.data || []).forEach(f => { flags[f.key] = !!f.allowed; });
    if (!flagsRes.error && window.LayerPitchAppearance && window.LayerPitchAppearance.setCharte) window.LayerPitchAppearance.setCharte(!!flags.charte_jour_nuit); // charte jour / nuit (08/12)
    const ctx = { composerId, studioId, flags, isAdmin: !!adminRes.data, preview, invitations: 0, deletion };
    // Leçons réservées aux studios (11/12) : le tutoriel (faux compte) relit ce souvenir pour savoir si le vrai compte a un studio.
    try { localStorage.setItem('lp_has_studio', studioId ? '1' : '0'); localStorage.setItem('lp_studio_only', studioId && !composerId ? '1' : '0'); } catch (e) { /* stockage indisponible */ }
    // Invitations en attente : pastille sur « Invitations ».
    try { ctx.invitations = await countInvitations(client); } catch (e) { /* compteur facultatif */ }
    return ctx;
  }

  function items(ctx) {
    const sections = [];
    const studioSpace = !!ctx.flags.studio_space;
    const composer = [];
    if (ctx.composerId) {
      composer.push({ id: 'backstage', icon: 'backstage', href: 'layerpitch-backstage.html' });
      composer.push({ id: 'account.sales', icon: 'sales', href: 'mon-compte.html?section=sales', label: 'sales' });
      sections.push({ label: 'sectionComposer', items: composer });
    }
    if (ctx.studioId) {
      const studio = studioSpace ? [
        ...(ctx.flags.studio_home ? [{ id: 'studio.home', icon: 'home', href: 'studio.html?tab=home' }] : []),
        { id: 'studio.library', icon: 'purchases', href: 'studio.html?tab=library' },
        { id: 'studio.custom', icon: 'custom', href: 'studio.html?tab=custom' },
        // Vidéos du studio (21/10) : montages, versions vidéo et bibliothèque vidéo de l'équipe (migration 20261021060000).
        { id: 'studio.video', icon: 'video', href: 'studio.html?tab=video' },
        { id: 'studio.team', icon: 'team', href: 'studio.html?tab=team' },
        { id: 'studio.plan', icon: 'plan', href: 'studio.html?tab=plan' },
      ] : [
        { id: 'studio.library', icon: 'purchases', href: 'library.html' },
      ];
      // Vente d'OST par un studio (29/09) : même feu vert que la vente d'albums (admin seulement pendant la bêta).
      if (studioSpace && ctx.flags.sell_albums) studio.splice(Math.max(0, studio.findIndex(i => i.id === 'studio.team')), 0, { id: 'studio.albums', icon: 'albums', href: 'studio.html?tab=albums' });
      if (!ctx.composerId) studio.push({ id: 'account.sales', icon: 'sales', href: 'mon-compte.html?section=sales', label: 'salesStudio' });
      sections.push({ label: 'sectionStudio', items: studio });
    }
    const common = [];
    // Boutique et Mes Adaptive OST (16/12, retour bêta) : rangées dans le menu du compte (roue de l'en-tête), plus dans la barre.
    // Annuaire des compositeurs (23/10) : feu vert « composer_directory » (admin seulement pendant la bêta).
    if (ctx.flags.composer_directory) common.push({ id: 'directory', icon: 'directory', href: 'annuaire.html' });
    if (ctx.flags.projects) common.push({ id: 'projects', icon: 'projects', href: 'projets.html' });
    // Page « Inviter » (17/11) : saisie d'e-mails + choix de la destination (Projet ou équipe studio) ; même feu vert que les Projets.
    if (ctx.flags.projects) common.push({ id: 'inviter', icon: 'inviter', href: 'inviter.html' });
    // Invitations (16/12, retour bêta) : plus d'entrée, une pastille sur Projets et la cloche.
    const projectsItem = common.find(i => i.id === 'projects'); if (projectsItem) projectsItem.badge = ctx.invitations;
    // Sans studio, aucune autre entrée ne mène aux achats (03/12). Même id que « Mes achats » : library.html le déclare actif.
    if (!ctx.studioId) common.push({ id: 'studio.library', icon: 'purchases', href: 'library.html', label: 'item_library' });
    common.push({ id: 'account', icon: 'account', href: 'mon-compte.html', children: [
      { id: 'account.profile', href: 'mon-compte.html?section=profile' },
      { id: 'account.subscription', href: 'mon-compte.html?section=subscription' },
      { id: 'account.billing', href: 'mon-compte.html?section=billing' },
      { id: 'account.documents', href: 'mon-compte.html?section=documents' },
    ] });
    sections.push({ label: 'sectionCommon', items: common });
    return sections;
  }

  // ---- Nouvelle barre « Ressources / Créations » (étape 3, feu vert « new_nav ») ----
  // La même barre que celle du Backstage (src/backstage/50-nouvelle-barre.js), sur toutes les autres pages, avec un sélecteur
  // Compositeur / Studio quand le compte a les deux. Mêmes réglages mémorisés (ancienne / nouvelle barre, sections repliées).
  const NAV_CHOICE_KEY = 'layerpitch_nav_choice', NAV_CLOSED_KEY = 'layerpitch_nav_closed', NAV_SPACE_KEY = 'layerpitch_nav_space';
  const stored = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const store = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ } };
  const closedSections = () => { try { const a = JSON.parse(stored(NAV_CLOSED_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const isDemo = () => { const q = new URLSearchParams(location.search); return q.has('tuto') || q.has('demo'); };
  // « Ancienne barre » retirée (16/12, retour bêta) : un ancien choix « old » n'est plus suivi.
  const useNewNav = ctx => !!ctx.flags.new_nav && !isDemo();
  const hasBothSpaces = ctx => !!(ctx.composerId && ctx.studioId && ctx.flags.studio_space);
  // L'espace affiché : celui de la page quand elle en a un (studio.*), sinon le dernier choisi (Projets, Boutique, Compte…).
  function currentSpace(ctx) {
    if ((state.active || '').startsWith('studio.')) { store(NAV_SPACE_KEY, 'studio'); return 'studio'; }
    if (!ctx.studioId) return 'composer';
    if (!ctx.composerId) return 'studio';
    return stored(NAV_SPACE_KEY) === 'studio' && ctx.flags.studio_space ? 'studio' : 'composer';
  }
  function newItems(ctx, space) {
    const f = ctx.flags;
    const bk = (tab, extra) => 'layerpitch-backstage.html?tab=' + tab + (extra || '');
    const admin = ctx.isAdmin && !(ctx.preview && ctx.preview.hideUnreleased);
    // Retours bêta du 16/12 (lot 2) : Invitations n'a plus d'entrée (pastille sur Projets + la cloche) ; Boutique et Mes Adaptive OST
    // passent dans le menu du compte ; Collections et Tarifs sortent de la barre ; ce qui touche à la vente est grisé « Bientôt ».
    const projects = f.projects ? [{ id: 'projects', icon: 'projects', href: 'projets.html', count: true, badge: ctx.invitations }] : [];
    const sellingSoon = !(f.sell_packs || f.sell_albums);
    if (space === 'studio') {
      // Barre studio réduite au strict nécessaire (un seul Projet par studio pour l'instant) : Accueil, Projets, une section
      // « Bientôt » grisée, puis le bas commun (Tutoriels, Faire un retour, Mon compte avec Mon palier, jauge de stockage).
      // Cachés pour l'instant : Vidéos, Musique, Équipe, Packs custom, Invitations, Mes Adaptive OST (pas de Vidéos dans Mon compte).
      const full = !!f.studio_space;
      return {
        home: full && f.studio_home ? { id: 'studio.home', icon: 'home', href: 'studio.html?tab=home' } : null,
        top: projects,
        sections: [
          { key: 'studioSoon', title: 'new_soon', help: 'new_helpStudioSoon', items: [
            { id: 'studio.albums', icon: 'albums', href: 'studio.html?tab=albums', soon: !(full && f.sell_albums) },
            { id: 'shop', icon: 'catalog', href: 'shop.html', label: 'new_shop', soon: !f.shop },
            { id: 'studio.library', icon: 'purchases', href: full ? 'studio.html?tab=library' : 'library.html', soon: !f.shop },
          ] },
        ],
        plan: full ? { id: 'studio.plan', href: 'studio.html?tab=plan', label: 'new_myPlan' } : null,
      };
    }
    const mine = !!ctx.composerId;
    // L'ordre des entrées ne change pas (rangé par usage, 16/12).
    return {
      home: mine && f.home_dashboard ? { id: 'composer.home', icon: 'home', href: bk('home'), label: 'item_studio.home' } : null,
      sections: [
        { key: 'resources', title: 'navSecResources', help: 'navHelpResources', items: mine ? [
          { id: 'composer.music', icon: 'music', href: bk('library'), label: 'new_music' },
          { id: 'composer.sfx', icon: 'sfx', href: bk('sfxLibrary'), label: 'new_sfx' },
          { id: 'composer.videos', icon: 'video', href: bk('videoLibrary'), label: 'new_videos', soon: !f.video_upload },
        ] : [] },
        { key: 'creations', title: 'navSecCreations', help: 'navHelpCreations', items: mine ? [
          { id: 'backstage', icon: 'adreels', href: bk('content'), label: 'new_adreels' },
          { id: 'composer.packs', icon: 'custom', href: bk('packs'), label: 'new_packs' },
          { id: 'composer.collections', icon: 'collections', href: bk('collections'), label: 'new_collections' },
          { id: 'composer.albums', icon: 'albums', href: bk('albums'), label: 'item_studio.albums', soon: !f.sell_albums },
          { id: 'composer.montage', icon: 'montage', href: bk('videoLibrary', '&sub=capture'), label: 'new_montage', soon: !f.video_upload },
        ] : [] },
        { key: 'common', title: 'navCommon', help: 'navHelpCommon', items: [
          ...projects,
          ...(ctx.studioId ? [] : [{ id: 'studio.library', icon: 'purchases', href: 'library.html', label: 'item_library' }]),
        ] },
        { key: 'audience', title: 'navSecAudience', help: 'navHelpAudience', items: mine ? [
          { id: 'composer.analytics', icon: 'analytics', href: bk('analytics'), label: 'new_analytics' },
          { id: 'account.sales', icon: 'sales', href: 'mon-compte.html?section=sales', label: 'new_sales', soon: sellingSoon },
          { id: 'composer.socials', icon: 'socials', href: bk('socials'), label: 'new_socials' },
        ] : [] },
      ],
    };
  }
  // Titres de section : mêmes textes que le Backstage (zone « backstage » du dictionnaire) ; le reste est dans « shell ».
  const sectionText = key => (key.startsWith('new_') ? tr(key) : i18nOf('backstage', key));
  function newNavHtml(ctx, link) {
    const space = currentSpace(ctx), menu = newItems(ctx, space), closed = closedSections();
    let html = '';
    if (hasBothSpaces(ctx)) {
      const tab = (key, href, label) => `<a class="lp-space-tab" data-space="${key}" href="${esc(withLang(href))}"${space === key ? ' aria-current="true"' : ''}>${esc(label)}</a>`;
      html += `<div class="lp-space" role="group" aria-label="${esc(tr('new_spaceLabel'))}">${tab('composer', 'layerpitch-backstage.html', tr('sectionComposer'))}${tab('studio', ctx.flags.studio_home ? 'studio.html?tab=home' : 'studio.html?tab=library', tr('sectionStudio'))}</div>`;
    }
    if (menu.home) html += link(menu.home, false);
    (menu.top || []).forEach(it => { html += link(it, false); });
    for (const s of menu.sections) {
      if (!s.items.length) continue;
      const shut = closed.includes(s.key) && !s.items.some(i => i.id === state.active);
      const pending = s.items.some(i => !i.soon && (i.badge || (i.count && projectsNews())));
      html += `<div class="lp-group${shut ? ' lp-closed' : ''}" data-section="${s.key}">
        <div class="lp-group-row"><button type="button" class="lp-group-title" aria-expanded="${!shut}" data-tip="${esc(sectionText(s.help))}"><span>${esc(sectionText(s.title))}</span>${pending ? '<span class="lp-group-dot"></span>' : ''}<span class="lp-chevron" aria-hidden="true"></span></button>
        <button type="button" class="lp-group-info" aria-label="${esc(sectionText(s.help))}">?</button></div>
        <p class="lp-group-help" hidden>${esc(sectionText(s.help))}</p>
        <div class="lp-group-body">${s.items.map(it => link(it, false) + (it.children && state.active && state.active.startsWith(it.id) ? it.children.map(c => link(c, true)).join('') : '')).join('')}</div></div>`;
    }
    // En bas : Tutoriels, Faire un retour, Compte (côté studio : avec Mon palier). Tarifs retiré le 12/12 (lot 2 du 16/12) ;
    // la page tarifs.html reste en place. Sans espace compositeur, « Faire un retour » ouvre le petit formulaire de cette page
    // (celui du Backstage n'est pas accessible à un compte studio seul).
    const foot = [{ id: 'tutorials', icon: 'tutorials', href: 'tutoriels.html' },
      ctx.composerId ? { id: 'feedback', icon: 'feedback', href: 'layerpitch-backstage.html?feedback=1', label: 'new_feedback' }
        : { id: 'feedback', icon: 'feedback', href: '#feedback', label: 'new_feedback', action: 'feedback' },
      { id: 'account', icon: 'account', href: 'mon-compte.html', label: 'new_account', children: [
        { id: 'account.profile', href: 'mon-compte.html?section=profile' },
        menu.plan || { id: 'account.subscription', href: 'mon-compte.html?section=subscription' },
        { id: 'account.billing', href: 'mon-compte.html?section=billing' }, { id: 'account.documents', href: 'mon-compte.html?section=documents' }] }];
    html += '<div class="lp-foot-links">';
    for (const it of foot) {
      html += link(it, false);
      const here = (state.active || '').startsWith(it.id + '.') || (it.children || []).some(c => c.id === state.active);
      if (it.children && here && state.active !== 'account.sales') html += it.children.map(c => link(c, true)).join('');
    }
    return html + '</div>';
  }
  const projectsNews = () => inbox.items.filter(it => it.kind === 'project' && it.unread).length;
  function wireNewNav(nav) {
    nav.querySelectorAll('.lp-group').forEach(g => {
      const key = g.dataset.section, title = g.querySelector('.lp-group-title');
      // Bulle d'aide au survol, masquée quand l'aide contextuelle est éteinte ; au doigt, le « ? » montre la phrase.
      title.addEventListener('mouseenter', () => { if (helpIsOff()) title.removeAttribute('title'); else title.title = title.dataset.tip; });
      title.addEventListener('click', () => {
        const shut = !g.classList.contains('lp-closed');
        g.classList.toggle('lp-closed', shut); title.setAttribute('aria-expanded', String(!shut));
        store(NAV_CLOSED_KEY, JSON.stringify(closedSections().filter(k => k !== key).concat(shut ? [key] : [])));
      });
      g.querySelector('.lp-group-info').addEventListener('click', () => { const p = g.querySelector('.lp-group-help'); p.hidden = !p.hidden; });
    });
    nav.querySelectorAll('.lp-space-tab').forEach(a => a.addEventListener('click', () => store(NAV_SPACE_KEY, a.dataset.space)));
  }

  // Accueil de la personne (16/12, retour bêta : le logo menait à la page Compte) : celui de l'espace affiché ; sans Accueil
  // (invité sans espace compositeur ni studio), ses Projets.
  function homeHref(ctx) {
    if (!ctx) return 'projets.html';
    const f = ctx.flags || {};
    if (currentSpace(ctx) === 'studio' && ctx.studioId) return f.studio_space && f.studio_home ? 'studio.html?tab=home' : 'projets.html';
    if (ctx.composerId) return 'layerpitch-backstage.html?tab=home';
    return f.projects ? 'projets.html' : 'mon-compte.html';
  }
  function syncHomeLinks(ctx) {
    document.querySelectorAll('.lp-home-link').forEach(a => { a.href = withLang(homeHref(ctx)); });
  }
  function renderNav() {
    const nav = document.querySelector('.lp-nav'); if (!nav || !state.ctx) return;
    const ctx = state.ctx;
    syncHomeLinks(ctx);
    const fresh = useNewNav(ctx);
    nav.classList.toggle('lp-nav-new', fresh);
    const isActive = id => state.active === id || (state.active || '').startsWith(id + '.');
    const link = (it, sub) => {
      const badge = (it.badge || 0) + (it.count && fresh ? projectsNews() : 0);
      const body = `${sub ? '' : icon(it.icon)}<span>${esc(tr(it.label || 'item_' + it.id))}</span>${it.soon ? `<span class="lp-soon">${esc(tr('new_soon'))}</span>` : ''}${badge ? `<span class="lp-badge">${esc(badge > 9 ? '9+' : badge)}</span>` : ''}`;
      if (it.soon) return `<span class="lp-item lp-disabled" aria-disabled="true">${body}</span>`;
      return `<a class="lp-item${sub ? ' lp-sub' : ''}" data-nav="${esc(it.id)}"${it.action ? ` data-action="${esc(it.action)}"` : ''} href="${esc(withLang(it.href))}"${state.active === it.id || (!sub && !it.children && isActive(it.id)) ? ' aria-current="page"' : ''}>${body}</a>`;
    };
    let html = `<div class="lp-nav-top"><a class="lp-nav-brand lp-home-link" href="${esc(withLang(homeHref(ctx)))}" aria-label="LayerPitch"><span class="lp-logo"></span></a></div>`;
    if (fresh) html += newNavHtml(ctx, link);
    else {
      // Tutoriels (21/11) : lien mis en valeur en haut de la barre, pour les compositeurs comme pour les studios ; la page est publique.
      html += `<a class="lp-item lp-highlight" href="${esc(withLang('tutoriels.html'))}">${icon('tutorials')}<span>${esc(tr('item_tutorials'))}</span></a>`;
      for (const s of items(ctx)) {
        html += `<div class="lp-nav-section">${esc(tr(s.label))}</div>`;
        for (const it of s.items) {
          html += link(it, false);
          if (it.children && isActive(it.id)) html += it.children.map(c => link(c, true)).join('');
        }
      }
      // Lien Tarifs retiré (12/12, repris dans le lot 2 du 16/12) ; la page tarifs.html reste en place.
    }
    if (ctx.isAdmin) html += previewHtml(ctx.preview || {});
    // Pages à barre du haut : « Apparence » est dans le menu de la roue (19/12, tous les réglages au même endroit) ; les autres pages gardent le bouton ici.
    if (window.LayerPitchAppearance && !state.header) html += `<button type="button" class="lp-ap-btn" id="lpApBtn" title="${esc(tr('appearance'))}">${icon('appearance')}<span>${esc(tr('appearance'))}</span></button>`;
    // Confidentialité et mentions légales (audit vie privée du 9/12, B2) : liens discrets en bas de la barre.
    const legal = lang() === 'en' ? ['https://www.layerpitch.com/en/privacy', 'Privacy', 'https://www.layerpitch.com/en/legal', 'Legal notice']
      : ['https://www.layerpitch.com/confidentialite', 'Confidentialité', 'https://www.layerpitch.com/mentions-legales', 'Mentions légales'];
    html += `<div class="lp-nav-foot"><button type="button" id="lpSignOut">${esc(tr('signOut'))}</button><div class="lp-nav-legal"><a href="${legal[0]}" target="_blank" rel="noopener">${legal[1]}</a> · <a href="${legal[2]}" target="_blank" rel="noopener">${legal[3]}</a></div></div>`;
    nav.innerHTML = html;
    nav.querySelector('.lp-nav-top').appendChild(collapseButton());
    mountHelpButton(hb => nav.querySelector('.lp-nav-top').insertBefore(hb, nav.querySelector('.lp-collapse-btn')), state.ctx);
    if (fresh) wireNewNav(nav);
    const swap = nav.querySelector('#lpNavSwitch');
    if (swap) swap.onclick = () => { store(NAV_CHOICE_KEY, stored(NAV_CHOICE_KEY) === 'old' ? null : 'old'); renderNav(); };
    nav.querySelectorAll('a.lp-item').forEach(a => a.addEventListener('click', e => {
      if (a.dataset.action === 'feedback') { e.preventDefault(); document.querySelector('.lp-shell').classList.remove('lp-open'); openFeedback(); return; }
      const url = new URL(a.href);
      if (state.navHandler && url.pathname === location.pathname && state.navHandler(url) === true) {
        e.preventDefault(); document.querySelector('.lp-shell').classList.remove('lp-open');
      }
    }));
    const apBtn = nav.querySelector('#lpApBtn');
    if (apBtn) apBtn.onclick = e => { e.stopPropagation(); toggleAppearance(); };
    const so = nav.querySelector('#lpSignOut');
    if (so) so.onclick = async () => { await window.LayerPitchAuth.signOut(); location.href = withLang('mon-compte.html'); };
    wirePreview(nav);
    // Jauge de stockage (9/12) : en dernier dans la barre, pour rester collée en bas (10/12).
    if (nav.querySelector('a.lp-item[data-nav="account"]')) {
      const gauge = document.createElement('a');
      gauge.className = 'lp-storage'; gauge.hidden = true;
      nav.appendChild(gauge);
      storageGauge(gauge, currentSpace(ctx));
    }
  }

  // ---- Jauge de stockage (9/12) : « 18 Mo sur 5 Go », clic = page « Place utilisée ». Invisible tant que le plafond n'est pas
  // ouvert (sauf admin), en tutoriel, ou si le serveur ne répond pas. Sert aussi à la barre du Backstage.
  let storagePromise = null;
  const STORAGE_CSS = `
  .lp-storage { display: block; margin: 2px 8px 8px; font-size: 11px; line-height: 1.3; color: var(--text-dim, #5f636b); text-decoration: none; white-space: nowrap; overflow: hidden; }
  .lp-storage[hidden] { display: none; }
  .lp-storage:hover { color: var(--text, #24262b); }
  .lp-storage-bar { position: relative; display: flex; justify-content: space-between; align-items: center; gap: 8px; height: 22px; padding: 0 8px; border-radius: 4px; background: #b5d4f4; color: #042c53; font-weight: 600; overflow: hidden; }
  .lp-storage-bar i { position: absolute; top: 0; bottom: 0; left: 0; background: #5ea4e8; }
  .lp-storage-bar span { position: relative; }
  .lp-storage-detail { display: block; margin-top: 3px; padding: 0 2px; overflow: hidden; text-overflow: ellipsis; }
  .lp-storage.lp-storage-high .lp-storage-bar { background: #f7c1c1; color: #501313; }
  .lp-storage.lp-storage-high .lp-storage-bar i { background: #f09595; }
  .lp-sidebar-collapsed .lp-storage { display: none; }
  /* Toujours visible (10/12) : dernier élément de la barre, collé en bas pendant qu'elle défile. En fin de défilement il reprend
     sa place après le dernier lien, donc il n'en cache aucun. Sur téléphone, pas collé. */
  @media (min-width: 721px) {
    .backstage-sidebar { scroll-padding-bottom: 64px; }
    .backstage-sidebar > .lp-storage { position: sticky; bottom: -16px; z-index: 20; margin: 8px 0 -16px; padding: 10px 0 12px; background: var(--bg-sidebar, #eef0f3); border-top: 1px solid var(--border, #e2e2e6); }
  }
  @media (min-width: 821px) {
    .lp-nav { scroll-padding-bottom: 64px; }
    .lp-nav > .lp-storage { position: sticky; bottom: -24px; z-index: 20; margin: 8px 0 -24px; padding: 10px 8px 12px; background: var(--bg-sidebar, #eef0f3); border-top: 1px solid var(--border, #e2e2e6); }
    .lp-framed .lp-nav > .lp-storage { bottom: -16px; margin-bottom: -16px; padding-left: 0; padding-right: 0; }
  }`;
  async function storageGauge(el, space) {
    if (!el || isDemo()) return;
    if (!storagePromise) {
      storagePromise = Promise.resolve()
        .then(() => window.LayerPitchSupabaseClient.getClient().rpc('my_storage_usage'))
        .then(r => (r && !r.error ? r.data : null)).catch(() => null);
    }
    const data = await storagePromise;
    const accounts = (data && data.visible && data.accounts) || [];
    const account = accounts.find(a => a.kind === (space || 'composer')) || accounts[0];
    if (!account) return;
    if (!document.getElementById('lpStorageStyle')) {
      const style = document.createElement('style'); style.id = 'lpStorageStyle'; style.textContent = STORAGE_CSS; document.head.appendChild(style);
    }
    const size = window.LayerPitchAuth.formatStorageSize;
    const limit = account.limitBytes;
    const ratio = limit == null ? 0 : limit > 0 ? Math.min(1, account.usedBytes / limit) : 1;
    el.href = withLang('mon-compte.html?section=storage');
    el.title = tr('storage_gaugeTitle');
    el.classList.toggle('lp-storage-high', ratio >= 0.9);
    // Barre épaisse : « Stockage » à gauche, le pourcentage à droite. Sans limite (admin) : la place utilisée à la place du pourcentage.
    const percent = Math.round(ratio * 100);
    el.innerHTML = `<span class="lp-storage-bar">${limit == null ? '' : `<i style="width:${percent}%"></i>`}<span>${esc(tr('storage_gaugeLabel'))}</span><span>${esc(limit == null ? size(account.usedBytes) : tr('storage_gaugePercent', { n: percent }))}</span></span>`
      + `<span class="lp-storage-detail">${esc(limit == null ? tr('storage_gaugeUnlimited') : tr('storage_gauge', { used: size(account.usedBytes), limit: size(limit) }))}</span>`;
    el.hidden = false;
  }

  function previewHtml(p) {
    const opt = (v, label, cur) => `<option value="${v}"${(cur || '') === v ? ' selected' : ''}>${esc(label)}</option>`;
    return `<div class="lp-preview">
      <div class="lp-preview-title">${esc(tr('previewTitle'))}</div>
      <label for="lpPrevRole">${esc(tr('previewRole'))}</label>
      <select id="lpPrevRole">${opt('', tr('previewRoleAll'), p.role)}${opt('composer', tr('previewRoleComposer'), p.role)}${opt('studio', tr('previewRoleStudio'), p.role)}${opt('fan', tr('previewRoleFan'), p.role)}</select>
      <label for="lpPrevComposer">${esc(tr('previewComposerTier'))}</label>
      <select id="lpPrevComposer">${opt('', tr('previewAdmin'), p.composerTier)}${opt('free', 'Rookie', p.composerTier)}${opt('starter', 'Warrior', p.composerTier)}${opt('pro', 'Boss', p.composerTier)}</select>
      <label for="lpPrevStudio">${esc(tr('previewStudioPlan'))}</label>
      <select id="lpPrevStudio">${opt('', tr('previewAdmin'), p.studioPlan)}${opt('solodev', 'SoloDev', p.studioPlan)}${opt('indie', 'Indie', p.studioPlan)}${opt('aa', 'AA', p.studioPlan)}${opt('aaa', 'AAA', p.studioPlan)}</select>
      <label class="lp-check"><input type="checkbox" id="lpPrevHide"${p.hideUnreleased ? ' checked' : ''}> <span>${esc(tr('previewHideUnreleased'))}</span></label>
    </div>`;
  }
  function wirePreview(nav) {
    const ids = ['lpPrevRole', 'lpPrevComposer', 'lpPrevStudio', 'lpPrevHide'];
    if (!nav.querySelector('#lpPrevRole')) return;
    const apply = async () => {
      ids.forEach(id => { nav.querySelector('#' + id).disabled = true; });
      const { ok, error } = await window.LayerPitchAuth.setAdminPreview({
        role: nav.querySelector('#lpPrevRole').value, composerTier: nav.querySelector('#lpPrevComposer').value,
        studioPlan: nav.querySelector('#lpPrevStudio').value, hideUnreleased: nav.querySelector('#lpPrevHide').checked,
      });
      if (!ok) { if (window.LayerPitchNotify) window.LayerPitchNotify.error(tr('previewError') + ' ' + error); else console.error(tr('previewError'), error); ids.forEach(id => { nav.querySelector('#' + id).disabled = false; }); return; }
      // Tout ce qui dépend de la casquette et du palier est évalué à des dizaines d'endroits : on recharge.
      location.reload();
    };
    ids.forEach(id => nav.querySelector('#' + id).addEventListener('change', apply));
  }

  function previewLabel(p) {
    if (!p) return '';
    const parts = [];
    if (p.role) parts.push(tr('previewRole' + p.role.charAt(0).toUpperCase() + p.role.slice(1)));
    if (p.composerTier) parts.push({ free: 'Rookie', starter: 'Warrior', pro: 'Boss' }[p.composerTier]);
    if (p.studioPlan) parts.push({ solodev: 'SoloDev', indie: 'Indie', aa: 'AA', aaa: 'AAA' }[p.studioPlan]);
    if (p.hideUnreleased) parts.push(tr('previewHiddenShort'));
    return parts.length ? tr('previewBanner', { what: parts.join(' · ') }) : '';
  }

  // Bandeau « LayerPitch — Projet » (28/11) : même en-tête que le Backstage (titre à gauche ; cloche, Tutoriel et réglages à
  // droite), identique sur toutes les pages qui le demandent. Posé au-dessus du fil d'Ariane ; la cloche y loge.
  const GEAR_ICON = '<span class="lp-i lp-i-settings" aria-hidden="true" style="width:17px;height:17px"></span>'; // Lucide (lot 3)
  const CAP_ICON = '<span class="lp-i lp-i-graduation-cap" aria-hidden="true"></span>'; // Lucide (lot 3)
  // Emplacement libre dans la barre du haut (18/12) : une page y pose un élément (titre, onglets) qui reste entre le titre de la
  // barre et ses actions, même quand la barre est redessinée. setHeaderSlot(null) le retire.
  let headerSlotEl = null;
  function placeHeaderSlot(bar) {
    bar = bar || document.querySelector('.lp-shell > .lp-header'); if (!bar) return;
    if (!headerSlotEl) return;
    const actions = bar.querySelector('.lp-header-actions');
    if (headerSlotEl.parentNode !== bar || headerSlotEl.nextElementSibling !== actions) bar.insertBefore(headerSlotEl, actions);
  }
  function setHeaderSlot(el) {
    if (headerSlotEl && headerSlotEl !== el && headerSlotEl.parentNode) headerSlotEl.parentNode.removeChild(headerSlotEl);
    headerSlotEl = el || null; placeHeaderSlot();
  }
  // Pastille « version » du menu du compte (19/12) : le numéro « ?v= » des scripts de la page chargée, en date lisible, pour qu'un
  // testeur puisse la lire en une seconde ; « Recharger » redemande la page sans cache.
  function versionBlock() {
    const tag = document.querySelector('script[src*="layerpitch-i18n.js?v="]');
    const m = /[?&]v=(\d+)/.exec((tag && tag.getAttribute('src')) || '');
    if (!m) return '';
    const d = new Date(Number(m[1]));
    if (isNaN(d)) return '';
    const p = n => String(n).padStart(2, '0');
    const when = p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    return `<div class="lp-version-row"><span class="lp-version-label">${esc(tr('versionLabel', { when }))}</span><button type="button" id="lpGearReload" title="${esc(tr('versionReloadHint'))}"><span class="lp-i lp-i-refresh-cw" aria-hidden="true"></span>${esc(tr('versionReload'))}</button></div>`;
  }
  function renderHeader() {
    const shell = document.querySelector('.lp-shell'); if (!shell || !state.header || state.bare) return;
    shell.classList.add('lp-framed'); document.documentElement.classList.add('lp-framed');
    let bar = shell.querySelector(':scope > .lp-header');
    if (!bar) { bar = document.createElement('header'); bar.className = 'lp-header'; shell.insertBefore(bar, shell.firstChild); }
    bar.innerHTML = `<div class="lp-header-title lp-logo-title"><a class="lp-home-link" href="${esc(withLang(homeHref(state.ctx)))}" title="${esc(tr('item_studio.home'))}"><span class="lp-logo" role="img" aria-label="LayerPitch"></span></a><span>${esc(tr(state.header).replace(/^LayerPitch\s*—\s*/, ''))}</span></div>
      <div class="lp-header-actions">
        <span class="lp-bell-host" id="lpBellHost"></span>
        <div class="lp-header-menu">
          <button type="button" class="lp-header-btn" id="lpGear" aria-haspopup="true" aria-expanded="false" title="${esc(tr('headerSettings'))}" aria-label="${esc(tr('headerSettings'))}">${GEAR_ICON}</button>
          <div class="lp-header-pop" id="lpGearPop" hidden>
            <a href="${esc(withLang('mon-compte.html'))}">${esc(tr('item_account'))}</a>
            ${window.LayerPitchAppearance ? `<button type="button" id="lpGearAp">${icon('appearance')} ${esc(tr('appearance'))}</button>` : ''}
            <button type="button" id="lpGearSignOut">${esc(tr('signOut'))}</button>
            ${versionBlock()}
          </div>
        </div>
      </div>`;
    placeHeaderSlot(bar);
    const gear = bar.querySelector('#lpGear');
    gear.onclick = () => { const pop = bar.querySelector('#lpGearPop'); pop.hidden = !pop.hidden; gear.setAttribute('aria-expanded', String(!pop.hidden)); };
    const reload = bar.querySelector('#lpGearReload');
    if (reload) reload.onclick = async () => {
      reload.disabled = true;
      // Recharge sans cache : on redemande la page au serveur (elle porte le numéro de version des scripts), puis on recharge.
      try { await fetch(location.href, { cache: 'reload' }); } catch (e) { /* hors ligne : rechargement simple */ }
      location.reload();
    };
    const gearAp = bar.querySelector('#lpGearAp');
    if (gearAp) gearAp.onclick = e => { e.stopPropagation(); closeGear(); toggleAppearance(true); };
    bar.querySelector('#lpGearSignOut').onclick = async () => { await window.LayerPitchAuth.signOut(); location.href = withLang('mon-compte.html'); };
  }
  // « Faire un retour » pour un compte sans espace compositeur (16/12) : même destinataire que le formulaire du Backstage
  // (src/backstage/22-retour-beta.js), texte seul.
  const FEEDBACK_ENDPOINT = 'https://formspree.io/f/mojognrj';
  function openFeedback() {
    let dlg = document.getElementById('lpFeedback');
    if (!dlg) {
      dlg = document.createElement('dialog'); dlg.id = 'lpFeedback'; dlg.className = 'lp-feedback';
      dlg.innerHTML = `<style>
        .lp-feedback { width: min(460px, calc(100vw - 32px)); border: 1px solid var(--border, #e2e2e6); border-radius: 10px; padding: 18px; background: var(--bg-card, #fff); color: var(--text, #24262b); font: inherit; }
        .lp-feedback::backdrop { background: rgba(0, 0, 0, .35); }
        .lp-feedback h2 { margin: 0 0 6px; font-size: 17px; }
        .lp-feedback p { margin: 0 0 10px; font-size: 13px; color: var(--text-dim, #5f636b); }
        .lp-feedback textarea { width: 100%; min-height: 130px; box-sizing: border-box; padding: 8px; border: 1px solid var(--border, #e2e2e6); border-radius: 6px; font: inherit; font-size: 14px; background: var(--bg, #fff); color: inherit; }
        .lp-feedback-row { display: flex; justify-content: flex-end; align-items: center; gap: 10px; margin-top: 10px; }
        .lp-feedback-row span { margin-right: auto; font-size: 13px; }
        .lp-feedback button { font: inherit; font-size: 13px; padding: 6px 14px; border-radius: 999px; cursor: pointer; border: 1px solid var(--border, #e2e2e6); background: none; color: inherit; }
        .lp-feedback button.lp-feedback-send { background: var(--accent, #2f80c0); border-color: var(--accent, #2f80c0); color: #fff; }
      </style>
      <h2>${esc(tr('new_feedback'))}</h2><p>${esc(tr('feedbackIntro'))}</p>
      <textarea aria-label="${esc(tr('new_feedback'))}"></textarea>
      <div class="lp-feedback-row"><span role="status"></span><button type="button" data-act="close">${esc(tr('feedbackClose'))}</button><button type="button" class="lp-feedback-send" data-act="send">${esc(tr('feedbackSend'))}</button></div>`;
      document.body.appendChild(dlg);
      const status = dlg.querySelector('[role="status"]'), text = dlg.querySelector('textarea'), send = dlg.querySelector('[data-act="send"]');
      dlg.querySelector('[data-act="close"]').onclick = () => dlg.close();
      send.onclick = async () => {
        const message = text.value.trim(); if (!message) { text.focus(); return; }
        send.disabled = true; status.textContent = tr('feedbackSending');
        try {
          let email = '';
          try { const { session } = await window.LayerPitchAuth.getSession(); email = (session && session.user && session.user.email) || ''; } catch (e) { /* envoyé sans e-mail */ }
          const body = new FormData();
          body.append('message', message); body.append('email', email); body.append('page', location.pathname);
          body.append('_subject', `Retour LayerPitch (studio) — ${email || 'studio'}`);
          const res = await fetch(FEEDBACK_ENDPOINT, { method: 'POST', headers: { Accept: 'application/json' }, body });
          if (!res.ok) throw new Error(String(res.status));
          status.textContent = tr('feedbackSent'); text.value = '';
          setTimeout(() => dlg.close(), 1200);
        } catch (e) { status.textContent = tr('feedbackError'); }
        finally { send.disabled = false; }
      };
    }
    dlg.querySelector('[role="status"]').textContent = '';
    dlg.showModal(); dlg.querySelector('textarea').focus();
  }
  function closeGear() {
    const pop = document.getElementById('lpGearPop'); if (!pop || pop.hidden) return;
    pop.hidden = true; document.getElementById('lpGear').setAttribute('aria-expanded', 'false');
  }
  document.addEventListener('click', e => { if (!e.target.closest || !e.target.closest('.lp-header-menu')) closeGear(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeGear(); });

  function renderCrumbs() {
    const bar = document.querySelector('.lp-crumbs'); if (!bar) return;
    // Un lien (ou la flèche de retour) qui ramènerait sur la page affichée n'est pas proposé : il ne ferait rien.
    const samePage = href => {
      const u = new URL(href, location.href); u.searchParams.delete('lang');
      const cur = new URL(location.href); cur.searchParams.delete('lang');
      return u.pathname === cur.pathname && u.search === cur.search;
    };
    const c = (state.crumbs || []).map(x => (x.href && samePage(x.href) ? { label: x.label } : x));
    const back = c.length > 1 && c[c.length - 2].href ? c[c.length - 2].href : null;
    bar.innerHTML = `<button type="button" class="lp-menu-btn" id="lpMenuBtn">☰ ${esc(tr('menu'))}</button>`
      + (back ? `<a class="lp-back" href="${esc(withLang(back))}" aria-label="${esc(tr('back'))}">←</a>` : '')
      + c.map((x, i) => (i ? '<span class="lp-crumb-sep">›</span>' : '') + (x.href && i < c.length - 1 ? `<a href="${esc(withLang(x.href))}">${esc(x.label)}</a>` : `<span>${esc(x.label)}</span>`)).join('')
      + (state.ctx && state.ctx.isAdmin && previewLabel(state.ctx.preview) ? `<span class="lp-preview-banner">${esc(previewLabel(state.ctx.preview))}</span>` : '')
      + (state.bare || state.header ? '' : '<span class="lp-bell-host" id="lpBellHost"></span>');
    bar.querySelector('#lpMenuBtn').onclick = () => document.querySelector('.lp-shell').classList.toggle('lp-open');
    // Page plein écran (lecteur) : pas de fil d'Ariane sur ordinateur, la cloche flotte en haut à droite.
    if (state.bare && state.ctx && !document.getElementById('lpBellHost')) {
      const host = document.createElement('span'); host.className = 'lp-bell-host lp-bell-floating'; host.id = 'lpBellHost';
      document.querySelector('.lp-main').appendChild(host);
    }
    if (state.ctx) renderBell();
    // Bandeau de suppression programmée, juste sous le fil d'Ariane.
    const oldBanner = document.getElementById('lpDeletionBanner'); if (oldBanner) oldBanner.remove();
    if (state.ctx && state.ctx.deletion && !state.bare) {
      const b = document.createElement('div'); b.className = 'lp-deletion'; b.id = 'lpDeletionBanner';
      // « Annuler » annule VRAIMENT la suppression (30/09) : jusque-là c'était un lien vers Mon compte → Profil, qui ne faisait
      // rien quand on y était déjà, et le bandeau restait.
      b.innerHTML = `<span data-role="delText">${esc(tr('deletionBanner', { date: new Date(state.ctx.deletion).toLocaleDateString(lang()) }))}</span> <a href="#" data-role="delCancel">${esc(tr('deletionCancel'))}</a>`;
      b.querySelector('[data-role="delCancel"]').addEventListener('click', async e => {
        e.preventDefault();
        e.target.style.pointerEvents = 'none';
        const r = await window.LayerPitchAuth.cancelAccountDeletion();
        if (r.ok) { location.reload(); return; }
        e.target.style.pointerEvents = '';
        b.querySelector('[data-role="delText"]').textContent = tr('deletionCancelError', { error: r.error });
      });
      bar.after(b);
    }
  }

  async function mount({ active, crumbs, bare, header } = {}) {
    state.active = active || null; state.crumbs = crumbs || []; state.bare = !!bare; state.header = header || null;
    if (hasStoredSession()) { wrap(); renderHeader(); renderCrumbs(); }
    const { session } = await window.LayerPitchAuth.getSession();
    if (!session) { unwrap(); return null; }
    wrap();
    renderHeader();
    state.ctx = await loadContext();
    renderNav(); renderCrumbs();
    onInbox(renderBell); onInbox(() => { if (state.ctx && useNewNav(state.ctx)) renderNav(); }); startInbox();
    return state.ctx;
  }
  function update({ active, crumbs } = {}) {
    if (active !== undefined) state.active = active;
    if (crumbs !== undefined) state.crumbs = crumbs;
    renderNav(); renderCrumbs();
  }
  function onNavigate(fn) { state.navHandler = fn; }

  // Reprise là où on s'était arrêté (26/10) : à chaque page d'espace on retient son adresse (par personne) ; à l'arrivée
  // dans une session de navigation (connexion, nouvel onglet) sur une page d'entrée (Backstage / Mon compte, sans
  // paramètre), on est renvoyé sur la dernière page vue. Une seule fois par onglet : naviguer ensuite reste libre.
  // Le Backstage retient son onglet à part (lp_backstage_tab, relu par restoreBackstageTab).
  const LAST_KEY = 'lp_last_page', RESUME_FLAG = 'lp_resume_done';
  const ARRIVAL_SEARCH = location.search; // adresse d'arrivée : le Backstage retire ensuite ?tab= de la barre d'adresse
  const RESUMABLE = ['layerpitch-backstage.html', 'mon-compte.html', 'studio.html', 'projets.html', 'projet.html', 'mes-albums.html', 'annuaire.html', 'library.html', 'atelier.html', 'shop.html'];
  const ENTRY_PAGES = ['layerpitch-backstage.html', 'mon-compte.html'];
  const SKIP_PARAMS = ['tuto', 'demo', 'subscribed', 'portal', 'code', 'token', 'access_token', 'error'];
  function resumeTrack(session) {
    try {
      if (!session || !session.user) return;
      const file = location.pathname.split('/').pop() || 'index.html';
      const params = new URLSearchParams(ARRIVAL_SEARCH);
      if (SKIP_PARAMS.some(k => params.has(k))) return;
      let done = false; try { done = !!sessionStorage.getItem(RESUME_FLAG); } catch (e) { /* stockage indisponible */ }
      let last = null; try { last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch (e) { last = null; }
      try { sessionStorage.setItem(RESUME_FLAG, '1'); } catch (e) { /* stockage indisponible */ }
      const lastFile = last && last.url ? last.url.split('?')[0] : null;
      const plainEntry = ENTRY_PAGES.includes(file) && !Array.from(params.keys()).some(k => k !== 'lang');
      // Compte studio sans profil compositeur arrivé sur le Backstage compositeur : renvoi vers l'espace Studio.
      if (file === 'layerpitch-backstage.html' && plainEntry && window.LayerPitchAuth.getMyLandingSpace) {
        window.LayerPitchAuth.getMyLandingSpace().then(sp => { if (sp === 'studio') location.replace('studio.html?tab=home' + (params.get('lang') ? '&lang=' + params.get('lang') : '')); }).catch(() => {});
      }
      // Clic volontaire depuis une page d'espace (ex. « Mon compte » du Backstage, ouvert dans un nouvel onglet, donc sans le
      // repère « déjà fait ») : ce n'est pas une arrivée, on reste sur la page demandée (28/11).
      let fromApp = false;
      try {
        const ref = document.referrer ? new URL(document.referrer) : null;
        const refFile = ref ? ref.pathname.split('/').pop() : '';
        fromApp = !!ref && ref.origin === location.origin && refFile !== file && RESUMABLE.includes(refFile);
      } catch (e) { /* provenance illisible */ }
      if (!done && !fromApp && plainEntry && last && last.user === session.user.id && lastFile && lastFile !== file && RESUMABLE.includes(lastFile)) {
        location.replace(last.url);
        return;
      }
      if (RESUMABLE.includes(file)) localStorage.setItem(LAST_KEY, JSON.stringify({ user: session.user.id, url: file + location.search }));
    } catch (e) { /* mémoire de la dernière page facultative */ }
  }
  if (window.LayerPitchAuth && window.LayerPitchAuth.getSession) {
    window.LayerPitchAuth.getSession().then(r => resumeTrack(r && r.session)).catch(() => {});
    if (window.LayerPitchAuth.onAuthStateChange) window.LayerPitchAuth.onAuthStateChange((event, session) => { if (event === 'SIGNED_IN') resumeTrack(session); });
  }

  window.LayerPitchShell = { setHeaderSlot, storageGauge, mount, update, onNavigate, tr, collapsible, isCollapsed, setCollapsed, helpIsOff, helpSetOff, setHelpAllowed, startInbox, onInbox, refreshInbox, markInboxSeen, relTime };
})();
