// supabase/functions/game-signal/index.ts — LayerPitch, onglet « Jeu » d'un Projet (27/12) : l'adresse que le jeu appelle.
//
// POST { key: 'lpg_…', message: 'echec_au_roi', value?: 0.7 }
//   * le jeu n'a pas de compte : la clé du Projet est la preuve (seule son empreinte est en base) ;
//   * une adresse Internet trop bavarde, ou une clé déjà refusée, est écartée sans toucher la base (limits.mjs) ;
//   * record_game_signal vérifie la clé, limite la cadence et écrit le journal ;
//   * le message est relayé sur le canal PRIVÉ du Projet : seuls ses membres l'entendent.
// La clé voyage dans le corps (jamais dans l'adresse, qui finit dans des journaux). Le corps peut être envoyé en text/plain
// (pas de requête préalable du navigateur). Toute origine est admise : le jeu est hébergé ailleurs, et aucun cookie n'est lu.
// Déploiement : supabase functions deploy game-signal --no-verify-jwt
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { visitorIp } from '../_shared/client-ip.ts';
import { createLimiter } from './limits.mjs';

const limiter = createLimiter();
const REFUSALS: Record<string, [string, number]> = {
  key: ['Clé inconnue.', 401],
  quota: ['Quota du jour atteint : 20 000 messages par Projet.', 429],
};

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const sha256 = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST attendu.' }, 405);
  // Sans adresse connue (essai en local), tout le monde partage le même compteur.
  if (!limiter.allow(visitorIp(req) || 'inconnue')) return json({ error: 'Trop de messages depuis cette adresse.' }, 429);
  try {
    const raw = await req.text();
    if (raw.length > 1000) return json({ error: 'Message trop long.' }, 413);
    let body: { key?: unknown; message?: unknown; value?: unknown };
    try { body = JSON.parse(raw); } catch { return json({ error: 'JSON attendu.' }, 400); }
    const key = typeof body?.key === 'string' ? body.key : '';
    if (!/^lpg_[0-9a-f]{64}$/.test(key)) return json({ error: 'Clé inconnue.' }, 401);
    const message = typeof body.message === 'string' ? body.message : '';
    const value = typeof body.value === 'number' && Number.isFinite(body.value) ? body.value : null;

    const keyHash = await sha256(key);
    const known = limiter.refusal(keyHash);
    if (known) return json({ error: REFUSALS[known][0] }, REFUSALS[known][1]);

    const url = Deno.env.get('SUPABASE_URL')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data, error } = await admin.rpc('record_game_signal', { p_key_hash: keyHash, p_message: message, p_value: value });
    if (error) throw error;
    if (!data?.ok) {
      if (data?.error === 'rate') return json({ error: 'Trop de messages : 100 par 10 secondes au plus.' }, 429);
      if (data?.error === 'message') return json({ error: 'Message invalide : lettres sans accent, chiffres et _.' }, 400);
      const error = data?.error === 'quota' ? 'quota' : 'key';
      limiter.refuse(keyHash, error);
      return json({ error: REFUSALS[error][0] }, REFUSALS[error][1]);
    }
    const relay = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ topic: `projet-prive:${data.projectId}`, event: 'game', payload: { message, value }, private: true }] }),
    });
    if (!relay.ok) console.error('game-signal: relais', relay.status, await relay.text());
    // known : false = le jeu envoie un message qu'aucune ligne n'attend (utile au développeur).
    return json({ ok: true, known: data.known, relayed: relay.ok });
  } catch (e) {
    console.error('game-signal', e);
    return json({ error: 'Erreur serveur.' }, 500);
  }
});
