// Adresse du visiteur dans les Edge Functions (sonde du 9/12) : cf-connecting-ip, sinon PREMIER segment de x-forwarded-for.
// Le dernier segment est une adresse d'infrastructure Supabase commune à tous les visiteurs. Vrai visitorIp() extrait de
// supabase/functions/_shared/client-ip.ts (types TypeScript retirés) + garde sur les fonctions qui l'utilisent.
const fs = require('fs'), path = require('path');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf-8');

const src = read('supabase/functions/_shared/client-ip.ts')
  .replace(/^export /m, '')
  .replace('(req: Request): string | null', '(req)');
check('visitorIp extrait (plus de types TypeScript)', !/: (string|Request)\b/.test(src));
const visitorIp = new Function(src + '\nreturn visitorIp;')();
const req = h => ({ headers: { get: k => (k.toLowerCase() in h ? h[k.toLowerCase()] : null) } });

// Valeurs réellement mesurées en production le 9/12 (sonde debug-ip).
check('production : cf-connecting-ip pris en premier', visitorIp(req({ 'cf-connecting-ip': '37.66.207.170', 'x-forwarded-for': '37.66.207.170,37.66.207.170, 35.34.105.41' })) === '37.66.207.170');
check('production sans cf-connecting-ip : PREMIER segment, jamais l\'adresse d\'infrastructure', visitorIp(req({ 'x-forwarded-for': '37.66.207.170,37.66.207.170, 35.34.105.41' })) === '37.66.207.170');
check('IPv6 acceptée', visitorIp(req({ 'cf-connecting-ip': '2a02:842b:db42:1901:287a:e2:2402:17d1' })) === '2a02:842b:db42:1901:287a:e2:2402:17d1');
check('en local (aucun en-tête) : null, l\'appelant garde son repli', visitorIp(req({})) === null);
check('valeur farfelue ignorée (pas d\'injection dans une clé de limite)', visitorIp(req({ 'cf-connecting-ip': 'x:abc:<script>' })) === null && visitorIp(req({ 'x-forwarded-for': 'evil key , 1.2.3.4' })) === null);
check('cf-connecting-ip vide ou bizarre : repli sur x-forwarded-for', visitorIp(req({ 'cf-connecting-ip': '', 'x-forwarded-for': '5.6.7.8, 35.34.105.17' })) === '5.6.7.8');

// Garde : les trois fonctions passent par visitorIp, plus aucune ne prend le dernier segment.
for (const f of ['track-audio-url', 'submit-contact-message', 'submit-access-request']) {
  const s = read(`supabase/functions/${f}/index.ts`);
  check(`${f} : utilise visitorIp() de _shared/client-ip.ts`, /import \{ visitorIp \} from '\.\.\/_shared\/client-ip\.ts';/.test(s) && /visitorIp\(req\)/.test(s));
  check(`${f} : ne lit plus x-forwarded-for elle-même`, !/headers\.get\('x-forwarded-for'\)/.test(s));
}
const formsKeepFallback = /visitorIp\(req\) \|\| senderEmail/.test(read('supabase/functions/submit-contact-message/index.ts')) && /visitorIp\(req\) \|\| v_email/.test(read('supabase/functions/submit-access-request/index.ts'));
check('formulaires : repli sur l\'adresse e-mail quand l\'IP manque (comme avant)', formsKeepFallback);
check('base (request_client_ip) : garde la règle du DERNIER segment, juste pour PostgREST appelé par le navigateur', /v_parts\[array_length\(v_parts, 1\)\]/.test(read('supabase/migrations/20261209010000_trusted_client_ip.sql')));

console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
