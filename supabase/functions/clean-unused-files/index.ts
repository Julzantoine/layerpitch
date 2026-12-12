// supabase/functions/clean-unused-files/index.ts — LayerPitch, « Nettoyer les fichiers inutilisés » (12/12).
//
// Les sons et images remplacés restent sur R2 et comptent dans le plafond de stockage : la personne ne pouvait pas les
// effacer. Cette fonction (compte connecté, jeton vérifié par la passerelle) :
//   * { action: 'list',  kind }  -> les fichiers du compte que plus aucune ligne de la base ne mentionne (SQL :
//                                   media_unreferenced_files), avec leur taille. N'efface rien.
//   * { action: 'erase', kind }  -> les efface sur R2 (seaux public et privé), puis les retire du registre. La liste est
//                                   RECALCULÉE ici : le navigateur ne choisit jamais ce qui part.
//   * { action: 'drain' }        -> efface sur R2 les fichiers de vidéos / de Projets supprimés en base (file
//                                   r2_deletion_queue) : filet de sécurité quand le navigateur n'a pas effacé lui-même.
// kind = 'composer' (son compte) ou 'studio' (le studio dont il est propriétaire). Jamais le compte de quelqu'un d'autre.
// Déploiement : supabase functions deploy clean-unused-files  (avec vérification du jeton).
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';

const ALLOWED_ORIGINS = new Set(['https://beta.layerpitch.com', 'https://layerpitch.com', 'https://www.layerpitch.com', 'http://localhost:8420']);
function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://beta.layerpitch.com',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  };
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

Deno.serve(async (req) => {
  const cors = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jwt) return json({ error: 'Non authentifié.' }, 401);
    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
    const { data: userData } = await caller.auth.getUser(jwt);
    const uid = userData?.user?.id as string | undefined;
    if (!uid) return json({ error: 'Non authentifié.' }, 401);
    const { action, kind } = await req.json();
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    const accountId = Deno.env.get('R2_ACCOUNT_ID')!;
    const buckets = { media: Deno.env.get('R2_BUCKET')!, projects: Deno.env.get('R2_PROJECTS_BUCKET') || '' };
    const r2 = new AwsClient({ accessKeyId: Deno.env.get('R2_ACCESS_KEY_ID')!, secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY')!, service: 's3', region: 'auto' });
    const objectUrl = (bucket: string, path: string) => `https://${accountId}.r2.cloudflarestorage.com/${bucket}/${enc(path)}`;
    // Effacer un objet absent est un succès ; tout autre refus laisse le fichier en place.
    const erase = async (bucketList: string[], path: string): Promise<boolean> => {
      const answers = await Promise.all(bucketList.filter(Boolean).map((b) => r2.fetch(objectUrl(b, path), { method: 'DELETE' })));
      return answers.length > 0 && answers.every((r) => r.ok || r.status === 404);
    };

    // Filet de sécurité : vidéos et fichiers de Projets supprimés en base.
    const drain = async (limit: number): Promise<number> => {
      try {
        const { data } = await admin.rpc('r2_queue_take', { p_limit: limit });
        const done: string[] = [];
        for (const row of (data || []) as Array<{ path: string; bucket: 'media' | 'projects' }>) {
          if (await erase([row.bucket === 'projects' ? buckets.projects : buckets.media], row.path)) done.push(row.path);
        }
        if (done.length) await admin.rpc('r2_queue_done', { p_paths: done });
        return done.length;
      } catch (e) { console.error('clean-unused-files: drain', e); return 0; }
    };

    if (action === 'drain') return json({ drained: await drain(50) });
    if (action !== 'list' && action !== 'erase') return json({ error: 'action invalide.' }, 400);

    // Le compte visé : le sien, ou le studio dont il est propriétaire.
    let owner: string | null = null;
    if (kind === 'composer') owner = uid;
    else if (kind === 'studio') {
      const { data: studio } = await admin.from('studio_profiles').select('id').eq('profile_id', uid).maybeSingle();
      owner = (studio?.id as string) || null;
    } else return json({ error: 'kind invalide.' }, 400);
    if (!owner) return json({ error: 'Aucun compte à nettoyer.' }, 404);

    const { data: found, error } = await admin.rpc('media_unreferenced_files', { p_kind: kind, p_owner: owner });
    if (error) { console.error('clean-unused-files: media_unreferenced_files', error); return json({ error: 'Lecture impossible.' }, 500); }
    const files = (found || []) as Array<{ path: string; size_bytes: number | string }>;
    const bytes = files.reduce((a, f) => a + Number(f.size_bytes), 0);

    if (action === 'list') {
      await drain(20);
      return json({ count: files.length, bytes, files: files.map((f) => ({ name: f.path.split('/').pop(), type: f.path.split('/')[0], bytes: Number(f.size_bytes) })) });
    }

    // Par lots de 200 fichiers, 10 à la fois : l'appel reste court ; s'il en reste, la personne relance le nettoyage.
    let erased = 0, freed = 0, failed = 0;
    const batch = files.slice(0, 200);
    const one = async (f: { path: string; size_bytes: number | string }) => {
      // Un son peut vivre dans le seau privé (morceau protégé) : sans ce seau configuré, on n'efface pas à moitié.
      const list = f.path.startsWith('audio/') ? [buckets.media, buckets.projects] : [buckets.media];
      if (list.some((b) => !b) || !(await erase(list, f.path))) { failed++; return; }
      const { error: rel } = await admin.rpc('release_media_file', { p_path: f.path });
      if (rel) { console.error('clean-unused-files: release_media_file', rel); failed++; return; }
      erased++; freed += Number(f.size_bytes);
    };
    for (let i = 0; i < batch.length; i += 10) await Promise.all(batch.slice(i, i + 10).map(one));
    const remaining = files.length - batch.length;
    return json({ erased, freed, failed, remaining });
  } catch (e) {
    console.error('clean-unused-files', e);
    return json({ error: 'Erreur interne.' }, 500);
  }
});
