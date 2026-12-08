// Audit paiements (8/12) : create-checkout-session refuse un pack déjà possédé avant de créer la session de paiement.
// Contrôles de texte (la fonction tourne sur Deno).
const fs = require('fs'), path = require('path');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const s = fs.readFileSync(path.join(__dirname, 'supabase/functions/create-checkout-session/index.ts'), 'utf8');
const guard = s.indexOf("from('pack_purchases').select('id').eq('pack_id', packId).eq('studio_id', studioId).is('revoked_at', null)");
check('recherche d\'un achat existant de CE compte pour CE pack', guard > 0);
check('avant la création de la session de paiement', guard < s.indexOf('stripe.checkout.sessions.create'));
check('refus 409', /Tu possèdes déjà ce pack[\s\S]{0,80}status: 409/.test(s));
console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
