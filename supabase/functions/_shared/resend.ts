// _shared/resend.ts — LayerPitch, envoi d'un e-mail par Resend avec nouvel essai (lot R2, relecture du 18/12).
//  * Refus de limite de débit (429) : on attend (Retry-After, sinon 1 s, 2 s, 4 s) puis on réessaie, au lieu de laisser l'e-mail
//    en retard de 5 à 19 heures (prochain passage à 8 h ou 13 h).
//  * Panne passagère (5xx, réseau coupé) : même chose.
//  * Clé d'idempotence (en-tête Idempotency-Key, valable 24 h chez Resend) : si la réponse de Resend se perd alors que l'e-mail est
//    parti, le nouvel essai (ou le passage suivant, mêmes notes = même clé) ne produit PAS de doublon.
//  * Autre refus (400, 401, 403, 422) : définitif, inutile de réessayer.
// Sans import : le fichier se teste tel quel (test_projet_recaps_envoi.js, types retirés).

export type ResendResult = { ok: boolean; status: number; attempts: number; transient: boolean };
export type ResendOpts = {
  apiKey: string;
  fetchFn?: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null } }>;
  sleepFn?: (ms: number) => Promise<void>;
  maxAttempts?: number;
};

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export async function resendSend(payload: Record<string, unknown>, idempotencyKey: string | null, o: ResendOpts): Promise<ResendResult> {
  const fetchFn = o.fetchFn || ((url, init) => fetch(url, init));
  const sleep = o.sleepFn || defaultSleep;
  const max = o.maxAttempts || 4;
  const headers: Record<string, string> = { Authorization: `Bearer ${o.apiKey}`, 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  let status = 0;
  for (let attempt = 1; attempt <= max; attempt++) {
    const res = await fetchFn('https://api.resend.com/emails', { method: 'POST', headers, body: JSON.stringify(payload) }).catch(() => null);
    status = res ? res.status : 0;
    if (res && res.ok) return { ok: true, status, attempts: attempt, transient: false };
    // 409 : un envoi de même clé est peut-être encore en cours chez Resend : on ne le double pas, on le traite comme passager.
    const retryable = !res || status === 429 || status === 409 || status >= 500;
    if (!retryable) return { ok: false, status, attempts: attempt, transient: false };
    if (attempt === max) break;
    const asked = res && status === 429 ? Number(res.headers.get('retry-after')) : NaN;
    const wait = Number.isFinite(asked) && asked > 0 ? Math.min(asked, 10) * 1000 : Math.min(1000 * 2 ** (attempt - 1), 8000);
    await sleep(wait);
  }
  return { ok: false, status, attempts: max, transient: true };
}

// Clé d'idempotence stable : même destinataire, même Projet, mêmes éléments = même clé (au plus 256 caractères chez Resend).
export async function idempotencyKey(parts: Array<string | number | null | undefined>): Promise<string> {
  const data = new TextEncoder().encode(parts.map(p => String(p ?? '')).join('|'));
  const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('');
  return `lp-recap-${hex}`;
}
