/* Racine nue de beta.layerpitch.com (ni nom de compositeur, ni AdReel, ni aperçu, ni jeton) : renvoie vers la landing, au lieu
   d'afficher l'AdReel principal du premier compositeur (17/12). Les liens déjà partagés portent toujours un paramètre (?adreel=,
   ?u=, ?s=...) ou un fragment (#k=, #r=) et restent intacts ; seuls lang et utm_ et fbclid sont ignorés pour décider. */
(function () {
  if (location.pathname !== '/' && location.pathname !== '/index.html') return;
  if (location.hash.length > 1) return;
  var p = new URLSearchParams(location.search), lang = p.get('lang'), rest = false;
  p.forEach(function (v, k) { if (k !== 'lang' && k !== 'fbclid' && k.indexOf('utm_') !== 0) rest = true; });
  if (rest) return;
  var h = location.hostname;
  if (h !== 'beta.layerpitch.com') return;
  location.replace('https://www.layerpitch.com/' + (lang === 'en' ? 'en/' : '') + location.search);
})();
