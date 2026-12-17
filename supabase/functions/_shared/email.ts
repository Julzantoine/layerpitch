// _shared/email.ts — LayerPitch, habillage commun des e-mails (lot 6 des retours d'Alexandre, 17/12) : logo, titre,
// phrases, UN bouton, pied de page. Chaque texte est fourni en français puis en anglais (on ne connaît pas la langue d'un
// invité). Tout ce qui vient d'une personne (nom, titre, note) est échappé ICI : on passe du texte brut.
// deno-lint-ignore no-explicit-any
export async function branded(adminClient: any, profileId: string): Promise<boolean> {
  // Clé absente = « ouvert à tous » pour feature_released : sans la ligne (migration pas encore appliquée), on reste à l'ancien.
  const flag = await adminClient.from('feature_flags').select('key').eq('key', 'invite_window').maybeSingle();
  if (!flag.data) return false;
  const { data, error } = await adminClient.rpc('feature_released', { p_key: 'invite_window', p_profile_id: profileId });
  if (error) console.error('email: feu vert invite_window', error);
  return data === true;
}

export type Txt = { fr: string; en: string };
export type Mail = { subject: string; html: string; text: string };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const br = (s: string) => esc(s).replace(/\n/g, '<br>');
const LOGO = 'https://beta.layerpitch.com/images/logo-email.png';

export function brandedMail(o: { title: Txt; body: Txt[]; button: Txt; link: string; note?: Txt; why?: Txt }): Mail {
  const same = (t: Txt) => t.fr === t.en;
  const block = (t: Txt, size = 14) => `<p style="margin:0 0 10px;font-size:${size}px;line-height:1.55;color:#1d2026;">${br(t.fr)}</p>${same(t) ? '' : `<p style="margin:0 0 16px;font-size:${size}px;line-height:1.55;color:#5f636b;font-style:italic;">${br(t.en)}</p>`}`;
  const button = same(o.button) ? o.button.fr : `${o.button.fr} / ${o.button.en}`;
  const foot = [o.why?.fr, o.why && !same(o.why) ? o.why.en : ''].filter(Boolean).map(s => br(s as string)).join('<br>');
  const html = `<div style="background:#eef1f5;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:10px;padding:30px 26px;text-align:center;">
    <img src="${LOGO}" width="170" alt="LayerPitch" style="display:block;margin:0 auto 22px;width:170px;height:auto;border:0;">
    <h1 style="margin:0 0 ${same(o.title) ? '16' : '4'}px;font-size:21px;line-height:1.3;color:#1d2026;">${esc(o.title.fr)}</h1>
    ${same(o.title) ? '' : `<p style="margin:0 0 18px;font-size:15px;color:#5f636b;font-style:italic;">${esc(o.title.en)}</p>`}
    ${o.body.map(t => block(t)).join('')}
    <p style="margin:18px 0;"><a href="${esc(o.link)}" style="display:inline-block;padding:13px 30px;background:#2f80c0;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;font-size:15px;">${esc(button)}</a></p>
    ${o.note ? block(o.note, 12) : ''}
    <p style="margin:14px 0 0;font-size:11px;color:#6a707a;word-break:break-all;">${br('Si le bouton ne fonctionne pas / If the button doesn\'t work:')}<br>${esc(o.link)}</p>
  </div>
  <p style="max-width:480px;margin:14px auto 0;text-align:center;font-size:11px;line-height:1.6;color:#6a707a;">${foot ? foot + '<br>' : ''}<a href="https://www.layerpitch.com" style="color:#6a707a;">layerpitch.com</a> · <a href="https://www.layerpitch.com/confidentialite" style="color:#6a707a;">Confidentialité</a> · <a href="https://www.layerpitch.com/en/privacy" style="color:#6a707a;">Privacy</a></p>
</div>`;
  const lines = (t?: Txt) => (t ? (same(t) ? [t.fr, ''] : [t.fr, t.en, '']) : []);
  const text = [...lines(o.title), ...o.body.flatMap(t => lines(t)), `${button} :`, o.link, '', ...lines(o.note), ...lines(o.why)].join('\n');
  return { subject: same(o.title) ? o.title.fr : `${o.title.fr} / ${o.title.en}`, html, text };
}
