/* layerpitch-people.js — les personnes : nom affiché et avatar (lot 5 des retours d'Alexandre, 17/12 ; migration
 * 20261217030000). L'adresse e-mail n'est jamais montrée aux autres membres.
 *   LayerPitchPeople.label(nom)          le nom, ou « Un membre » tant que la personne n'en a pas donné
 *   LayerPitchPeople.avatar(nom, métier) initiales + note (« je compose ») ou manette (« je crée un jeu »)
 *   LayerPitchPeople.ensure()            demande le nom à la personne connectée qui n'en a pas (se résout à la fermeture)
 *   LayerPitchPeople.form(élément)       les mêmes champs dans la page (réglages du compte)
 */
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function lang() {
    const q = new URLSearchParams(location.search).get('lang');
    let stored = null;
    try { stored = localStorage.getItem('layerpitch_lang'); } catch (e) { /* stockage indisponible */ }
    return (q || stored || 'fr') === 'en' ? 'en' : 'fr';
  }
  function tr(key, vars) {
    const I = window.LAYERPITCH_I18N || {};
    let s = ((I[lang()] || {}).people || {})[key] || ((I.fr || {}).people || {})[key] || key;
    if (vars) Object.keys(vars).forEach(k => { s = s.split('{' + k + '}').join(vars[k]); });
    return s;
  }
  // « Membre · 4821 » : nom provisoire donné par le serveur à qui n'a pas encore choisi le sien (migration 20261218150000) ;
  // le mot est traduit ici, les quatre chiffres restent ceux du serveur (stables pour une même personne).
  const PLACEHOLDER = /^Membre · (\d{4})$/;
  const label = name => { const m = PLACEHOLDER.exec(name || ''); return m ? tr('unnamedNum', { n: m[1] }) : (name || tr('unnamed')); };
  // Initiales : première lettre du premier et du dernier mot (« Jean-Marc Dupont » → JD, « Alexandre » → A).
  function initials(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length || PLACEHOLDER.test(String(name).trim())) return '?';
    const first = w => Array.from(w)[0] || '';
    return (first(words[0]) + (words.length > 1 ? first(words[words.length - 1]) : '')).toUpperCase();
  }
  function avatar(name, kind) {
    const icon = kind === 'composer' ? 'music' : kind === 'studio' ? 'gamepad-2' : '';
    const title = label(name) + (kind === 'composer' ? ' · ' + tr('roleComposer') : kind === 'studio' ? ' · ' + tr('roleStudio') : '');
    return `<span class="lp-av" title="${esc(title)}" aria-hidden="true">${esc(initials(name))}${icon ? `<span class="lp-av-kind"><i class="lp-i lp-i-${icon}"></i></span>` : ''}</span>`;
  }

  function injectStyle() {
    if (document.getElementById('lpPeopleStyle')) return;
    const st = document.createElement('style');
    st.id = 'lpPeopleStyle';
    st.textContent = `
      .lp-av { position: relative; display: inline-grid; place-items: center; flex: none; width: 24px; height: 24px; margin-right: 11px;
        border-radius: 50%; background: var(--accent-soft, #dbe9f6); color: var(--accent, #2f80c0); font-size: 10px; font-weight: 600; line-height: 1; vertical-align: middle; }
      .lp-av-kind { position: absolute; right: -4px; bottom: -3px; display: grid; place-items: center; width: 13px; height: 13px; border-radius: 50%;
        background: var(--surface, #fff); color: var(--accent, #2f80c0); font-size: 9px; }
      .lp-who-back { position: fixed; inset: 0; z-index: 9990; display: grid; place-items: center; padding: 16px; background: rgba(10, 14, 22, .55); }
      .lp-who-box { width: min(420px, 100%); max-height: 100%; overflow: auto; box-sizing: border-box; padding: 22px; border-radius: 12px;
        background: var(--surface, #fff); color: var(--text, #1d2026); border: 1px solid var(--border, #d8dce3); }
      .lp-who-box h2 { margin: 0 0 6px; font-size: 18px; }
      .lp-who p { margin: 0 0 14px; font-size: 13px; color: var(--text-dim, #5f636b); }
      .lp-who label { display: block; font-size: 13px; margin-bottom: 4px; }
      .lp-who input[type=text] { width: 100%; box-sizing: border-box; margin: 0 0 14px; padding: 9px 10px; font: inherit; border-radius: 6px;
        border: 1px solid var(--border, #d8dce3); background: var(--bg, #fff); color: inherit; }
      .lp-who fieldset { border: 0; margin: 0 0 14px; padding: 0; }
      .lp-who legend { padding: 0; margin-bottom: 4px; font-size: 13px; }
      .lp-who fieldset label { display: flex; gap: 8px; align-items: center; cursor: pointer; }
      .lp-who-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .lp-who-msg { font-size: 13px; color: var(--text-dim, #5f636b); }`;
    document.head.appendChild(st);
  }
  const rpc = (name, args) => window.LayerPitchSupabaseClient.getClient().rpc(name, args);

  // Champs communs à la fenêtre d'arrivée et aux réglages du compte. Un second clic sur une réponse la retire (facultative).
  function fill(box, me, onSaved, laterBtn) {
    box.classList.add('lp-who');
    box.innerHTML = `
      <form novalidate>
        <label for="lpWhoName">${esc(tr('nameLabel'))}</label>
        <input type="text" id="lpWhoName" maxlength="40" autocomplete="nickname" placeholder="${esc(tr('namePlaceholder'))}" value="${esc(me.name || '')}">
        <fieldset><legend>${esc(tr('roleLabel'))}</legend>
          ${[['composer', 'roleComposer', 'music'], ['studio', 'roleStudio', 'gamepad-2']].map(([v, k, i]) =>
            `<label><input type="radio" name="lpWhoRole" value="${v}"${me.role === v ? ' checked' : ''}><i class="lp-i lp-i-${i}" aria-hidden="true"></i> ${esc(tr(k))}</label>`).join('')}
        </fieldset>
        <div class="lp-who-actions"><button class="btn primary" type="submit">${esc(tr('save'))}</button>
          ${laterBtn ? `<button class="btn quiet" type="button" data-who-later>${esc(tr('later'))}</button>` : ''}
          <span class="lp-who-msg" role="status"></span></div>
      </form>`;
    let checked = box.querySelector('input[name=lpWhoRole]:checked');
    box.querySelectorAll('input[name=lpWhoRole]').forEach(r => r.addEventListener('click', () => {
      if (checked === r) { r.checked = false; checked = null; } else checked = r;
    }));
    box.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const input = box.querySelector('#lpWhoName'), msg = box.querySelector('.lp-who-msg'), btn = box.querySelector('[type=submit]');
      const name = input.value.trim();
      if (!name || name.includes('@')) { msg.textContent = tr(name ? 'errAt' : 'errMissing'); input.focus(); return; }
      btn.disabled = true; msg.textContent = '…';
      const role = (box.querySelector('input[name=lpWhoRole]:checked') || {}).value || null;
      const { data, error } = await rpc('set_my_identity', { p_name: name, p_role: role });
      btn.disabled = false;
      if (error) { msg.textContent = tr('errGeneric', { message: error.message }); return; }
      msg.textContent = tr('saved');
      // Nom proche de celui d'une personne avec qui tu partages un Projet : signalé, jamais refusé (pas d'unicité stricte).
      if (data && Array.isArray(data.similar) && data.similar.length) {
        const text = tr('similarNames', { names: data.similar.slice(0, 3).join(', ') });
        msg.textContent = text;
        if (window.LayerPitchNotify && window.LayerPitchNotify.info) window.LayerPitchNotify.info(text);
      }
      onSaved(data || { name, role });
    });
  }

  // Jamais en démonstration ni en tutoriel (bac à sable, hors compte).
  const sandbox = () => { const p = new URLSearchParams(location.search); return p.has('tuto') || p.has('demo'); };
  async function mine() {
    if (!window.LayerPitchAuth || !window.LayerPitchSupabaseClient) return null;
    const { session } = await window.LayerPitchAuth.getSession();
    if (!session) return null;
    const { data, error } = await rpc('get_my_identity');
    return error || !data ? null : data;
  }

  const LATER_KEY = 'lp_name_later';
  let asking = null;
  function ensure() {
    if (asking) return asking;
    asking = (async () => {
      try {
        if (sandbox()) return;
        let later = false; try { later = sessionStorage.getItem(LATER_KEY) === '1'; } catch (e) { /* stockage indisponible */ }
        if (later) return;
        const me = await mine();
        if (!me) { asking = null; return; } // pas connecté : on reposera la question après la connexion
        if (me.name) return;
        injectStyle();
        await new Promise(resolve => {
          const back = document.createElement('div');
          back.className = 'lp-who-back';
          back.innerHTML = `<div class="lp-who-box" role="dialog" aria-modal="true" aria-labelledby="lpWhoTitle"><div class="lp-who"><h2 id="lpWhoTitle">${esc(tr('dialogTitle'))}</h2><p>${esc(tr('dialogIntro'))}</p></div><div data-who-form></div></div>`;
          document.body.appendChild(back);
          const close = () => { back.remove(); resolve(); };
          const box = back.querySelector('[data-who-form]');
          fill(box, me, close, true);
          box.querySelector('[data-who-later]').addEventListener('click', () => {
            try { sessionStorage.setItem(LATER_KEY, '1'); } catch (e) { /* stockage indisponible */ }
            close();
            // Rappel doux (R3, 18/12) : rien ne bloque, mais on dit où le faire et ce que les autres voient en attendant.
            if (window.LayerPitchNotify && window.LayerPitchNotify.info) window.LayerPitchNotify.info(tr('laterHint'));
          });
          box.querySelector('#lpWhoName').focus();
        });
      } catch (e) { console.warn('nom affiché', e && e.message); }
    })();
    return asking;
  }
  async function form(el) {
    injectStyle();
    const me = await mine();
    if (me) fill(el, me, () => {}, false);
  }

  window.LayerPitchPeople = { label, initials, avatar, mine, ensure, form, tr };
  injectStyle();
  // Demande à l'arrivée sur les pages de l'outil. bienvenue.html pose les mêmes questions dans son propre écran.
  if (!document.currentScript || document.currentScript.dataset.ask !== 'no') {
    const go = () => ensure();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
    try { window.LayerPitchAuth.onAuthStateChange(ev => { if (ev === 'SIGNED_IN') setTimeout(go, 0); }); } catch (e) { /* page sans connexion */ }
  }
})();
