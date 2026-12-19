// track-audio-url — LayerPitch, fichiers audio d'un morceau PROTÉGÉ (29/09, « protéger l'album », choix par morceau).
//
// Les fichiers d'un morceau protégé sont dans un seau R2 PRIVÉ (secret R2_PROJECTS_BUCKET, chemin audio/<id du morceau>/<fichier>).
// { trackId } (ou { sfxId } pour un effet sonore : dossier audio/sfx-<id>/, can_hear_sfx) -> can_hear_track (règle en base, avec le jeton de l'appelant s'il y en a un : acheteur, vendeur, invité,
// compositeur ; ou écoute publique voulue : AdReel, écoute libre d'un album en vente, pack en vente) puis, pour chaque
// fichier du morceau, un lien de lecture signé de 15 minutes. Réponse : { ok, files: { "<fichier>": "<url>" }, expiresIn }.
// Un morceau NON protégé n'a pas de fichier privé : { ok, protected: false } (le lecteur lit alors l'adresse publique).
// Sans compte : fonctionne (écoute libre) ; déployer avec --no-verify-jwt.
// NON TESTÉE EN RÉEL au 29/09 : supabase functions deploy track-audio-url --no-verify-jwt
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { visitorIp } from '../_shared/client-ip.ts';

const ALLOWED_ORIGINS = new Set(['https://beta.layerpitch.com', 'https://layerpitch.com', 'https://www.layerpitch.com', 'http://localhost:8420']);
function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://beta.layerpitch.com',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}
const EXPIRES = 900;

// Clé interne lue une fois par instance (relecture sécurité 08/12, défaut 1). Absente (migration pas encore appliquée) :
// on n'envoie rien, la base garde son ancienne règle.
let proxyKeyCache: string | null | undefined;
async function getProxyKey(adminClient: ReturnType<typeof createClient>): Promise<string | null> {
  if (proxyKeyCache !== undefined) return proxyKeyCache;
  const { data, error } = await adminClient.from('internal_proxy_key').select('value').eq('id', 1).maybeSingle();
  if (error) { console.error('track-audio-url: internal_proxy_key', error); return null; } // pas mis en cache : réessai au prochain appel
  proxyKeyCache = (data && typeof data.value === 'string') ? data.value : null;
  return proxyKeyCache;
}

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const authHeader = req.headers.get('Authorization') || '';
    const adminClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    // Frein par visiteur des liens privés et de relecture (relecture sécurité 08/12, défaut 1) : sans cela, la base voit
    // l'adresse de CETTE fonction pour tous les visiteurs, qui partagent alors un seul compteur d'erreurs. On transmet
    // l'adresse du visiteur (visitorIp, _shared/client-ip.ts : cf-connecting-ip, sinon premier segment de x-forwarded-for) avec la clé
    // interne (table internal_proxy_key, migration 20261209010000) qui prouve à la base que l'adresse vient d'ici.
    const callerHeaders: Record<string, string> = {};
    if (authHeader) callerHeaders.Authorization = authHeader;
    const clientIp = visitorIp(req);
    const proxyKey = await getProxyKey(adminClient);
    if (clientIp && proxyKey) { callerHeaders['x-lp-client-ip'] = clientIp; callerHeaders['x-lp-proxy-key'] = proxyKey; }
    const callerClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, Object.keys(callerHeaders).length ? { global: { headers: callerHeaders } } : undefined);
    const { trackId, sfxId, proofs, review } = await req.json().catch(() => ({}));
    // AdReels privés (6/10) : secrets déjà ouverts par le visiteur ({ adReelId, secret }), essayés un par un -- can_hear_track / can_hear_sfx
    // à 3 paramètres ne les accepte que pour un morceau (ou Sfx) réellement dans cet AdReel.
    const privateProofs: { p_ad_reel_id: string; p_secret: string }[] = (Array.isArray(proofs) ? proofs : []).slice(0, 8)
      .filter((x: any) => x && typeof x.adReelId === 'string' && typeof x.secret === 'string' && x.adReelId && x.secret)
      .map((x: any) => ({ p_ad_reel_id: x.adReelId, p_secret: x.secret }));
    const isSfx = typeof sfxId === 'string' && !!sfxId;
    const id = isSfx ? sfxId : trackId;
    if (!id || typeof id !== 'string' || /[/\\]|\.\./.test(id)) return json({ error: 'trackId ou sfxId invalide.' }, 400);

    const { data: item } = isSfx
      ? await adminClient.from('sfx_library').select('protected').eq('id', id).maybeSingle()
      : await adminClient.from('tracks').select('protected').eq('id', id).maybeSingle();
    if (!item) return json({ error: isSfx ? 'Sfx introuvable.' : 'Morceau introuvable.' }, 404);
    if (!item.protected) return json({ ok: true, protected: false });
    const askRight = (extra: Record<string, string> = {}) => isSfx
      ? callerClient.rpc('can_hear_sfx', { p_sfx_id: id, ...extra })
      : callerClient.rpc('can_hear_track', { p_track_id: id, ...extra });
    let { data: allowed, error: accessError } = await askRight();
    for (const proof of privateProofs) {
      if (allowed || accessError) break;
      ({ data: allowed, error: accessError } = await askRight(proof));
    }
    // Relecture client (23/11, migration 20261123010000) : { review: { slug, secret } } du lien /relecture/<nom> ouvert par le client ;
    // ne vaut que pour le morceau relu, les morceaux de ses sections (hybride) et leurs Sfx.
    if (!allowed && !accessError && review && typeof review.slug === 'string' && typeof review.secret === 'string' && review.slug && review.secret) {
      const args = { p_slug: review.slug.slice(0, 60), p_secret: review.secret.slice(0, 200) };
      ({ data: allowed, error: accessError } = isSfx
        ? await callerClient.rpc('can_hear_sfx_by_review', { p_sfx_id: id, ...args })
        : await callerClient.rpc('can_hear_track_by_review', { p_track_id: id, ...args }));
    }
    // Téléchargement d'un morceau d'un Projet (19/12, migration 20261219120000) : membre d'un Projet où le compositeur a autorisé l'équipe
    // à télécharger ce morceau. Télécharger suppose d'écouter : les liens signés valent aussi pour l'écoute dans le Projet.
    if (!allowed && !accessError && !isSfx && authHeader) {
      ({ data: allowed, error: accessError } = await callerClient.rpc('can_download_track_in_project', { p_track_id: id }));
    }
    if (accessError) { console.error('track-audio-url: can_hear', accessError); return json({ error: 'Erreur interne. Réessaie dans un instant.' }, 500); }
    if (!allowed) return json({ error: isSfx ? 'Cet effet sonore est protégé.' : 'Ce morceau est réservé aux acheteurs.' }, 403);

    const accountId = Deno.env.get('R2_ACCOUNT_ID')!;
    const bucket = Deno.env.get('R2_PROJECTS_BUCKET');
    if (!bucket) return json({ error: 'Stockage privé non configuré (R2_PROJECTS_BUCKET).' }, 500);
    const client = new AwsClient({ accessKeyId: Deno.env.get('R2_ACCESS_KEY_ID')!, secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY')!, service: 's3', region: 'auto' });
    const prefix = isSfx ? `audio/sfx-${id}/` : `audio/${id}/`;
    const base = `https://${accountId}.r2.cloudflarestorage.com/${bucket}`;
    // Liste des fichiers du morceau (ListObjectsV2, 1000 par page ; un morceau en a bien moins).
    const keys: string[] = [];
    let token: string | null = null;
    do {
      const listUrl = `${base}?list-type=2&prefix=${encodeURIComponent(prefix)}${token ? '&continuation-token=' + encodeURIComponent(token) : ''}`;
      const res = await client.fetch(listUrl);
      if (!res.ok) { console.error('track-audio-url: list', res.status); return json({ error: 'Erreur interne. Réessaie dans un instant.' }, 500); }
      const xml = await res.text();
      for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
      const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
      token = next ? next[1] : null;
    } while (token);
    const files: Record<string, string> = {};
    for (const key of keys) {
      const encoded = key.split('/').map(encodeURIComponent).join('/');
      const signed = await client.sign(`${base}/${encoded}?X-Amz-Expires=${EXPIRES}`, { method: 'GET', aws: { signQuery: true } });
      files[key.slice(prefix.length)] = signed.url;
    }
    return json({ ok: true, protected: true, files, expiresIn: EXPIRES });
  } catch (e) {
    console.error('track-audio-url:', e);
    return json({ error: 'Erreur interne. Réessaie dans un instant.' }, 500);
  }
});
