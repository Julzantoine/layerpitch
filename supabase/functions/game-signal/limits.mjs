// Frein par adresse Internet et mémoire des refus, AVANT tout appel à la base (27/12, après relecture).
// En mémoire de l'instance : un frein « au mieux » (chaque instance compte pour elle, et l'oubli est permis). Les plafonds
// sûrs restent ceux de la base (record_game_signal : 100 par 10 s et 20 000 par jour, par Projet).
export function createLimiter({ perWindow = 100, windowMs = 10000, refusalMs = 60000, maxEntries = 5000, now = Date.now } = {}) {
  const hits = new Map(), refused = new Map();
  // Jamais plus de maxEntries entrées par table : les plus anciennes partent d'abord.
  const put = (map, key, value) => { map.delete(key); map.set(key, value); if (map.size > maxEntries) map.delete(map.keys().next().value); };
  return {
    // false : cette adresse dépasse sa cadence.
    allow(ip) {
      const t = now(), e = hits.get(ip);
      const cur = e && t - e.start < windowMs ? e : { start: t, count: 0 };
      cur.count++;
      put(hits, ip, cur);
      return cur.count <= perWindow;
    },
    // Clé inconnue ou quota du jour épuisé : on le retient une minute au lieu de redemander à la base.
    refusal(keyHash) {
      const e = refused.get(keyHash);
      if (!e) return null;
      if (now() - e.at >= refusalMs) { refused.delete(keyHash); return null; }
      return e.error;
    },
    refuse(keyHash, error) { put(refused, keyHash, { error, at: now() }); },
  };
}
