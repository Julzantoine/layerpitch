// project-notify — LayerPitch, e-mails des Projets (chantier profils et permissions, étape 5, 28/09 ; 11/09 §4 et §6.4).
//   * { action: 'invite', memberId, redirectTo } : invitation d'un invité (gratuit) dans un Projet. Appelant = administrateur
//     du Projet (vérifié : get_project avec SON jeton doit renvoyer le rôle 'admin' et contenir cette invitation). Compte
//     créé si besoin (type 'invite', sinon 'magiclink'), lien vers invitation.html.
//   * { action: 'annotation', annotationId, projectUrl } : une note ADRESSÉE prévient son destinataire par e-mail (la
//     notification dans la page est déjà écrite par add_project_annotation). Appelant = auteur de la note.
//   * { action: 'recap-due' } (notes de morceau, 11-12/12, migrations 20261211070000 et 20261212090000, feu vert
//     project_track_notes) : e-mails RÉCAPITULATIFS groupés, un par destinataire et par Projet, avec toutes les notes
//     arrivées depuis l'envoi précédent (claim_due_project_note_emails ; envois à 8 h et 13 h, heure de Paris). Appelant = la tâche
//     pg_cron project-notes-digest (en-tête x-cron-secret = CRON_SECRET, ou clé service_role), jamais le navigateur.
//     Même passage : récapitulatif des AJOUTS de fichiers (lot 10, feu vert project_asset_digest, claim_due_project_asset_emails).
//     Échec d'envoi : release_project_note_emails rend les notes pour le prochain passage.
//     Lot R2 (18/12) : réglage « recevoir les récapitulatifs » par personne (profiles.recap_emails) + lien et en-têtes List-Unsubscribe
//     (Edge Function recap-unsubscribe, page desabonnement.html) ; envoi destinataire par destinataire (claim_project_*_email), pause
//     et nouvel essai après un refus de limite de débit, clé d'idempotence ; note supprimée = plus d'e-mail. Les e-mails d'invitation
//     (action invite) ne se coupent pas.
// Envoi via Resend (RESEND_API_KEY, RESEND_FROM_ADDRESS). NON TESTÉE EN RÉEL au 28/09 (supabase functions deploy project-notify).
// E-mails bilingues (11/12) : on ne connaît pas la langue d'une personne invitée (souvent sans compte) ; chaque e-mail porte
// le texte en français puis en anglais, un seul bouton. Couleurs de la charte (bleu), plus d'orange.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { branded, brandedMail, localName, unsubHeaders, BUTTON_BG, MUTED, UNSUB_LABEL, type Mail, type Unsub } from '../_shared/email.ts';
import { idempotencyKey, resendSend } from '../_shared/resend.ts';
import { unsubscribeLinks, unsubscribeToken } from '../_shared/unsubscribe.ts';

const ALLOWED_ORIGINS = new Set([
  'https://beta.layerpitch.com',
  'https://layerpitch.com',
  'https://www.layerpitch.com',
  'http://localhost:8420',
]);
function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://beta.layerpitch.com',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// Adresse fournie par la page : seulement layerpitch.com, et sans guillemet, chevron ni espace (11/12, relecture).
const safeUrl = (u: unknown, fallback: string) => (typeof u === 'string' && /^https:\/\/(beta\.|www\.)?layerpitch\.com\/[^\s"'<>]*$/.test(u) ? u : fallback);
// Titre de Projet dans un e-mail : 80 caractères au plus, sur une ligne (un titre choisi par un tiers ne doit pas devenir un message).
const cap = (t: unknown, fallback = '') => { const v = String(t ?? '').replace(/\s+/g, ' ').trim(); return v ? (v.length > 80 ? v.slice(0, 79).trimEnd() + '…' : v) : fallback; };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

type Txt = { fr: string; en: string };
async function send(to: string, subject: Txt, intro: Txt, button: Txt, link: string, unsub: Unsub | null = null) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromAddress = Deno.env.get('RESEND_FROM_ADDRESS');
  if (!apiKey || !fromAddress) return { ok: false, error: 'Secrets Resend non configurés.' };
  const para = (t: string) => `<p>${esc(t).replace(/\n/g, '<br>')}</p>`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: fromAddress, to, subject: `${subject.fr} / ${subject.en}`,
      html: `<div style="font-family:sans-serif;color:#24262b;max-width:520px;">${para(intro.fr)}<p style="color:#5f636b;font-style:italic;">${esc(intro.en).replace(/\n/g, '<br>')}</p><p><a href="${esc(link)}" style="display:inline-block;padding:10px 24px;background:${BUTTON_BG};color:#fff;text-decoration:none;border-radius:4px;">${esc(button.fr)} / ${esc(button.en)}</a></p><p style="font-size:12px;color:${MUTED};">Si le bouton ne fonctionne pas / If the button doesn't work: ${esc(link)}</p>${unsub ? `<p style="font-size:12px;color:${MUTED};"><a href="${esc(unsub.page)}" style="color:${MUTED};">${esc(UNSUB_LABEL.fr)} / ${esc(UNSUB_LABEL.en)}</a></p>` : ''}</div>`,
      text: [intro.fr, '', intro.en, '', `${button.fr} / ${button.en} :`, link, ...(unsub ? ['', `${UNSUB_LABEL.fr} / ${UNSUB_LABEL.en} : ${unsub.page}`] : [])].join('\n'),
      ...(unsub ? { headers: unsubHeaders(unsub) } : {}),
    }),
  }).catch(() => null);
  return res && res.ok ? { ok: true } : { ok: false, error: 'L\'e-mail n\'est pas parti.' };
}

// Envoi d'un e-mail habillé (lot 6, 17/12 ; feu vert « invite_window »).
async function sendMail(to: string, mail: Mail) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromAddress = Deno.env.get('RESEND_FROM_ADDRESS');
  if (!apiKey || !fromAddress) return { ok: false, error: 'Secrets Resend non configurés.' };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: fromAddress, to, ...mail }), // mail.headers (List-Unsubscribe) part tel quel
  }).catch(() => null);
  return res && res.ok ? { ok: true } : { ok: false, error: 'L\'e-mail n\'est pas parti.' };
}
// Lien d'invitation de 14 jours : 32 octets au hasard ; seule son empreinte est gardée. Un renvoi remplace l'ancien lien, mais
// seulement APRÈS un envoi réussi (relecture du 18/12) : newInviteLink prépare, storeInviteLink enregistre.
// Le lien est après « # » : le navigateur ne l'envoie à aucun serveur.
async function newInviteLink() {
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return { hash, url: `https://beta.layerpitch.com/rejoindre.html#i=${token}` };
}
// deno-lint-ignore no-explicit-any
async function storeInviteLink(adminClient: any, memberId: string, hash: string): Promise<boolean> {
  const { data, error } = await adminClient.from('project_members')
    .update({ invite_token_hash: hash, invite_expires_at: new Date(Date.now() + 14 * 864e5).toISOString() })
    .eq('id', memberId).eq('status', 'invited').select('id');
  if (error || !data?.length) { console.error('project-notify: lien', error); return false; }
  return true;
}

// ---- Récapitulatifs (notes et ajouts) : désinscription, envoi un par un, nouvel essai, pas de doublon (lot R2, 18/12) ----
// Un destinataire à la fois : sa ligne est marquée « envoyée » juste avant SON envoi (claim_project_*_email), jamais tout le monde d'un coup.
// Une interruption (temps de la fonction épuisé, panne) laisse donc les suivants intacts pour le passage suivant. Refus de limite de
// débit de Resend (429) : pause de 600 ms entre deux envois et nouvel essai avec attente (_shared/resend.ts) ; la clé d'idempotence
// évite le doublon si la réponse de Resend se perd. Échec définitif : release_* rend les éléments pour le prochain passage.
const PAUSE_MS = 600;
const BUDGET_MS = 80_000; // au-delà, on s'arrête proprement : le reste est repris au passage suivant
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const projectLink = (id: string) => `https://beta.layerpitch.com/projet.html?id=${encodeURIComponent(id)}`;

// Lien et en-têtes de désinscription pour une personne (null si le secret manque : l'e-mail part alors sans, et on le dit dans les journaux).
async function unsubFor(profileId: string): Promise<Unsub | null> {
  const secret = Deno.env.get('CRON_SECRET') || '';
  if (!secret) { console.error('project-notify: CRON_SECRET absent, e-mail sans lien de désinscription'); return null; }
  return unsubscribeLinks(await unsubscribeToken(profileId, secret));
}
const unsubHtml = (u: Unsub | null, en: boolean) => u ? `<p style="font-size:12px;color:${MUTED};"><a href="${esc(u.page)}" style="color:${MUTED};">${esc(en ? UNSUB_LABEL.en : UNSUB_LABEL.fr)}</a></p>` : '';
const unsubText = (u: Unsub | null, en: boolean) => u ? ['', `${en ? UNSUB_LABEL.en : UNSUB_LABEL.fr} : ${u.page}`] : [];

type RecapNotice = { id: number; authorName: string | null; excerpt: string | null; atSeconds: number | null; atPart: string | null; onYourTrack: boolean };
type Recap = { profileId: string; lang: string | null; projectId: string; projectTitle: string | null; notices: RecapNotice[] };
function composeRecap(r: Recap, unsub: Unsub | null = null) {
  const en = r.lang === 'en';
  const title = cap(r.projectTitle, en ? 'your Project' : 'ton Projet');
  const lines = r.notices.map(n => {
    const at = [n.atPart, n.atSeconds != null ? clock(Number(n.atSeconds)) : null].filter(Boolean).join(' · ');
    const mine = n.onYourTrack ? (en ? ' (on your track)' : ' (sur ton morceau)') : '';
    return `${localName(n.authorName, en)}${at ? ` · ${at}` : ''}${mine} : « ${String(n.excerpt || '').slice(0, 300)} »`;
  });
  const subject = en ? `“${title}”: ${lines.length} new note(s)` : `« ${title} » : ${lines.length} nouvelle(s) note(s)`;
  const intro = en ? `New notes in the Project “${title}” on LayerPitch:` : `Nouvelles notes dans le Projet « ${title} » sur LayerPitch :`;
  const button = en ? 'Open the Project' : 'Ouvrir le Projet';
  const link = projectLink(r.projectId);
  const tip = en ? 'On a track, “▶” replays it exactly as the author heard it.' : 'Sur un morceau, « ▶ » le rejoue tel que l’auteur l’entendait.';
  const html = `<div style="font-family:sans-serif;color:#1d2026;max-width:520px;"><p>${esc(intro)}</p>
    <ul style="padding-left:18px">${lines.map(l => `<li style="margin:4px 0;white-space:pre-wrap">${esc(l)}</li>`).join('')}</ul>
    <p><a href="${link}" style="display:inline-block;padding:10px 24px;background:${BUTTON_BG};color:#fff;text-decoration:none;border-radius:6px;">${esc(button)}</a></p>
    <p style="font-size:12px;color:${MUTED}">${esc(tip)}</p>${unsubHtml(unsub, en)}</div>`;
  const text = [intro, '', ...lines.map(l => '- ' + l), '', button + ' : ' + link, ...unsubText(unsub, en)].join('\n');
  return { subject, html, text, lines, tip, button, link };
}

// Habille (ou non) puis envoie un récapitulatif. Même chemin pour les notes et les ajouts.
// deno-lint-ignore no-explicit-any
async function deliver(adminClient: any, o: { profileId: string; to: string; en: boolean; key: string; plain: { subject: string; html: string; text: string }; branded: Mail | null; unsub: Unsub | null }) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const fromAddress = Deno.env.get('RESEND_FROM_ADDRESS');
  if (!apiKey || !fromAddress) return { ok: false, transient: true };
  const mail: Mail = o.branded || o.plain;
  const headers = o.unsub ? unsubHeaders(o.unsub) : undefined;
  const r = await resendSend({ from: fromAddress, to: o.to, subject: mail.subject, html: mail.html, text: mail.text, ...(headers ? { headers } : {}) }, o.key, { apiKey });
  if (!r.ok) console.error(`project-notify: Resend ${r.status} après ${r.attempts} essai(s)`);
  return r;
}

// deno-lint-ignore no-explicit-any
async function sendDueRecaps(adminClient: any, started: number) {
  const { data: due, error } = await adminClient.rpc('list_due_project_note_emails');
  if (error) { console.error('project-notify: recap-due', error); return { ok: false, sent: 0, remaining: 0, error: 'Récapitulatif impossible.' }; }
  const list = (due || []) as Array<{ profileId: string; projectId: string }>;
  let sent = 0, i = 0;
  for (; i < list.length; i++) {
    if (Date.now() - started > BUDGET_MS) break;
    // Marqué juste avant l'envoi de CETTE personne (réponse nulle = rien à envoyer : réglage coupé, note supprimée, plus membre).
    const { data: r } = await adminClient.rpc('claim_project_note_email', { p_profile: list[i].profileId, p_project: list[i].projectId });
    if (!r) continue;
    const recap = r as Recap;
    const release = () => adminClient.rpc('release_project_note_emails', { p_ids: recap.notices.map(n => n.id) });
    try {
      const { data: who } = await adminClient.auth.admin.getUserById(recap.profileId);
      const to = who?.user?.email;
      if (!to) { await release(); continue; }
      const en = recap.lang === 'en';
      const unsub = await unsubFor(recap.profileId);
      const plain = composeRecap(recap, unsub);
      let mail: Mail | null = null;
      if (await branded(adminClient, recap.profileId)) {
        const same = (t: string) => ({ fr: t, en: t });
        mail = brandedMail({
          title: same(plain.subject), body: [same(plain.lines.join('\n\n'))], button: same(plain.button), link: plain.link, note: same(plain.tip),
          ...(unsub ? { unsubscribe: { url: unsub.page, headers: unsubHeaders(unsub), label: en ? { fr: UNSUB_LABEL.en, en: UNSUB_LABEL.en } : { fr: UNSUB_LABEL.fr, en: UNSUB_LABEL.fr } } } : {}),
        });
      }
      const key = await idempotencyKey(['notes', recap.profileId, recap.projectId, ...recap.notices.map(n => n.id).sort((a, b) => a - b)]);
      const res = await deliver(adminClient, { profileId: recap.profileId, to, en, key, plain, branded: mail, unsub });
      if (!res.ok) { await release(); continue; }
      sent++;
    } catch (e) { console.error('project-notify: récap notes', e); await release(); }
    await sleep(PAUSE_MS);
  }
  return { ok: true, sent, remaining: Math.max(0, list.length - i) };
}

// Récapitulatif des AJOUTS de fichiers (lot 10, 18/12 ; feu vert project_asset_digest, migration 20261218050000) :
// un e-mail par destinataire et par Projet, tous les ajouts des autres depuis son dernier récapitulatif.
type AssetItem = { authorName: string | null; kind: string | null; title: string | null };
type AssetRecap = { profileId: string; lang: string | null; projectId: string; projectTitle: string | null; since: string | null; through?: string | null; items: AssetItem[] };
const KIND_FR: Record<string, string> = { file: 'fichier', link: 'lien', note: 'note', image: 'image', audio: 'audio', video: 'vidéo', montage: 'montage vidéo', sfx: 'Sfx', track: 'morceau', pack: 'pack', album: 'album' };
const KIND_EN: Record<string, string> = { file: 'file', link: 'link', note: 'note', image: 'image', audio: 'audio', video: 'video', montage: 'video montage', sfx: 'Sfx', track: 'track', pack: 'pack', album: 'album' };
function composeAssetRecap(r: AssetRecap, unsub: Unsub | null = null) {
  const en = r.lang === 'en';
  const title = cap(r.projectTitle, en ? 'your Project' : 'ton Projet');
  const kinds = en ? KIND_EN : KIND_FR;
  const who = (n: string | null) => localName(n, en);
  const names = [...new Set(r.items.map(i => who(i.authorName)))];
  const MAX = 25;
  const lines = r.items.slice(0, MAX).map(i => `${who(i.authorName)} : ${i.title ? `« ${String(i.title).slice(0, 120)} »` : (en ? 'an item' : 'un élément')}${i.kind && kinds[i.kind] ? ` (${kinds[i.kind]})` : ''}`);
  if (r.items.length > MAX) lines.push(en ? `… and ${r.items.length - MAX} more` : `… et ${r.items.length - MAX} autre(s)`);
  const subject = en ? `“${title}”: ${r.items.length} new item(s) added` : `« ${title} » : ${r.items.length} ajout(s)`;
  const intro = en ? `${names.join(', ')} added to the Project “${title}” on LayerPitch:` : `${names.join(', ')} ${names.length > 1 ? 'ont' : 'a'} ajouté au Projet « ${title} » sur LayerPitch :`;
  const button = en ? 'Open the Project' : 'Ouvrir le Projet';
  const link = projectLink(r.projectId);
  const html = `<div style="font-family:sans-serif;color:#1d2026;max-width:520px;"><p>${esc(intro)}</p>
    <ul style="padding-left:18px">${lines.map(l => `<li style="margin:4px 0">${esc(l)}</li>`).join('')}</ul>
    <p><a href="${link}" style="display:inline-block;padding:10px 24px;background:${BUTTON_BG};color:#fff;text-decoration:none;border-radius:6px;">${esc(button)}</a></p>${unsubHtml(unsub, en)}</div>`;
  const text = [intro, '', ...lines.map(l => '- ' + l), '', button + ' : ' + link, ...unsubText(unsub, en)].join('\n');
  return { subject, html, text, lines, intro, button, link };
}
// deno-lint-ignore no-explicit-any
async function sendDueAssetRecaps(adminClient: any, started: number) {
  const { data: due, error } = await adminClient.rpc('list_due_project_asset_emails');
  if (error) { console.error('project-notify: asset recap', error); return { ok: false, sent: 0, remaining: 0 }; }
  const list = (due || []) as Array<{ profileId: string; projectId: string }>;
  let sent = 0, i = 0;
  for (; i < list.length; i++) {
    if (Date.now() - started > BUDGET_MS) break;
    const { data: r } = await adminClient.rpc('claim_project_asset_email', { p_profile: list[i].profileId, p_project: list[i].projectId });
    if (!r) continue;
    const recap = r as AssetRecap;
    const release = () => adminClient.rpc('release_project_asset_email', { p_profile: recap.profileId, p_project: recap.projectId, p_since: recap.since });
    try {
      const { data: who } = await adminClient.auth.admin.getUserById(recap.profileId);
      const to = who?.user?.email;
      if (!to) { await release(); continue; }
      const en = recap.lang === 'en';
      const unsub = await unsubFor(recap.profileId);
      const c = composeAssetRecap(recap, unsub);
      let mail: Mail | null = null;
      if (await branded(adminClient, recap.profileId)) {
        const same = (t: string) => ({ fr: t, en: t });
        mail = brandedMail({
          title: same(c.subject), body: [same(c.intro), same(c.lines.join('\n'))], button: same(c.button), link: c.link,
          ...(unsub ? { unsubscribe: { url: unsub.page, headers: unsubHeaders(unsub), label: en ? { fr: UNSUB_LABEL.en, en: UNSUB_LABEL.en } : { fr: UNSUB_LABEL.fr, en: UNSUB_LABEL.fr } } } : {}),
        });
      }
      const key = await idempotencyKey(['assets', recap.profileId, recap.projectId, recap.since, recap.items.length]);
      const res = await deliver(adminClient, { profileId: recap.profileId, to, en, key, plain: c, branded: mail, unsub });
      if (!res.ok) { await release(); continue; }
      sent++;
    } catch (e) { console.error('project-notify: récap ajouts', e); await release(); }
    await sleep(PAUSE_MS);
  }
  return { ok: true, sent, remaining: Math.max(0, list.length - i) };
}

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader) return json({ error: 'Non authentifié.' }, 401);
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const body = await req.json().catch(() => ({}));
    if (body.action === 'recap-due') {
      // Tâche programmée seulement : son code dédié (x-cron-secret) ou la clé service_role, comparés à temps constant.
      const same = (a: string, b: string) => { if (a.length < 32 || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
      if (!same(Deno.env.get('CRON_SECRET') || '', req.headers.get('x-cron-secret') || '') && !same(serviceKey, authHeader.replace(/^Bearer\s+/i, ''))) {
        return json({ error: 'Non autorisé.' }, 403);
      }
      const svc = createClient(supabaseUrl, serviceKey);
      const started = Date.now();
      const notes = await sendDueRecaps(svc, started);
      const assets = await sendDueAssetRecaps(svc, started);
      return json({ ...notes, assets: assets.sent, assetsRemaining: assets.remaining });
    }
    const callerClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
    if (callerError || !callerData.user) return json({ error: 'Jeton invalide.' }, 401);
    const adminClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    // Nom affiché, jamais l'adresse (lot 5, 17/12) : ni dans le texte, ni en adresse de réponse.
    const myName = (await adminClient.from('profiles').select('display_name').eq('id', callerData.user.id).maybeSingle()).data?.display_name;
    const me = { fr: myName || 'Un membre', en: myName || 'A member' };

    if (body.action === 'invite') {
      const { data: memberRow } = await adminClient.from('project_members').select('id, project_id, email, status').eq('id', body.memberId).maybeSingle();
      if (!memberRow || memberRow.status !== 'invited') return json({ error: 'Invitation introuvable.' }, 404);
      const { data: project, error } = await callerClient.rpc('get_project', { p_project_id: memberRow.project_id });
      if (error || !project || project.role !== 'admin') return json({ error: 'Seul l\'administrateur du Projet invite.' }, 403);
      // Droits, un envoi par minute et par invitation (réservation atomique), limite par personne (renvois compris) : tout en base.
      const begin = await callerClient.rpc('invite_send_begin', { p_member_id: memberRow.id });
      if (begin.error) return json({ error: begin.error.message || 'Envoi refusé.' }, begin.error.hint === 'wait' || begin.error.hint === 'rate_limit' ? 429 : 403);
      const projectTitle = cap(project.title, 'LayerPitch');
      const fail = async (message: string, status: number) => { await adminClient.rpc('invite_send_failed', { p_member_id: memberRow.id }); return json({ error: message }, status); };
      if (await branded(adminClient, callerData.user.id)) {
        // Aucun compte créé à l'envoi : il le sera au clic sur « Rejoindre le projet ».
        const fresh = await newInviteLink();
        const sent14 = await sendMail(memberRow.email, brandedMail({
          title: { fr: `${me.fr} t'invite sur ${projectTitle}`, en: `${me.en} invites you to ${projectTitle}` },
          body: [{ fr: 'Un espace de travail partagé pour la musique du jeu : références, vidéos annotées, discussion. C\'est gratuit pour toi.', en: 'A shared workspace for the game\'s music: references, annotated videos, discussion. It\'s free for you.' }],
          button: { fr: 'Rejoindre le projet', en: 'Join the project' }, link: fresh.url,
          note: { fr: 'Ce lien est personnel et valable 14 jours. Ne le transfère pas.', en: 'This link is personal and valid for 14 days. Please don\'t forward it.' },
          why: { fr: `Tu reçois cet e-mail parce que ${me.fr} a saisi ton adresse sur LayerPitch. Si tu n'attendais rien, ignore-le.`, en: `You're receiving this because ${me.en} entered your address on LayerPitch. If you weren't expecting it, just ignore it.` },
        }));
        if (!sent14.ok) return fail(sent14.error || 'L\'e-mail n\'est pas parti.', 502);
        // L'ancien lien reste valable jusqu'ici : si l'envoi a échoué, rien n'a changé.
        if (!(await storeInviteLink(adminClient, memberRow.id, fresh.hash))) return fail('Lien d\'invitation impossible.', 500);
        { const done = await adminClient.rpc('invite_send_done', { p_member_id: memberRow.id }); if (done.error) console.error('project-notify: invite_send_done', done.error); }
        return json({ ok: true });
      }
      const target = safeUrl(body.redirectTo, 'https://beta.layerpitch.com/invitation.html');
      let link = await adminClient.auth.admin.generateLink({ type: 'invite', email: memberRow.email, options: { redirectTo: target } });
      if (link.error) link = await adminClient.auth.admin.generateLink({ type: 'magiclink', email: memberRow.email, options: { redirectTo: target } });
      const actionLink = link.data?.properties?.action_link;
      if (!actionLink) return fail('Lien d\'invitation impossible.', 400);
      const sent = await send(memberRow.email,
        { fr: `Invitation au Projet « ${projectTitle} » — LayerPitch`, en: `Invitation to the “${projectTitle}” Project` },
        { fr: `${me.fr} t'invite à rejoindre le Projet « ${projectTitle} » sur LayerPitch : un espace de travail partagé pour la musique du jeu (références, vidéos annotées, discussion). C'est gratuit pour toi.`,
          en: `${me.en} invites you to join the “${projectTitle}” Project on LayerPitch: a shared workspace for the game's music (references, annotated videos, discussion). It's free for you.` },
        { fr: 'Voir l\'invitation', en: 'See the invitation' }, actionLink);
      // Jamais de lien renvoyé à l'administrateur (12/12) : pour un compte existant, c'est un lien de connexion à CE compte.
      if (!sent.ok) return fail(sent.error || 'L\'e-mail n\'est pas parti.', 502);
      { const done = await adminClient.rpc('invite_send_done', { p_member_id: memberRow.id }); if (done.error) console.error('project-notify: invite_send_done', done.error); }
      return json({ ok: true });
    }

    if (body.action === 'annotation') {
      const { data: a } = await adminClient.from('project_annotations').select('id, project_id, author_id, addressee_id, body, at_seconds, target_type').eq('id', body.annotationId).maybeSingle();
      if (!a || a.author_id !== callerData.user.id || !a.addressee_id) return json({ error: 'Annotation introuvable.' }, 404);
      const { data: addressee } = await adminClient.auth.admin.getUserById(a.addressee_id);
      const to = addressee?.user?.email;
      if (!to) return json({ error: 'Destinataire introuvable.' }, 404);
      // Le réglage « recevoir les récapitulatifs » vaut aussi pour l'e-mail d'une note adressée (lot R2) : coupé = rien, la cloche suffit.
      const { data: pref } = await adminClient.from('profiles').select('recap_emails').eq('id', a.addressee_id).maybeSingle();
      if (pref && pref.recap_emails === false) return json({ ok: true }); // même réponse : l'auteur n'apprend pas le réglage du destinataire
      const unsub = await unsubFor(a.addressee_id);
      const { data: project } = await adminClient.from('projects').select('title').eq('id', a.project_id).maybeSingle();
      const where = a.at_seconds != null ? ` (à ${clock(Number(a.at_seconds))})` : '';
      const link = safeUrl(body.projectUrl, `https://beta.layerpitch.com/projet.html?id=${a.project_id}`);
      const note = String(a.body).slice(0, 400);
      if (await branded(adminClient, callerData.user.id)) {
        const title = cap(project?.title, 'LayerPitch');
        const sentN = await sendMail(to, brandedMail({
          title: { fr: `${me.fr} t'a laissé une note sur ${title}`, en: `${me.en} left you a note on ${title}` },
          body: [{ fr: `« ${note} »${where}`, en: `“${note}”${where.replace('à ', 'at ')}` }],
          button: { fr: 'Ouvrir le Projet', en: 'Open the Project' }, link,
          ...(unsub ? { unsubscribe: { url: unsub.page, headers: unsubHeaders(unsub) } } : {}),
        }));
        return sentN.ok ? json({ ok: true }) : json({ error: sentN.error }, 502);
      }
      const sent = await send(to,
        { fr: `Une note pour toi dans « ${cap(project?.title, 'ton Projet')} »`, en: `A note for you in “${cap(project?.title, 'your Project')}”` },
        { fr: `${me.fr} t'a laissé une note${where} :\n« ${note} »`, en: `${me.en} left you a note${where.replace('à ', 'at ')}:\n“${note}”` },
        { fr: 'Ouvrir le Projet', en: 'Open the Project' }, link, unsub);
      return sent.ok ? json({ ok: true }) : json({ error: sent.error }, 502);
    }
    return json({ error: 'Action inconnue (invite ou annotation).' }, 400);
  } catch (e) {
    console.error('project-notify:', e);
    return json({ error: 'Erreur interne. Réessaie dans un instant.' }, 500);
  }
});
