// projet-jeu.js — LayerPitch, onglet « Jeu » d'un Projet (27/12, étape 1).
// Le jeu envoie des faits à l'adresse de la fonction game-signal ; cette page les reçoit sur le canal privé du Projet et joue le
// son de la ligne correspondante. Droits et données : migration 20261227020000 (get/save/delete_project_game*).
//   window.LayerPitchProjetJeu.createConductor(env) : ce qui se joue pour chaque message -- AUCUNE dépendance au navigateur, testé
//     env : { voiceFactory(ref) -> Promise<voice|null>, schedule(fn, sec) -> annule() }  (voix : voir projet-carte-audio.js)
//   .mount(host, env) / .signal(payload) / .stop() : l'onglet lui-même.
(function () {
  const FADE = 1;

  // Règles (18/12) : la dernière musique demandée gagne ; la redemander pendant qu'elle joue est ignoré ; un Sfx ou un stinger
  // ne coupe jamais la musique ; une valeur d'intensité reste retenue pour la musique suivante.
  function createConductor(env) {
    let music = null, musicKey = null, playingKey = null, pending = false, token = 0, stopCount = 0, intensity = null;
    const shots = new Set(), stops = new Map(); // voix d'un morceau réutilisée : annuler l'arrêt différé avant de la relancer
    const safe = fn => { try { return fn(); } catch (e) { return undefined; } };
    const cancelStop = v => { const c = stops.get(v); if (c) { c(); stops.delete(v); } };
    const fadeOut = v => {
      cancelStop(v); safe(() => v.setLevel(0, FADE));
      stops.set(v, env.schedule(() => { stops.delete(v); safe(() => v.stop()); }, FADE + 0.05));
    };
    const applyIntensity = () => {
      if (!music || intensity == null || !music.layerCount) return false;
      const n = safe(() => music.layerCount()) || 0;
      if (n < 2) return false;
      safe(() => music.setIntensity(Math.round(intensity * (n - 1))));
      return true;
    };
    async function playMusic(assetId) {
      if (musicKey === assetId) {
        // Encore en chargement, ou en train de jouer : ignoré.
        if (pending || (music && safe(() => music.isPlaying()))) return 'ignored';
      }
      musicKey = assetId;
      pending = true;
      const my = ++token;
      const next = await env.voiceFactory({ kind: 'asset', id: assetId });
      if (my !== token) return 'replaced';
      // L'ancienne musique continue tant que la nouvelle n'est pas chargée (2 minutes au plus).
      for (let waited = 0; next && next.isReady && !safe(() => next.isReady()) && waited < 1200; waited++) {
        await new Promise(done => env.schedule(done, 0.1));
        if (my !== token) return 'replaced';
      }
      pending = false;
      if (!next || (next.isReady && !safe(() => next.isReady()))) { musicKey = music ? playingKey : null; return 'nosound'; }
      playingKey = assetId;
      const old = music;
      music = next;
      cancelStop(next);
      if (old && old !== next) { fadeOut(old); next.start(0); next.setLevel(1, FADE); } else next.start(1);
      applyIntensity();
      return 'played';
    }
    return {
      // line : { command, assetId, params } ; value : nombre ou null. Rend ce qui s'est passé.
      async handle(line, value) {
        if (!line) return 'unknown';
        if (line.command === 'play') return line.assetId ? playMusic(line.assetId) : 'nosound';
        if (line.command === 'stop') {
          token++; musicKey = null; pending = false;
          if (!music) return 'nomusic';
          fadeOut(music); music = null;
          return 'stopped';
        }
        if (line.command === 'sfx') {
          const gen = stopCount;
          const v = line.assetId ? await env.voiceFactory({ kind: 'asset', id: line.assetId, oneShot: true }) : null;
          if (gen !== stopCount) return 'off'; // écoute arrêtée pendant le chargement
          if (!v) return 'nosound';
          shots.forEach(s => { if (!safe(() => s.isPlaying())) shots.delete(s); });
          shots.add(v); v.start(1);
          return 'played';
        }
        if (line.command === 'intensity') {
          if (value == null || !Number.isFinite(+value)) return 'novalue';
          intensity = Math.max(0, Math.min(1, +value));
          return applyIntensity() ? 'intensity' : 'stored';
        }
        if (line.command === 'part') {
          if (!music) return 'nomusic';
          const i = Math.max(0, Math.round(+((line.params || {}).index) || 0));
          if (music.sequenceCount && safe(() => music.sequenceCount()) > 1) return safe(() => music.goToSequence(i)) ? 'part' : 'nopart';
          if (music.layerCount && i < (safe(() => music.layerCount()) || 0)) { safe(() => music.setIntensity(i)); return 'part'; }
          return 'nopart';
        }
        return 'unknown';
      },
      stopAll() {
        token++; stopCount++; musicKey = null; pending = false; intensity = null;
        stops.forEach(c => c()); stops.forEach((c, v) => safe(() => v.stop())); stops.clear();
        if (music) safe(() => music.stop());
        shots.forEach(v => safe(() => v.stop())); shots.clear();
        music = null;
      },
    };
  }

  const TEXT = {
    fr: {
      title: 'Jeu', intro: 'Le jeu envoie ce qui se passe, LayerPitch joue le son correspondant.',
      address: 'Adresse du jeu', addressLabel: 'Adresse', noKey: 'Aucune clé : le jeu ne peut rien envoyer.', keyHint: 'Clé active, terminée par {hint}.',
      createKey: 'Créer une clé', newKey: 'Nouvelle clé', revokeKey: 'Couper l’accès', keyAdmin: 'Seul un administrateur du Projet gère la clé.',
      keyDead: 'Cette clé ne fonctionne plus : la personne qui l’a créée n’administre plus ce Projet.',
      keyOnce: 'Copie cette clé maintenant : elle ne sera plus jamais affichée.', example: 'Exemple à donner au développeur', copy: 'Copier', copied: 'Copié.',
      confirmNewKey: 'Créer une nouvelle clé ? L’ancienne cessera aussitôt de fonctionner.', confirmRevoke: 'Couper l’accès ? Le jeu ne pourra plus rien envoyer.',
      listen: 'Activer l’écoute', listenStop: 'Arrêter l’écoute', listenOn: 'À l’écoute : garde cet onglet ouvert.', listenOff: 'L’écoute est coupée : les messages sont notés, rien ne joue.',
      lines: 'Lignes', noLines: 'Aucune ligne pour l’instant.', message: 'Message', messageHint: 'echec_au_roi', name: 'Nom', kind: 'Type', gesture: 'Geste', sound: 'Son',
      kind_action: 'Action', kind_value: 'Valeur', kind_stinger: 'Stinger',
      cmd_play: 'Lancer une musique', cmd_stop: 'Arrêter la musique', cmd_part: 'Changer de partie', cmd_sfx: 'Jouer un Sfx', cmd_intensity: 'Régler l’intensité',
      partNumber: 'Numéro de la partie', choose: 'Choisir un son du Projet', noSound: 'Ajoute d’abord un morceau ou un audio au Projet.', missing: 'son retiré du Projet',
      add: 'Ajouter la ligne', save: 'Enregistrer', cancel: 'Annuler', edit: 'Modifier', del: 'Supprimer', confirmDel: 'Supprimer la ligne « {name} » ?',
      simulate: 'Simuler', journal: 'Journal', noJournal: 'Rien reçu pour l’instant.', fromGame: 'jeu', fromSim: 'simulé', unknown: 'aucune ligne', loadError: 'Erreur : {message}',
    },
    en: {
      title: 'Game', intro: 'The game sends what happens, LayerPitch plays the matching sound.',
      address: 'Game address', addressLabel: 'Address', noKey: 'No key: the game cannot send anything.', keyHint: 'Active key, ending in {hint}.',
      createKey: 'Create a key', newKey: 'New key', revokeKey: 'Cut access', keyAdmin: 'Only a Project admin manages the key.',
      keyDead: 'This key no longer works: the person who created it no longer administers this Project.',
      keyOnce: 'Copy this key now: it will never be shown again.', example: 'Example to give the developer', copy: 'Copy', copied: 'Copied.',
      confirmNewKey: 'Create a new key? The old one stops working at once.', confirmRevoke: 'Cut access? The game will not be able to send anything.',
      listen: 'Start listening', listenStop: 'Stop listening', listenOn: 'Listening: keep this tab open.', listenOff: 'Not listening: messages are logged, nothing plays.',
      lines: 'Lines', noLines: 'No line yet.', message: 'Message', messageHint: 'king_in_check', name: 'Name', kind: 'Type', gesture: 'Action', sound: 'Sound',
      kind_action: 'Action', kind_value: 'Value', kind_stinger: 'Stinger',
      cmd_play: 'Start a music', cmd_stop: 'Stop the music', cmd_part: 'Change part', cmd_sfx: 'Play an Sfx', cmd_intensity: 'Set intensity',
      partNumber: 'Part number', choose: 'Choose a sound from the Project', noSound: 'Add a track or an audio file to the Project first.', missing: 'sound removed from the Project',
      add: 'Add line', save: 'Save', cancel: 'Cancel', edit: 'Edit', del: 'Delete', confirmDel: 'Delete the line “{name}”?',
      simulate: 'Simulate', journal: 'Log', noJournal: 'Nothing received yet.', fromGame: 'game', fromSim: 'simulated', unknown: 'no line', loadError: 'Error: {message}',
    },
  };
  const COMMANDS = { action: ['play', 'stop', 'part', 'sfx'], value: ['intensity'], stinger: ['sfx'] };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let cur = null; // { host, env, data, conductor, listening, editing, newKey }
  const t = (key, vars) => {
    let s = TEXT[cur && cur.env.lang === 'en' ? 'en' : 'fr'][key] || key;
    Object.keys(vars || {}).forEach(k => { s = s.replace('{' + k + '}', vars[k]); });
    return s;
  };
  const fail = r => { if (r && r.error) { cur.env.notify.error(t('loadError', { message: r.error })); return true; } return false; };
  const lineOf = message => cur.data.lines.find(l => l.message === message);

  async function reload() {
    const me = cur;
    const r = await me.env.rpc('get_project_game', { p_project_id: me.env.projectId });
    if (cur !== me || fail(r)) return false;
    me.data = r.data;
    return true;
  }

  function stop() {
    if (!cur) return;
    cur.listening = false;
    if (cur.conductor) cur.conductor.stopAll();
  }

  async function mount(host, env) {
    if (!cur || cur.env.projectId !== env.projectId) cur = { listening: false, conductor: null, editing: null, newKey: null, data: null };
    cur.host = host; cur.env = env;
    if (!(await reload())) return;
    draw();
  }

  async function startListening() {
    const audio = cur.env.audioEnv();
    if (!audio) return;
    if (!cur.conductor) cur.conductor = createConductor({
      voiceFactory: audio.voiceFactory,
      schedule: (fn, sec) => { const id = setTimeout(fn, sec * 1000); return () => clearTimeout(id); },
    });
    cur.listening = true;
    await audio.resume(); // le clic autorise le son dans ce navigateur
    drawListen();
    // Chargement d'avance des sons des lignes : sans cela le premier message attend le décodage.
    cur.data.lines.forEach(l => { if (l.assetId && audio.preload) audio.preload({ kind: 'asset', id: l.assetId, oneShot: l.command === 'sfx' }); });
  }

  function play(message, value) {
    if (cur && cur.listening && cur.conductor) return cur.conductor.handle(lineOf(message), value);
    return Promise.resolve('off');
  }

  // Comme log_game_signal en base : répétition dans les 5 s = un compteur ; 200 entrées au plus.
  function addToJournal(message, value) {
    const list = cur.data.journal, top = list[0], now = Date.now();
    if (top && top.message === message && top.value === value && top.source === 'game' && now - new Date(top.at).getTime() < 5000) { top.count++; top.at = new Date(now).toISOString(); }
    else list.unshift({ message, value, source: 'game', count: 1, at: new Date(now).toISOString() });
    if (list.length > 200) list.length = 200;
  }

  // Message venu du jeu (canal privé du Projet). Aucun appel à la base : l'onglet relit tout quand on l'ouvre.
  function signal(payload) {
    if (!cur || !cur.data || !payload || typeof payload.message !== 'string') return;
    const value = typeof payload.value === 'number' ? payload.value : null;
    play(payload.message, value);
    addToJournal(payload.message, value);
    if (cur.host.isConnected && !cur.drawing) cur.drawing = setTimeout(() => { cur.drawing = null; drawJournal(); }, 250);
  }

  async function simulate(line, value) {
    // Un clic sur « Simuler » vaut activation de l'écoute : on veut entendre.
    if (!cur.listening) await startListening();
    play(line.message, value);
    const r = await cur.env.rpc('simulate_game_signal', { p_project_id: cur.env.projectId, p_message: line.message, p_value: value });
    if (!fail(r) && await reload()) drawJournal();
  }

  // ---------------------------------------------------------------- Dessin
  const part = id => cur.host.querySelector('#' + id);

  function draw() {
    cur.host.innerHTML = `<div class="card"><h2>${esc(t('title'))}</h2><p class="hint">${esc(t('intro'))}</p><div id="gmListen"></div></div>
      <div class="card"><h2>${esc(t('lines'))}</h2><div id="gmForm"></div><div id="gmLines"></div></div>
      <div class="card"><h2>${esc(t('journal'))}</h2><div id="gmJournal"></div></div>
      <div class="card"><h2>${esc(t('address'))}</h2><div id="gmKey"></div></div>`;
    drawListen(); drawForm(); drawLines(); drawJournal(); drawKey();
  }

  function drawListen() {
    const box = part('gmListen'); if (!box) return;
    box.innerHTML = `<button class="btn ${cur.listening ? '' : 'primary'}" type="button" id="gmListenBtn">${esc(t(cur.listening ? 'listenStop' : 'listen'))}</button>
      <span class="hint">${esc(t(cur.listening ? 'listenOn' : 'listenOff'))}</span>`;
    part('gmListenBtn').onclick = () => { if (cur.listening) { stop(); drawListen(); } else startListening(); };
  }

  const soundsFor = command => cur.env.assets().filter(a => !a.retired).filter(a => command === 'sfx' ? a.kind === 'audio' : a.kind === 'track' || a.kind === 'audio');

  function drawForm() {
    const box = part('gmForm'); if (!box) return;
    const e = cur.editing || { kind: 'action', command: 'play', message: '', label: '', assetId: '', params: {} };
    const opt = (v, label, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(label)}</option>`;
    box.innerHTML = `<form class="gm-form" id="gmLineForm">
      <label>${esc(t('message'))}<input name="message" required maxlength="60" pattern="[a-z0-9_]+" placeholder="${esc(t('messageHint'))}" value="${esc(e.message)}"></label>
      <label>${esc(t('name'))}<input name="label" maxlength="120" value="${esc(e.label)}"></label>
      <label>${esc(t('kind'))}<select name="kind">${Object.keys(COMMANDS).map(k => opt(k, t('kind_' + k), e.kind)).join('')}</select></label>
      <label>${esc(t('gesture'))}<select name="command"></select></label>
      <label data-row="sound">${esc(t('sound'))}<select name="assetId"></select></label>
      <label data-row="part">${esc(t('partNumber'))}<input name="index" type="number" min="1" max="100" value="${((e.params || {}).index || 0) + 1}"></label>
      <p class="hint" data-row="nosound">${esc(t('noSound'))}</p>
      <div class="bar"><button class="btn primary" type="submit">${esc(t(cur.editing ? 'save' : 'add'))}</button>
      ${cur.editing ? `<button class="btn" type="button" id="gmCancel">${esc(t('cancel'))}</button>` : ''}</div></form>`;
    const f = part('gmLineForm');
    const sync = () => {
      const list = COMMANDS[f.elements.kind.value];
      const command = list.includes(f.elements.command.value) ? f.elements.command.value : (list.includes(e.command) ? e.command : list[0]);
      f.elements.command.innerHTML = list.map(c => opt(c, t('cmd_' + c), command)).join('');
      const needsSound = command === 'play' || command === 'sfx';
      const sounds = needsSound ? soundsFor(command) : [];
      const chosen = f.elements.assetId.value || e.assetId;
      f.elements.assetId.innerHTML = opt('', t('choose'), chosen) + sounds.map(a => opt(a.id, a.title, chosen)).join('');
      f.querySelector('[data-row="sound"]').hidden = !needsSound;
      f.querySelector('[data-row="part"]').hidden = command !== 'part';
      f.querySelector('[data-row="nosound"]').hidden = !(needsSound && !sounds.length);
      f.elements.assetId.required = needsSound;
    };
    f.elements.kind.onchange = sync; f.elements.command.onchange = sync; sync();
    if (cur.editing) part('gmCancel').onclick = () => { cur.editing = null; drawForm(); };
    f.onsubmit = async ev => {
      ev.preventDefault();
      const r = await cur.env.rpc('save_project_game_line', { p_project_id: cur.env.projectId, p: {
        id: cur.editing ? cur.editing.id : null, message: f.elements.message.value, label: f.elements.label.value, kind: f.elements.kind.value, command: f.elements.command.value,
        assetId: f.elements.assetId.value || null, params: { index: Math.max(0, (parseInt(f.elements.index.value, 10) || 1) - 1) } } });
      if (fail(r)) return;
      cur.editing = null;
      if (await reload()) { drawForm(); drawLines(); drawJournal(); }
    };
  }

  function drawLines() {
    const box = part('gmLines'); if (!box) return;
    const lines = cur.data.lines;
    if (!lines.length) { box.innerHTML = `<p class="hint">${esc(t('noLines'))}</p>`; return; }
    const titles = new Map(cur.env.assets().map(a => [a.id, a.title]));
    const what = l => t('cmd_' + l.command) + (l.command === 'play' || l.command === 'sfx' ? ' : ' + (titles.get(l.assetId) || t('missing')) : l.command === 'part' ? ' ' + (((l.params || {}).index || 0) + 1) : '');
    box.innerHTML = lines.map(l => `<div class="gm-line" data-id="${esc(l.id)}">
      <div class="gm-what"><b>${esc(l.label || l.message)}</b> <code>${esc(l.message)}</code><div class="meta">${esc(t('kind_' + l.kind))} · ${esc(what(l))}</div></div>
      <div class="bar">${l.kind === 'value' ? `<input type="range" min="0" max="1" step="0.01" value="0.5" data-value aria-label="${esc(l.label || l.message)}">` : ''}
      <button class="btn" type="button" data-sim>${esc(t('simulate'))}</button>
      <button class="btn" type="button" data-edit>${esc(t('edit'))}</button>
      <button class="btn danger" type="button" data-del>${esc(t('del'))}</button></div></div>`).join('');
    box.querySelectorAll('.gm-line').forEach(row => {
      const line = lines.find(l => l.id === row.dataset.id), range = row.querySelector('[data-value]');
      const value = () => (range ? Number(range.value) : null);
      row.querySelector('[data-sim]').onclick = () => simulate(line, value());
      if (range) range.onchange = () => simulate(line, value());
      row.querySelector('[data-edit]').onclick = () => { cur.editing = line; drawForm(); part('gmForm').scrollIntoView({ block: 'nearest' }); };
      row.querySelector('[data-del]').onclick = async () => {
        if (!(await cur.env.notify.confirm(t('confirmDel', { name: line.label || line.message }), { danger: true, okLabel: t('del') }))) return;
        if (fail(await cur.env.rpc('delete_project_game_line', { p_line_id: line.id }))) return;
        if (cur.editing && cur.editing.id === line.id) cur.editing = null;
        if (await reload()) { drawForm(); drawLines(); }
      };
    });
  }

  function drawJournal() {
    const box = part('gmJournal'); if (!box) return;
    const rows = cur.data.journal;
    if (!rows.length) { box.innerHTML = `<p class="hint">${esc(t('noJournal'))}</p>`; return; }
    const locale = cur.env.lang === 'en' ? 'en-GB' : 'fr-FR';
    box.innerHTML = `<div class="gm-journal">${rows.map(j => `<div class="meta">${esc(new Date(j.at).toLocaleTimeString(locale))} · <code>${esc(j.message)}</code>${j.value == null ? '' : ' = ' + esc(Math.round(j.value * 1000) / 1000)}${j.count > 1 ? ' × ' + esc(j.count) : ''} · ${esc(t(j.source === 'game' ? 'fromGame' : 'fromSim'))}${lineOf(j.message) ? '' : ' · <b>' + esc(t('unknown')) + '</b>'}</div>`).join('')}</div>`;
  }

  const example = key => `fetch('${cur.env.endpoint}', {\n  method: 'POST',\n  body: JSON.stringify({ key: '${key}', message: '${(cur.data.lines[0] || {}).message || t('messageHint')}' })\n});`;

  function drawKey() {
    const box = part('gmKey'); if (!box) return;
    const key = cur.data.key, admin = cur.data.canManageKey;
    box.innerHTML = `<p class="meta">${esc(t('addressLabel'))} : <code>${esc(cur.env.endpoint)}</code></p>
      <p class="hint">${esc(key ? t('keyHint', { hint: key.hint }) : t('noKey'))}</p>
      ${key && key.active === false ? `<p><b>${esc(t('keyDead'))}</b></p>` : ''}
      ${cur.newKey ? `<p><b>${esc(t('keyOnce'))}</b></p><pre class="gm-code">${esc(cur.newKey)}</pre><button class="btn" type="button" data-copy="key">${esc(t('copy'))}</button>` : ''}
      <p class="meta">${esc(t('example'))}</p><pre class="gm-code">${esc(example(cur.newKey || 'lpg_…'))}</pre><button class="btn" type="button" data-copy="example">${esc(t('copy'))}</button>
      <div class="bar">${admin ? `<button class="btn" type="button" id="gmNewKey">${esc(t(key ? 'newKey' : 'createKey'))}</button>${key ? `<button class="btn danger" type="button" id="gmRevoke">${esc(t('revokeKey'))}</button>` : ''}` : `<span class="hint">${esc(t('keyAdmin'))}</span>`}</div>`;
    box.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy === 'key' ? cur.newKey : example(cur.newKey || 'lpg_…')); cur.env.notify.success(t('copied')); } catch (e) { /* presse-papiers refusé : le texte reste sélectionnable */ }
    });
    if (part('gmNewKey')) part('gmNewKey').onclick = async () => {
      if (key && !(await cur.env.notify.confirm(t('confirmNewKey'), { danger: true }))) return;
      const r = await cur.env.rpc('create_project_game_key', { p_project_id: cur.env.projectId });
      if (fail(r)) return;
      cur.newKey = r.data;
      if (await reload()) drawKey();
    };
    if (part('gmRevoke')) part('gmRevoke').onclick = async () => {
      if (!(await cur.env.notify.confirm(t('confirmRevoke'), { danger: true }))) return;
      if (fail(await cur.env.rpc('revoke_project_game_key', { p_project_id: cur.env.projectId }))) return;
      cur.newKey = null;
      if (await reload()) drawKey();
    };
  }

  window.LayerPitchProjetJeu = { createConductor, mount, signal, stop };
})();
