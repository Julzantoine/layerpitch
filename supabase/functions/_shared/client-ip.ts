// Adresse IP du visiteur dans une Edge Function Supabase (sonde du 9/12, mesuré en production) :
//  - cf-connecting-ip : posé par Cloudflare, adresse réelle du visiteur ; un visiteur qui l'envoie lui-même est rejeté par
//    Cloudflare (erreur 1000) ;
//  - sinon le PREMIER segment de x-forwarded-for : la passerelle Supabase remplace l'en-tête envoyé par le visiteur (un
//    « X-Forwarded-For: 1.2.3.4 » inventé n'y apparaît pas) et y met l'adresse réelle en tête ; le DERNIER segment est une
//    adresse d'infrastructure Supabase qui change d'un appel à l'autre (35.34.105.x) -- l'ancienne règle comptait donc
//    tous les visiteurs ensemble.
// Attention : la règle est l'inverse pour la BASE appelée directement par le navigateur (PostgREST) : là, c'est le dernier
// segment qui est l'adresse réelle (voir request_client_ip(), migration 20261209010000). Ne pas « harmoniser » les deux.
// Hors Supabase (supabase functions serve en local, tests) : aucun des deux en-têtes -> null, à l'appelant de prévoir un repli.
const IP_CHARS = /^[0-9A-Fa-f:.]{2,64}$/;

export function visitorIp(req: Request): string | null {
  const cf = (req.headers.get('cf-connecting-ip') || '').trim();
  if (IP_CHARS.test(cf)) return cf;
  const xff = req.headers.get('x-forwarded-for');
  if (!xff) return null;
  const first = xff.split(',')[0].trim();
  return IP_CHARS.test(first) ? first : null;
}
