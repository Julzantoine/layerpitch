// Liens discrets vers la politique de confidentialité et les mentions légales (audit vie privée du 9/12, point B2), sur les pages
// publiques (AdReel, pack, collection, album, vitrine, relecture) et les pages d'entrée (bienvenue, invitation). Les pages de
// l'application avec la barre commune ont les mêmes liens en bas de la barre (layerpitch-shell.js). Simple lien : ne bloque rien.
(function () {
  function lang() {
    let l = '';
    try { l = new URLSearchParams(location.search).get('lang') || localStorage.getItem('layerpitch_lang') || ''; } catch (e) {}
    return (l || document.documentElement.lang || navigator.language || 'fr').slice(0, 2) === 'fr' ? 'fr' : 'en';
  }
  const T = {
    fr: [['Confidentialité', 'https://www.layerpitch.com/confidentialite'], ['Mentions légales', 'https://www.layerpitch.com/mentions-legales']],
    en: [['Privacy', 'https://www.layerpitch.com/en/privacy'], ['Legal notice', 'https://www.layerpitch.com/en/legal']],
  };
  function add() {
    if (document.getElementById('lpLegalLinks')) return;
    const box = document.createElement('div');
    box.id = 'lpLegalLinks';
    box.style.cssText = 'text-align:center;font:10px/1.6 \'JetBrains Mono\',monospace;opacity:.55;padding:12px 16px 20px;';
    T[lang()].forEach(([label, href], i) => {
      if (i) box.appendChild(document.createTextNode(' · '));
      const a = document.createElement('a');
      a.href = href; a.textContent = label; a.target = '_blank'; a.rel = 'noopener';
      a.style.cssText = 'color:inherit;';
      box.appendChild(a);
    });
    document.body.appendChild(box);
  }
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
})();
