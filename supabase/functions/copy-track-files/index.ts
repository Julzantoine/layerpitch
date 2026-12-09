// copy-track-files — LayerPitch, copie d'un morceau de la bibliothèque (6/10, « copier / Alt + glisser un morceau »).
//
// { fromTrackId, toTrackId } -> copie, côté serveur R2 (rien n'est téléchargé), tous les fichiers audio/<fromTrackId>/… vers
// audio/<toTrackId>/… dans le seau public. Réservé au COMPOSITEUR du morceau source (ensure_composer_profile avec son jeton,
// puis tracks.owner_id avec la clé de service). Garde-fous :
//   - la source doit exister (publiée) et être à lui ; la destination ne doit PAS exister encore (jamais d'écrasement) ;
//   - un morceau PROTÉGÉ n'est pas copié (ses fichiers sont dans le seau privé : les copier dans le seau public les exposerait) --
//     le compositeur lève d'abord la protection, copie, puis la remet ;
//   - la copie ne touche jamais aux fichiers de la source. Un échec en cours de route laisse une copie partielle sous
//     audio/<toTrackId>/ (relancer la même demande recopie à l'identique) et renvoie l'erreur.
// NON TESTÉE EN RÉEL au 6/10 : supabase functions deploy copy-track-files
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';

const ALLOWED_ORIGINS = new Set(['https://beta.layerpitch.com', 'https://layerpitch.com', 'https://www.layerpitch.com', 'http://localhost:8420']);
const MAX_FILES = 400;
function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://beta.layerpitch.com',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}
const unxml = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
const validId = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader) return json({ error: 'Connexion requise.' }, 401);
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const callerClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const adminClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { fromTrackId, toTrackId } = await req.json().catch(() => ({}));
    if (!validId(fromTrackId) || !validId(toTrackId) || fromTrackId === toTrackId) return json({ error: 'fromTrackId et toTrackId requis (différents).' }, 400);

    const { data: composerId, error: composerError } = await callerClient.rpc('ensure_composer_profile');
    if (composerError || !composerId) return json({ error: 'Non autorisé.' }, 403);
    const { data: source } = await adminClient.from('tracks').select('owner_id, protected, example_source_id').eq('id', fromTrackId).maybeSingle();
    if (!source) return json({ error: 'Morceau d\'origine introuvable (publie-le d\'abord).' }, 404);
    if (source.owner_id !== composerId) return json({ error: 'Ce morceau ne t\'appartient pas.' }, 403);
    // Exemple préchargé (4/11) : ses fichiers sont ceux de la source, audio/<id de la copie>/ est vide -- rien à copier, refusé.
    if (source.example_source_id) return json({ error: 'Exemple : il ne peut pas être copié. Pour ta propre musique, crée un nouveau morceau.' }, 409);
    const { data: existing } = await adminClient.from('tracks').select('id').eq('id', toTrackId).maybeSingle();
    if (existing) return json({ error: 'La destination existe déjà.' }, 409);
    // Audit sécurité 16/11 (M5) : le dossier de destination audio/<toTrackId>/ est réservé à ce compte (même règle que
    // create-media-signed-url) ; refusé s'il est déjà réservé par un autre compte.
    const { data: claimed, error: claimError } = await adminClient.rpc('claim_media_prefix', { p_kind: 'tracks', p_entity_id: toTrackId, p_composer_id: composerId, p_studio_id: null });
    if (claimError || claimed !== true) return json({ error: 'La destination existe déjà.' }, 409);

    const accountId = Deno.env.get('R2_ACCOUNT_ID')!;
    // Copie d'un morceau protégé (12/11, protection par défaut) : on lit dans le stockage PRIVÉ et on écrit dans le stockage public, car la
    // copie naît publique (tracks.protected = false, rien n'est encore en base pour elle) ; la publication suivante la protège
    // comme tout nouveau morceau. Avant, la copie d'un morceau protégé était refusée.
    const bucket = Deno.env.get('R2_BUCKET')!;
    const fromBucket = source.protected ? Deno.env.get('R2_PROJECTS_BUCKET') : bucket;
    if (!fromBucket) return json({ error: 'Stockage privé non configuré (R2_PROJECTS_BUCKET).' }, 500);
    const client = new AwsClient({ accessKeyId: Deno.env.get('R2_ACCESS_KEY_ID')!, secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY')!, service: 's3', region: 'auto' });
    const host = `https://${accountId}.r2.cloudflarestorage.com`;
    const fromPrefix = `audio/${fromTrackId}/`, toPrefix = `audio/${toTrackId}/`;
    const enc = (key: string) => key.split('/').map(encodeURIComponent).join('/');

    const keys: string[] = [];
    const sizes = new Map<string, number>();
    let token: string | null = null;
    do {
      const res = await client.fetch(`${host}/${fromBucket}?list-type=2&prefix=${encodeURIComponent(fromPrefix)}${token ? '&continuation-token=' + encodeURIComponent(token) : ''}`);
      if (!res.ok) { console.error('copy-track-files: list', res.status); return json({ error: 'Lecture des fichiers impossible.' }, 500); }
      const xml = await res.text();
      for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const key = m[1].match(/<Key>([^<]+)<\/Key>/);
        if (!key) continue;
        keys.push(unxml(key[1]));
        sizes.set(unxml(key[1]), Number((m[1].match(/<Size>(\d+)<\/Size>/) || [0, 0])[1]));
      }
      const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
      token = next ? next[1] : null;
    } while (token);
    if (keys.length > MAX_FILES) return json({ error: `Trop de fichiers (${keys.length}) : copie refusée.` }, 413);

    // Plafond de stockage total (9/12) : la copie compte comme un envoi. Toute la copie est réservée d'un coup, avant de
    // commencer -- jamais une moitié de morceau. Migration pas encore passée (PGRST202) : copie comme avant.
    const files = keys.map((key) => ({ path: toPrefix + key.slice(fromPrefix.length), size: sizes.get(key) || 0 }));
    const { data: refusal, error: reserveError } = await adminClient.rpc('reserve_media_files', { p_composer_id: composerId, p_studio_id: null, p_files: files });
    if (reserveError) {
      console.error('copy-track-files: reserve_media_files', reserveError);
      if (reserveError.code !== 'PGRST202') return json({ error: 'Erreur interne. Réessaie dans un instant.' }, 500);
    }
    if (refusal) return json({ error: refusal, code: 'storage_full' }, 403);

    const copied = new Set<string>();
    for (let i = 0; i < keys.length; i += 6) {
      const results = await Promise.all(keys.slice(i, i + 6).map(async (key) => {
        const dest = toPrefix + key.slice(fromPrefix.length);
        const res = await client.fetch(`${host}/${bucket}/${enc(dest)}`, { method: 'PUT', headers: { 'x-amz-copy-source': `/${fromBucket}/${enc(key)}` } });
        if (res.ok) copied.add(dest);
        return { key, ok: res.ok, status: res.status };
      }));
      const failed = results.find((r) => !r.ok);
      if (failed) {
        console.error('copy-track-files: copy', failed);
        // Ce qui n'a pas été copié ne doit pas rester compté (vérifié puis retiré au prochain envoi).
        for (const f of files) if (!copied.has(f.path)) await adminClient.rpc('release_media_file', { p_path: f.path });
        return json({ error: `Copie interrompue (${failed.status}) : réessaie.` }, 500);
      }
    }
    return json({ ok: true, files: keys.length });
  } catch (e) {
    console.error('copy-track-files:', e);
    return json({ error: 'Erreur interne. Réessaie dans un instant.' }, 500);
  }
});
