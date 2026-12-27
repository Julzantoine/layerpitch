// _shared/unsubscribe.ts — LayerPitch, lien « ne plus recevoir les récapitulatifs » (lot R2, relecture du 18/12).
// Le lien porte l'identifiant de la personne et une signature (HMAC-SHA256) : personne ne peut en fabriquer un pour un autre compte,
// et le lien n'expire pas (un e-mail ancien doit toujours permettre de se désinscrire). Clé = CRON_SECRET (déjà en place) préfixé ;
// si ce secret change un jour, les anciens liens cessent de marcher : le réglage reste modifiable dans Mon compte.
// Sans import : se teste tel quel.
const enc = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function sign(profileId: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode('layerpitch-recap-unsubscribe:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('recap:' + profileId)));
  return [...mac].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function unsubscribeToken(profileId: string, secret: string): Promise<string> {
  return `${profileId}.${await sign(profileId, secret)}`;
}

// Renvoie l'identifiant si la signature est bonne, sinon null.
export async function readUnsubscribeToken(token: unknown, secret: string): Promise<string | null> {
  if (typeof token !== 'string' || !secret) return null;
  const [id, sig, extra] = token.split('.');
  if (extra !== undefined || !id || !sig || !UUID.test(id) || !/^[0-9a-f]{64}$/.test(sig)) return null;
  const expected = await sign(id, secret);
  let d = 0;
  for (let i = 0; i < expected.length; i++) d |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return d === 0 ? id : null;
}

export const UNSUBSCRIBE_FUNCTION_URL = 'https://ypygllyjfynrnvapufow.supabase.co/functions/v1/recap-unsubscribe';
export const UNSUBSCRIBE_PAGE_URL = 'https://beta.layerpitch.com/desabonnement.html';
// Page : le jeton est après « # » (jamais envoyé à un serveur). En-tête List-Unsubscribe : adresse de la fonction, qui accepte le POST « en un clic ».
export function unsubscribeLinks(token: string) {
  return { page: `${UNSUBSCRIBE_PAGE_URL}#t=${token}`, post: `${UNSUBSCRIBE_FUNCTION_URL}?t=${token}` };
}
