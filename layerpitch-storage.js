// LayerPitchStorage — page « Place utilisée » de Mon compte (plafond de stockage, 9/12).
// Liste les contenus du plus lourd au plus léger et renvoie vers l'endroit où les supprimer. Cette page ne supprime
// jamais rien elle-même : la suppression reste un geste volontaire, dans l'écran habituel, avec un avertissement avant
// d'y aller quand le contenu est sur une page publique ou déjà vendu. Données : my_storage_usage (serveur).
// Chargé par mon-compte.html, après layerpitch-shell.js.
(function () {
  const tr = (key, vars) => window.LayerPitchShell.tr(key, vars);
  const size = bytes => window.LayerPitchAuth.formatStorageSize(bytes);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const english = () => (document.documentElement.lang || 'fr').slice(0, 2) === 'en';
  const withLang = href => (english() ? href + (href.includes('?') ? '&' : '?') + 'lang=en' : href);

  // Où supprimer ce contenu (null : pas encore possible depuis l'interface).
  function placeFor(item, kind) {
    if (item.type === 'track') return 'layerpitch-backstage.html?tab=library';
    if (item.type === 'sfx') return 'layerpitch-backstage.html?tab=sfxLibrary';
    if (item.type === 'video') return kind === 'studio' ? 'studio.html?tab=video' : 'layerpitch-backstage.html?tab=videoLibrary';
    if (item.type === 'project') return 'projet.html?id=' + encodeURIComponent(item.id);
    return null;
  }

  function rowHtml(item, kind, max) {
    const typeLabel = tr('storage_type_' + item.type);
    const grouped = ['images', 'fonts', 'other_audio'].includes(item.type);
    const title = grouped ? typeLabel : (item.title || tr('storage_untitled'));
    const href = placeFor(item, kind);
    const badges = (item.onPublicPage ? `<span class="lp-st-badge">${esc(tr('storage_public'))}</span>` : '')
      + (item.sold ? `<span class="lp-st-badge lp-st-sold">${esc(tr('storage_sold'))}</span>` : '');
    const warn = [item.onPublicPage ? tr('storage_warnPublic', { title }) : '', item.sold ? tr('storage_warnSold', { title }) : ''].filter(Boolean).join('\n\n');
    const action = href
      ? `<a class="lp-st-go" href="${esc(withLang(href))}"${warn ? ` data-warn="${esc(warn)}"` : ''}>${esc(tr('storage_go'))}</a>`
      : `<span class="lp-st-none">${esc(tr('storage_noDelete'))}</span>`;
    return `<li class="lp-st-row">
      <div class="lp-st-name"><span class="lp-st-title">${esc(title)}</span>${grouped ? '' : `<span class="lp-st-type">${esc(typeLabel)}</span>`}${badges}</div>
      <div class="lp-st-size">${esc(size(item.bytes))}</div>
      <div class="lp-st-action">${action}</div>
      <span class="lp-st-bar" style="width:${max > 0 ? Math.max(1, Math.round(item.bytes / max * 100)) : 0}%"></span>
    </li>`;
  }

  function accountHtml(account, several) {
    const limit = account.limitBytes;
    const ratio = limit == null ? 0 : limit > 0 ? Math.min(1, account.usedBytes / limit) : 1;
    const items = account.items || [];
    const max = items.length ? items[0].bytes : 0;
    return `<div class="card lp-st">
      ${several ? `<h2>${esc(tr('storage_' + account.kind))}</h2>` : ''}
      <div class="lp-st-total">${esc(limit == null ? tr('storage_noLimit', { used: size(account.usedBytes) }) : tr('storage_ofLimit', { used: size(account.usedBytes), limit: size(limit) }))}</div>
      ${limit == null ? '' : `<div class="lp-st-meter${ratio >= 0.9 ? ' lp-st-high' : ''}"><i style="width:${Math.round(ratio * 100)}%"></i></div>`}
      <div class="lp-st-clean" data-kind="${esc(account.kind)}">
        <button type="button" class="btn btn-ghost lp-st-clean-btn">${esc(tr('storage_cleanCheck'))}</button>
        <div class="hint lp-st-clean-out">${esc(tr('storage_cleanHint'))}</div>
      </div>
      ${items.length ? `<ul class="lp-st-list">${items.map(i => rowHtml(i, account.kind, max)).join('')}</ul>` : `<div class="hint">${esc(tr('storage_empty'))}</div>`}
    </div>`;
  }

  const CSS = `
  .lp-st-total { font-size: 18px; font-weight: 600; margin-bottom: 8px; }
  .lp-st-meter { height: 6px; border-radius: 3px; background: var(--border, #e2e2e6); overflow: hidden; margin-bottom: 14px; }
  .lp-st-meter i { display: block; height: 100%; background: var(--accent, #2f80c0); }
  .lp-st-meter.lp-st-high i { background: #d0433a; }
  .lp-st-clean { margin: 0 0 12px; }
  .lp-st-clean-out { margin-top: 6px; }
  .lp-st-clean-out ul { margin: 6px 0; padding-left: 18px; font-size: 13px; }
  .lp-st-list { list-style: none; margin: 0; padding: 0; }
  .lp-st-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 12px; align-items: center; padding: 10px 0 8px; border-top: 1px solid var(--border, #e2e2e6); }
  .lp-st-name { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; min-width: 0; }
  .lp-st-title { overflow-wrap: anywhere; }
  .lp-st-type, .lp-st-none { font-size: 12px; color: var(--text-dim, #5f636b); }
  .lp-st-badge { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--accent, #2f80c0); color: var(--accent, #2f80c0); }
  .lp-st-badge.lp-st-sold { border-color: #b7791f; color: #b7791f; }
  .lp-st-size { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .lp-st-action { min-width: 100px; text-align: right; font-size: 13px; }
  .lp-st-bar { grid-column: 1 / -1; height: 2px; background: var(--accent, #2f80c0); opacity: .35; border-radius: 2px; }
  @media (max-width: 560px) { .lp-st-row { grid-template-columns: minmax(0, 1fr) auto; } .lp-st-action { grid-column: 1 / -1; text-align: left; } }`;

  function render(data) {
    if (!data || !data.visible) return `<div class="card"><div class="hint">${esc(tr('storage_empty'))}</div></div>`;
    const several = data.accounts.length > 1;
    return `<style>${CSS}</style>`
      + `<p class="hint">${esc(tr('storage_intro'))}${data.active ? '' : ' ' + esc(tr('storage_notActive'))}</p>`
      + (data.accounts.map(a => accountHtml(a, several)).join('') || `<div class="card"><div class="hint">${esc(tr('storage_empty'))}</div></div>`);
  }

  async function cardHtml() {
    const { data, error } = await window.LayerPitchSupabaseClient.getClient().rpc('my_storage_usage', { p_with_items: true });
    if (error) return `<div class="card"><div class="hint">${esc(error.message)}</div></div>`;
    return render(data);
  }

  const invoke = async body => {
    const { data, error } = await window.LayerPitchSupabaseClient.getClient().functions.invoke('clean-unused-files', { body });
    if (error) throw new Error(await window.LayerPitchAuth.describeFunctionError(error));
    if (data && data.error) throw new Error(data.error);
    return data;
  };

  // « Nettoyer les fichiers inutilisés » : d'abord la liste (rien n'est effacé), puis, sur confirmation, l'effacement.
  // Le serveur recalcule la liste au moment d'effacer : ce que montre l'écran n'est jamais envoyé comme ordre.
  function wireClean(root) {
    root.querySelectorAll('.lp-st-clean').forEach(box => {
      const btn = box.querySelector('.lp-st-clean-btn'), out = box.querySelector('.lp-st-clean-out');
      const kind = box.dataset.kind;
      const show = html => { out.innerHTML = html; };
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const found = await invoke({ action: 'list', kind });
          if (!found.count) { show(esc(tr('storage_cleanNone'))); return; }
          const rows = found.files.slice(0, 8).map(f => `<li>${esc(f.name)} — ${esc(size(f.bytes))}</li>`).join('');
          show(`${esc(tr('storage_cleanFound', { n: found.count, size: size(found.bytes) }))}<ul>${rows}</ul>${found.count > 8 ? esc(tr('storage_cleanMore', { n: found.count - 8 })) + '<br>' : ''}`
            + `<button type="button" class="btn btn-danger lp-st-clean-go">${esc(tr('storage_cleanGo'))}</button>`);
          out.querySelector('.lp-st-clean-go').addEventListener('click', async go => {
            if (!(await window.LayerPitchNotify.confirm(tr('storage_cleanConfirm', { n: found.count, size: size(found.bytes) }), { okLabel: tr('storage_cleanGo'), danger: true }))) return;
            go.target.disabled = true;
            try {
              const done = await invoke({ action: 'erase', kind });
              const html = await cardHtml();
              root.innerHTML = html; wire(root);
              const fresh = root.querySelector(`.lp-st-clean[data-kind="${kind}"] .lp-st-clean-out`);
              if (fresh) fresh.textContent = tr('storage_cleanDone', { n: done.erased, size: size(done.freed) }) + (done.failed ? ' ' + tr('storage_cleanFailed', { n: done.failed }) : '');
            } catch (e) { go.target.disabled = false; show(esc(e.message)); }
          });
        } catch (e) { show(esc(e.message)); } finally { btn.disabled = false; }
      });
    });
  }

  function wire(root) {
    wireClean(root);
    root.querySelectorAll('a.lp-st-go[data-warn]').forEach(a => a.addEventListener('click', async e => {
      e.preventDefault();
      if (await window.LayerPitchNotify.confirm(a.dataset.warn, { okLabel: tr('storage_warnGo'), danger: true })) location.href = a.href;
    }));
  }

  window.LayerPitchStorage = { cardHtml, wire, render };
})();
