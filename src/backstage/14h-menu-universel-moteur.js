/* ---------------- Menu universel : le moteur (ne dépend de rien du Backstage, voir 15a pour le branchement) ---------------- */
// Menu universel (03/12) : recherche par nom, dossiers repliables, tri alphabétique ou dernière modification.
// Le même panneau sert à deux choses :
//   - LayerPitchPicker.attach(host, input, opts) : champ « Ajouter… » (voir buildAddPicker) ;
//   - <select data-lp-picker="genre"> : le <select> reste là (valeur et événement « change » inchangés), un bouton le remplace
//     à l'écran. Rien d'autre à écrire pour qu'une nouvelle liste ait la même logique.
// La page fournit LayerPitchPicker.config = { tr(clé), folders(genre), info(genre, id) -> { folderId, modified } }.
(function () {
  const P = window.LayerPitchPicker = { config: null, enabled: false };
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tr = k => P.config.tr(k);
  const collapsed = new Set(); // "genre:dossier", le temps de la visite

  const getSort = kind => { try { return localStorage.getItem('lp_menu_sort_' + kind) || ''; } catch (e) { return ''; } };
  const setSort = (kind, v) => { try { localStorage.setItem('lp_menu_sort_' + kind, v); } catch (e) { /* préférence perdue, sans gravité */ } };

  // Élément jamais enregistré (pas de date) : le plus récent.
  const when = it => { const t = Date.parse(it.modified || ''); return isNaN(t) ? Number.MAX_SAFE_INTEGER : t; };
  const byName = (a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });

  // items : [{ id, title, folderId, modified }] ; rend [{ id, label, items }], hors dossier en dernier (en premier si pinRoot).
  P.groups = function (items, folders, query, sort, pinRoot) {
    const q = norm(query);
    const known = new Set(folders.map(f => f.id));
    const order = list => sort === 'az' ? list.slice().sort((a, b) => byName(a.title, b.title))
      : sort === 'recent' ? list.slice().sort((a, b) => when(b) - when(a)) : list;
    const make = (id, label, list) => {
      const hit = q && norm(label).includes(q);
      return { id, label, items: order(list.filter(it => !q || hit || norm(it.title).includes(q))) };
    };
    let out = folders.map(f => make(f.id, f.label || tr('untitledFallback'), items.filter(it => it.folderId === f.id))).filter(g => g.items.length);
    if (sort === 'az') out.sort((a, b) => byName(a.label, b.label));
    if (sort === 'recent') out.sort((a, b) => Math.max(...b.items.map(when)) - Math.max(...a.items.map(when)));
    const root = make('', folders.length && !pinRoot ? tr('addPickerNoFolder') : '', items.filter(it => !it.folderId || !known.has(it.folderId)));
    if (root.items.length) out = pinRoot ? [root, ...out] : [...out, root];
    return out;
  };

  // Liste + cases de tri dans `panel`. opts : kind, items(), folders(), query(), onPick(id), selected(), pinRoot.
  function list(panel, opts) {
    let visible = [], active = 0;
    panel.innerHTML = (P.enabled ? `<div class="add-picker-sort">
      <label><input type="checkbox" data-sort="az">${esc(tr('menuSortAz'))}</label>
      <label><input type="checkbox" data-sort="recent">${esc(tr('menuSortRecent'))}</label></div>` : '') + '<div class="add-picker-list"></div>';
    const box = panel.querySelector('.add-picker-list');
    function highlight() {
      const rows = box.querySelectorAll('.add-picker-item');
      rows.forEach((el, i) => el.classList.toggle('active', i === active));
      if (rows[active] && rows[active].scrollIntoView) rows[active].scrollIntoView({ block: 'nearest' });
    }
    function draw() {
      const sort = P.enabled ? getSort(opts.kind) : '';
      panel.querySelectorAll('[data-sort]').forEach(c => { c.checked = c.dataset.sort === sort; });
      const query = opts.query();
      const groups = P.groups(opts.items(), opts.folders(), query, sort, opts.pinRoot);
      const selected = opts.selected ? opts.selected() : null;
      visible = [];
      box.innerHTML = groups.length ? groups.map(g => {
        const key = opts.kind + ':' + g.id;
        const open = !!norm(query) || !g.label || !collapsed.has(key);
        const head = g.label ? `<div class="add-picker-folder" data-folder-key="${esc(key)}">${P.enabled ? (open ? '▾ ' : '▸ ') : ''}📁 ${esc(g.label)}</div>` : '';
        return head + (open ? g.items.map(it => {
          visible.push(it.id);
          return `<div class="add-picker-item${g.label ? ' in-folder' : ''}${it.id === selected ? ' selected' : ''}" data-pick-id="${esc(it.id)}">${esc(it.title) || esc(tr('untitledFallback'))}</div>`;
        }).join('') : '');
      }).join('') : `<div class="add-picker-empty">${esc(tr('addPickerNoMatch'))}</div>`;
      active = Math.max(0, Math.min(active, visible.length - 1));
      highlight();
    }
    // mousedown (et non click) : sinon la perte de focus du champ ferme la liste avant que le clic n'arrive.
    panel.addEventListener('mousedown', e => {
      e.preventDefault();
      const row = e.target.closest('[data-pick-id]');
      if (row) return opts.onPick(row.dataset.pickId);
      const head = e.target.closest('[data-folder-key]');
      if (head && P.enabled) { const k = head.dataset.folderKey; if (!collapsed.delete(k)) collapsed.add(k); draw(); }
    });
    // Les cases : on gère le clic sur le libellé entier ; les deux s'excluent.
    panel.addEventListener('click', e => {
      const label = e.target.closest('.add-picker-sort label');
      if (!label) return;
      e.preventDefault();
      const key = label.querySelector('[data-sort]').dataset.sort;
      setSort(opts.kind, getSort(opts.kind) === key ? '' : key);
      setTimeout(draw, 0); // après que le navigateur a annulé la coche
    });
    return {
      draw,
      reset() { active = 0; draw(); },
      key(e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, visible.length - 1); highlight(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); highlight(); }
        else if (e.key === 'Enter') { e.preventDefault(); if (visible[active] != null) opts.onPick(visible[active]); }
      }
    };
  }

  P.attach = function (panel, input, opts) {
    let view = null;
    const close = () => { panel.hidden = true; };
    const open = () => {
      if (!panel.hidden) return;
      panel.hidden = false;
      view = list(panel, Object.assign({}, opts, { query: () => input.value, onPick: id => { close(); input.value = ''; opts.onPick(id); } }));
      view.reset();
    };
    input.addEventListener('focus', open);
    input.addEventListener('click', open);
    input.addEventListener('input', () => { open(); view.reset(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { if (!panel.hidden) { e.preventDefault(); e.stopPropagation(); close(); } return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') open();
      if (!panel.hidden) view.key(e);
    });
    input.addEventListener('blur', close);
  };

  // ---- Remplacement d'un <select data-lp-picker> ----
  let closeCurrent = null;
  function enhance(sel) {
    if (sel.lpPicker) return;
    const kind = sel.dataset.lpPicker;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lp-pick-btn';
    if (sel.id) btn.id = sel.id + 'Button';
    sel.after(btn);
    sel.style.display = 'none';
    const sync = () => {
      const o = sel.options[sel.selectedIndex];
      const text = o ? o.textContent.trim() : '';
      if (btn.textContent !== text) btn.textContent = text;
      btn.disabled = sel.disabled;
    };
    // Une valeur posée par le code ne déclenche ni « change » ni mutation : on suit l'affectation.
    const proto = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value');
    Object.defineProperty(sel, 'value', { configurable: true, get() { return proto.get.call(sel); }, set(v) { proto.set.call(sel, v); sync(); } });
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true, characterData: true });
    sel.addEventListener('change', sync);
    btn.addEventListener('click', () => openSelect(sel, btn, kind));
    sel.lpPicker = btn;
    sync();
  }

  function openSelect(sel, btn, kind) {
    if (closeCurrent) closeCurrent();
    const pop = document.createElement('div');
    pop.className = 'add-picker-panel lp-pick-pop';
    const input = document.createElement('input');
    input.type = 'search'; input.className = 'lp-pick-search'; input.autocomplete = 'off';
    input.placeholder = tr('menuSearch');
    const inner = document.createElement('div');
    pop.append(input, inner);
    // L'option vide (« — Choisir — ») reste en tête, quel que soit le tri.
    const options = () => Array.from(sel.options);
    const items = () => options().map(o => {
      const info = P.config.info(kind, o.value) || {};
      return { id: o.value, title: o.textContent.trim(), folderId: o.value ? info.folderId : null, modified: o.value ? info.modified : null };
    });
    const close = () => {
      pop.remove(); closeCurrent = null;
      document.removeEventListener('mousedown', outside, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
    };
    const outside = e => { if (!pop.contains(e.target) && e.target !== btn) close(); };
    const onScroll = e => { if (!pop.contains(e.target)) close(); };
    const current = items().find(i => i.id === sel.value);
    if (current && current.folderId) collapsed.delete(kind + ':' + current.folderId);
    const view = list(inner, {
      kind, items: () => items().filter(i => i.id), folders: () => P.config.folders(kind), query: () => input.value, selected: () => sel.value,
      onPick: id => {
        close(); btn.focus();
        if (sel.value === id) return;
        sel.value = id;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    const empty = options().find(o => !o.value);
    if (empty) {
      const row = document.createElement('div');
      row.className = 'add-picker-item'; row.textContent = empty.textContent.trim();
      row.addEventListener('mousedown', e => { e.preventDefault(); close(); if (sel.value) { sel.value = ''; sel.dispatchEvent(new Event('change', { bubbles: true })); } });
      inner.insertBefore(row, inner.querySelector('.add-picker-list'));
    }
    input.addEventListener('input', () => view.reset());
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); return; }
      view.key(e);
    });
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect();
    const width = Math.max(r.width, 300);
    pop.style.width = width + 'px';
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + 'px';
    const below = window.innerHeight - r.bottom - 12;
    if (below < 260 && r.top > below) { pop.style.bottom = (window.innerHeight - r.top + 4) + 'px'; pop.style.maxHeight = Math.min(420, r.top - 12) + 'px'; }
    else { pop.style.top = (r.bottom + 4) + 'px'; pop.style.maxHeight = Math.max(160, Math.min(420, below)) + 'px'; }
    view.reset();
    document.addEventListener('mousedown', outside, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    closeCurrent = close;
    input.focus();
  }

  // Appelé par la page quand le feu vert est ouvert : toutes les listes marquées, présentes ou à venir, sont remplacées.
  P.enable = function () {
    if (P.enabled) return;
    P.enabled = true;
    const scan = () => document.querySelectorAll('select[data-lp-picker]').forEach(enhance);
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  };
})();
