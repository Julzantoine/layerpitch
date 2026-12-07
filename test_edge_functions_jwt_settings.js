// Edge Functions : le réglage « --no-verify-jwt » n'est écrit nulle part dans la configuration (pas de supabase/config.toml) : il se
// donne à CHAQUE déploiement. Oublié sur stripe-webhook, les paiements ne seraient plus enregistrés ; ajouté par erreur sur une fonction
// « connectée », elle s'ouvrirait aux appels anonymes (audit maintenance du 6/12). supabase/functions/jwt-settings.json est la liste
// de référence : ce test oblige à classer toute fonction nouvelle et la compare aux en-têtes des fichiers.
const fs = require('fs');
const path = require('path');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK   ' : 'FAIL ') + label); if (!cond) failures++; };

const dir = path.join(__dirname, 'supabase', 'functions');
const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'jwt-settings.json'), 'utf8'));
const noVerify = Object.keys(cfg['no-verify-jwt'] || {});
const withJwt = Object.keys(cfg.jwt || {});
const fns = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== '_shared' && fs.existsSync(path.join(dir, e.name, 'index.ts'))).map(e => e.name);

check('au moins 25 fonctions trouvées (' + fns.length + ')', fns.length >= 25);
const unclassified = fns.filter(n => !noVerify.includes(n) && !withJwt.includes(n));
check('toute fonction est classée : ' + (unclassified.join(', ') || 'ok'), unclassified.length === 0);
const ghosts = noVerify.concat(withJwt).filter(n => !fns.includes(n));
check('aucune fonction listée n\'existe plus : ' + (ghosts.join(', ') || 'ok'), ghosts.length === 0);
const both = noVerify.filter(n => withJwt.includes(n));
check('aucune fonction dans les deux listes : ' + (both.join(', ') || 'ok'), both.length === 0);
// Cohérence avec l'en-tête du fichier : une fonction qui dit « --no-verify-jwt » dans son code doit être dans la bonne liste.
const mentioned = fns.filter(n => /deploy [a-z-]+ --no-verify-jwt|Déployée avec --no-verify-jwt|déployer avec --no-verify-jwt|--no-verify-jwt\s*:/i.test(fs.readFileSync(path.join(dir, n, 'index.ts'), 'utf8')));
const wrong = mentioned.filter(n => !noVerify.includes(n));
check('les fonctions qui annoncent --no-verify-jwt dans leur code sont dans la liste : ' + (wrong.join(', ') || mentioned.join(', ')), wrong.length === 0 && mentioned.length >= 5);
// Garde-fous durs. Plusieurs fonctions « connectées » sont en ligne SANS vérification par la passerelle : leur seule barrière est
// leur propre code, qui ne doit jamais disparaître. Ce test fige le réglage relevé en ligne le 7/12.
const code = n => fs.readFileSync(path.join(dir, n, 'index.ts'), 'utf8');
['create-checkout-session', 'create-subscription-checkout-session', 'create-connect-onboarding-link', 'create-media-signed-url', 'invite-tester', 'suspend-account']
  .forEach(n => check(n + ' sans vérification de passerelle : vérifie le compte lui-même', noVerify.includes(n) && /auth\.getUser\(/.test(code(n))));
['invite-tester', 'suspend-account'].forEach(n => check(n + ' vérifie is_admin()', /rpc\('is_admin'\)/.test(code(n))));
check('get-invoice-download-url : jeton exigé et lecture avec les droits de l\'appelant', noVerify.includes('get-invoice-download-url') && /if \(!jwt\)/.test(code('get-invoice-download-url')) && /callerClient\s*\.from\('invoices'\)/.test(code('get-invoice-download-url')));
['create-album-checkout-session', 'create-billing-portal-session', 'pay-credit-downloads']
  .forEach(n => check(n + ' garde la vérification du jeton', withJwt.includes(n)));
process.exit(failures ? 1 : 0);
