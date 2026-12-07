/* ---------------- Barre latérale : ouvrir une section dans un nouvel onglet (06/12, feu vert « nav_new_tab ») ----------------
 * Les lignes de la barre du Backstage (Musiques, Sfx, Packs, AdReels…) sont des BOUTONS qui changent d'onglet sans changer de page :
 * Firefox ne propose donc pas « Ouvrir dans un nouvel onglet » au clic droit. Plutôt que d'en faire des liens (une soixantaine
 * d'endroits les repèrent comme boutons : nouvelle barre, visites guidées, recherche rapide…), on ajoute ici, sans rien toucher :
 *   - clic droit -> petit menu « Ouvrir dans un nouvel onglet » (le même menu que les dossiers, openOrgContextMenu) ;
 *   - Cmd/Ctrl + clic et clic molette -> nouvel onglet directement, sans changer l'onglet de la page en cours.
 * Le nouvel onglet arrive sur layerpitch-backstage.html?tab=… que openFromAddress() (50-) sait déjà ouvrir.
 * Les lignes grisées (« bientôt », bouton désactivé) et les lignes déjà en vrais liens (Projets, Boutique…) ne sont pas concernées.
 * Admin seulement jusqu'au feu vert (à ouvrir depuis la page admin, Feux verts). */
var NAV_NEW_TAB_SPECIAL = {
  navItemAdreels: 'content',               // ligne « AdReels » de la nouvelle barre
  navItemMontage: 'videoLibrary&sub=capture'
};
// Adresse de la section d'une ligne de la barre, ou null si la ligne ne s'ouvre pas dans un nouvel onglet.
function navNewTabUrl(btn) {
  if (!btn || btn.tagName !== 'BUTTON' || btn.disabled || btn.hidden) return null;
  const tab = NAV_NEW_TAB_SPECIAL[btn.id] || btn.dataset.tab;
  if (!tab) return null;
  const q = new URLSearchParams(location.search);
  const lang = q.get('lang');
  return 'layerpitch-backstage.html?tab=' + tab + (lang ? '&lang=' + encodeURIComponent(lang) : '');
}
function navNewTabTarget(e) {
  if (isTutoMode() || !flagOpen('nav_new_tab')) return null;
  const sidebar = navSidebar();
  const btn = e.target.closest && e.target.closest('.nav-item');
  if (!sidebar || !btn || !sidebar.contains(btn)) return null;
  const url = navNewTabUrl(btn);
  return url ? { btn, url } : null;
}
function navOpenInNewTab(url) { window.open(url, '_blank', 'noopener'); }

(function wireNavNewTab() {
  const sidebar = navSidebar();
  if (!sidebar) return;
  sidebar.addEventListener('contextmenu', e => {
    const t = navNewTabTarget(e);
    if (!t) return;
    e.preventDefault();
    openOrgContextMenu(e.clientX, e.clientY, [{ label: tr('navOpenNewTab'), run: () => navOpenInNewTab(t.url) }]);
  });
  // Phase de capture : l'écouteur du bouton (changement d'onglet) ne reçoit pas ce clic.
  sidebar.addEventListener('click', e => {
    if (!(e.metaKey || e.ctrlKey) || e.button !== 0) return;
    const t = navNewTabTarget(e);
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    navOpenInNewTab(t.url);
  }, true);
  // Clic molette : pas de défilement automatique, puis ouverture au relâchement.
  sidebar.addEventListener('mousedown', e => { if (e.button === 1 && navNewTabTarget(e)) e.preventDefault(); });
  sidebar.addEventListener('auxclick', e => {
    if (e.button !== 1) return;
    const t = navNewTabTarget(e);
    if (!t) return;
    e.preventDefault();
    navOpenInNewTab(t.url);
  });
})();
