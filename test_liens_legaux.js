// Politique de confidentialité et mentions légales (audit vie privée du 9/12, point B2) : textes sans trou, et un lien discret
// depuis les pages publiques et l'application.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const rd = f => fs.readFileSync(path.join(__dirname, f), 'utf-8');
const main = f => rd(f).match(/<main[\s\S]*<\/main>/)[0];

for (const f of ['nouvelle-landing/confidentialite.html', 'nouvelle-landing/en/privacy.html', 'nouvelle-landing/mentions-legales.html', 'nouvelle-landing/en/legal.html']) {
  check(f + ' : plus de brouillon ni de crochet à compléter', !/class="draft"|\[(À|A |TO )|Brouillon|Draft to/.test(main(f)));
  check(f + ' : contact unique présent', main(f).includes('contact@layerpitch.com'));
}
for (const f of ['nouvelle-landing/confidentialite.html', 'nouvelle-landing/en/privacy.html']) {
  const t = main(f);
  check(f + ' : prestataires nommés', ['Supabase', 'Cloudflare', 'GitHub', 'Resend', 'Stripe', 'Umami', 'Clarity', 'YouTube', 'Vimeo'].every(n => t.includes(n)));
  check(f + ' : base de données à Londres, plus d\'« Irlande »', /Londres|London/.test(t) && !/Irlande|Ireland/.test(t));
}

for (const f of ['index.html', 'pack.html', 'collection.html', 'album.html', 'vitrine.html', 'relecture.html', 'bienvenue.html', 'invitation.html', 'rejoindre.html']) {
  check(f + ' : charge les liens légaux', /<script defer src="layerpitch-legal-links\.js(\?v=\d+)?"><\/script>/.test(rd(f)));
}
for (const [lang, privacy] of [['fr', 'https://www.layerpitch.com/confidentialite'], ['en', 'https://www.layerpitch.com/en/privacy']]) {
  const dom = new JSDOM('<!DOCTYPE html><html><body><p>page</p></body></html>', { url: 'https://beta.layerpitch.com/?lang=' + lang, runScripts: 'outside-only' });
  dom.window.eval(rd('layerpitch-legal-links.js'));
  dom.window.eval(rd('layerpitch-legal-links.js'));
  const a = [...dom.window.document.querySelectorAll('#lpLegalLinks a')];
  check(lang + ' : deux liens, ajoutés une seule fois, vers la bonne langue', a.length === 2 && a[0].href === privacy);
}
check('barre commune de l\'application : liens en bas', /lp-nav-legal/.test(rd('layerpitch-shell.js')) && rd('layerpitch-shell.js').includes('https://www.layerpitch.com/mentions-legales'));
console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
process.exit(failures ? 1 : 0);
