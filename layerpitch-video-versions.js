// layerpitch-video-versions.js — LayerPitch, versions vidéo dans les lecteurs publics (21/10, décidé par Jules-Antoine).
//
// Une vidéo issue d'un montage (outil de capture des packs) peut exister en plusieurs versions : la musique d'origine, puis des versions
// vidéo (autre musique, même scène). Là où l'auteur l'a placée (bloc vidéo d'un AdReel, puis espace Projet), le spectateur :
//   - choisit la version dans un menu sous le lecteur ; la vidéo reprend AU MÊME INSTANT (comparer deux musiques sur la même scène) ;
//   - voit une ÉTIQUETTE sur la vidéo qui dit ce qui joue (couche, boucle, section, stinger) ; elle suit la version choisie.
// Tout est lu en direct (get_public_video_montage, migration 20261021020000) : une version retouchée et réexportée dans l'outil de
// Versioning apparaît partout sans republier. Sans réseau ou sans montage, la vidéo d'origine reste simplement affichée, sans menu.
(function () {
  // Étiquette à l'instant t : les états actifs (couche, boucle, section…) sur une ligne, et le stinger en cours (flash) à part.
  function cueTextAt(cues, t) {
    const on = (cues || []).filter(c => t >= c.start && t < c.end);
    const state = on.filter(c => c.kind === 'state').sort((a, b) => (a.row || 0) - (b.row || 0)).map(c => c.text);
    const flash = on.filter(c => c.kind === 'stinger').map(c => c.text);
    const fx = on.filter(c => c.kind === 'fx').map(c => c.text);
    const credit = on.filter(c => c.kind === 'credit').map(c => c.text);
    return { state: [...new Set(state)].join(' · '), flash: flash.join(' · '), fx: fx.join(' · '), credit: credit.join(' · ') };
  }

  // Mise en forme : injectée une fois, pour que toutes les pages (AdReels, vitrines, espace Projet) aient la même sans dupliquer le CSS.
  function ensureStyle() {
    if (document.getElementById('lp-video-versions-style')) return;
    const st = document.createElement('style');
    st.id = 'lp-video-versions-style';
    st.textContent = '.lp-video-cues{position:absolute;right:12px;bottom:48px;max-width:calc(100% - 24px);display:flex;flex-direction:column;align-items:flex-end;gap:6px;pointer-events:none}'
      + '.lp-video-cue{padding:4px 9px;border-radius:6px;background:rgba(0,0,0,.62);color:#fff;font-size:13px;line-height:1.35;text-align:right}'
      + '.lp-video-cue small{display:block;font-size:10px;letter-spacing:.08em;text-transform:uppercase;opacity:.65;line-height:1.2}'
      + '.lp-video-cue-flash{color:#ffbd7a;font-weight:600}.lp-video-cue-credit{position:absolute;right:12px;top:12px;font-size:12px}.lp-video-cue[hidden]{display:none}'
      + '.lp-video-versions{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:13px}.lp-video-versions select{font:inherit;padding:4px 8px;border-radius:6px;max-width:100%}.lp-video-ab{font:inherit;padding:4px 10px;border-radius:6px;cursor:pointer}.lp-video-ab:disabled{opacity:.45;cursor:default}';
    st.textContent += '.lp-video-fsbtn{font:inherit;padding:4px 10px;border-radius:6px;cursor:pointer}'
      + '.lp-video-versions.lp-in-fs{position:absolute;top:12px;left:12px;z-index:5;margin:0;padding:6px 10px;border-radius:8px;background:rgba(0,0,0,.65);color:#fff}'
      + '.lp-video-fs:fullscreen{background:#000;display:flex;align-items:center;justify-content:center;width:100%;height:100%}'
      + '.lp-video-fs:fullscreen video{width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;object-fit:contain;aspect-ratio:auto!important}';
    document.head.appendChild(st);
  }
  async function client() {
    if (typeof loadPostgresReadScripts === 'function') await loadPostgresReadScripts();
    return window.LayerPitchSupabaseClient ? window.LayerPitchSupabaseClient.getClient() : null;
  }
  async function loadMontage(montageId) {
    const c = await client();
    if (!c) return null;
    // Vitrine ouverte avec son jeton secret (vitrine.html) : le jeton prouve l'accès à la vitrine (audit sécurité M2, 27/12).
    const args = { p_capture_id: montageId };
    if (typeof window.LpVitrineToken === 'string' && window.LpVitrineToken) args.p_vitrine_token = window.LpVitrineToken;
    const { data, error } = await c.rpc('get_public_video_montage', args);
    return error ? null : data;
  }

  // Branche le menu et l'étiquette sur un <video> déjà affiché. opts : { montageId, defaultKey, hidden: [clé…], tr(clé), load? }.
  // `wrap` doit être un conteneur en position relative autour de la vidéo (l'étiquette s'y superpose).
  async function mount(video, wrap, opts) {
    const tr = opts.tr || (k => k);
    ensureStyle();
    const montage = await (opts.load || loadMontage)(opts.montageId);
    if (!montage || !Array.isArray(montage.versions) || !montage.versions.length) return null;
    const hidden = new Set(opts.hidden || []);
    // La version d'origine porte le nom du montage (renommer le montage la renomme partout).
    const versions = montage.versions.filter(v => v.url && !hidden.has(v.key)).map(v => (v.key === 'original' && montage.title) ? Object.assign({}, v, { title: montage.title }) : v);
    if (!versions.length) return null;
    // Vidéo muette une fois + un son par version (migration 20261021040000) : une version 'audio' se joue sur l'image muette du
    // montage, son et image synchronisés ; une ancienne version 'video' (export complet) se lit telle quelle.
    const base = montage.baseUrl || null;
    // Vignette du montage (choisie dans l'atelier, migration 20261119020000) : l'affiche du lecteur avant la lecture, quelle que soit la version.
    if (montage.coverUrl && /^https:\/\//.test(montage.coverUrl)) video.poster = montage.coverUrl;
    const isSound = v => v.kind === 'audio' && !!base;
    // Deux pistes son : l'active, et une de rechange déjà chargée avec « l'autre » version (bascule A/B instantanée, sans attente de chargement).
    let audio = document.createElement('audio');
    audio.preload = 'auto';
    let spare = document.createElement('audio');
    spare.preload = 'auto';
    const safePlay = el => { const p = el.play(); if (p && p.catch) p.catch(() => {}); };
    let current = versions.find(v => v.key === opts.defaultKey) || versions[0];
    let previous = null; // la version écoutée juste avant : l'autre moitié de la bascule A/B
    const srcFor = v => (isSound(v) ? base : v.url);
    // La piste son reprend toujours le volume, la sourdine et la vitesse de l'image (12/11 : au départ, une vidéo muette en lecture
    // automatique laissait son son... audible ; une piste de rechange échangée gardait l'ancienne vitesse).
    const matchVideo = el => { el.volume = video.volume; el.muted = video.muted; el.playbackRate = video.playbackRate || 1; };
    matchVideo(audio); matchVideo(spare);
    if (video.getAttribute('src') !== srcFor(current)) video.src = srcFor(current);
    if (isSound(current)) audio.src = current.url;
    // Le son suit l'image : lecture, pause, déplacement, vitesse, volume.
    let startFix = false; // le prochain « playing » de la piste son doit la recaler une fois
    let nudge = 0; // correction de dérive en cours : -1 (ralentie), 0 (vitesse normale), +1 (accélérée)
    const follow = () => isSound(current);
    const videoRolling = () => !video.paused && !video.ended && !video.seeking && video.readyState >= 3;
    // 13/11 : on ne replace la piste son que si elle est vraiment ailleurs (> 0,12 s) -- la replacer à chaque « playing » / « seeked »
    // la faisait recharger (micro-arrêts de quelques ms) alors qu'elle était déjà au bon endroit.
    const startAudio = () => {
      if (!(follow() && videoRolling())) return;
      if (audio.paused || Math.abs((audio.currentTime || 0) - (video.currentTime || 0)) > 0.12) audio.currentTime = video.currentTime;
      audio.playbackRate = video.playbackRate || 1; nudge = 0; startFix = true;
      safePlay(audio);
    };
    // La piste son met 50 à 300 ms à démarrer vraiment (décodage du conteneur) : elle est donc en retard sur l'image au départ. Avant, ce
    // retard était rattrapé en l'accélérant de 5 % pendant plusieurs secondes -> musique « pitchée » et dégradée (étirement du temps).
    // Maintenant : UN seul saut juste après le vrai démarrage, puis la vitesse reste normale.
    audio.addEventListener('playing', fixStart); spare.addEventListener('playing', fixStart);
    function fixStart(ev) {
      if (!startFix || ev.target !== audio || !videoRolling()) return;
      startFix = false;
      if (Math.abs((audio.currentTime || 0) - (video.currentTime || 0)) > 0.04) audio.currentTime = video.currentTime + 0.02;
    }
    video.addEventListener('playing', startAudio);
    video.addEventListener('seeked', startAudio);
    ['pause', 'waiting', 'ended', 'seeking'].forEach(ev => video.addEventListener(ev, () => { if (follow()) audio.pause(); }));
    video.addEventListener('ratechange', () => { audio.playbackRate = video.playbackRate || 1; nudge = 0; });
    // Le son coupé puis remis pendant la lecture (lecture automatique muette, puis clic sur le haut-parleur) : la piste son, que le navigateur
    // avait peut-être refusé de lancer sans geste, repart ici (12/11 : avant, elle restait muette jusqu'à la prochaine pause).
    video.addEventListener('volumechange', () => { audio.volume = video.volume; audio.muted = video.muted; if (!video.muted && audio.paused) startAudio(); });
    // Dérive son / image (deux horloges distinctes) : petit écart -> on presse ou on retient légèrement la piste son (vitesse ± 5 % au plus,
    // hauteur préservée par le navigateur), sans coupure ; grand écart -> on la replace, puis on la laisse se stabiliser une seconde et demie
    // (avant le 12/11 : replacée dès 120 ms d'écart, ce qui la faisait recharger, prendre du retard, être replacée… -- son haché).
    let settleUntil = 0;
    const resync = () => {
      if (!follow() || !videoRolling() || audio.paused) return;
      const rate = video.playbackRate || 1;
      const now = performance.now();
      if (now < settleUntil) return;
      const d = (audio.currentTime || 0) - (video.currentTime || 0);
      if (Math.abs(d) > 0.25) { audio.currentTime = video.currentTime; audio.playbackRate = rate; nudge = 0; settleUntil = now + 1500; return; }
      // 13/11 : avant, la vitesse de la piste son était recalculée à CHAQUE image (valeur différente chaque fois) : le navigateur
      // relançait son étireur de temps en permanence -> craquements. Maintenant : deux paliers fixes (± 1 %) avec hystérésis
      // (on entre à 100 ms d'écart, on sort à 30 ms), donc la vitesse ne change que quelques fois par minute.
      const ad = Math.abs(d);
      const next = nudge === 0 ? (ad > 0.1 ? (d > 0 ? -1 : 1) : 0) : (ad < 0.03 ? 0 : nudge);
      if (next !== nudge) { nudge = next; audio.playbackRate = rate * (1 + 0.01 * nudge); }
    };

    // Musique et Sfx au même endroit (bas à droite), chacun sous un petit libellé.
    const stack = document.createElement('div');
    stack.className = 'lp-video-cues';
    const mkCue = (cls, caption) => {
      const box = document.createElement('div');
      box.className = 'lp-video-cue ' + cls;
      const cap = document.createElement('small'); cap.textContent = caption;
      const txt = document.createElement('span');
      box.appendChild(cap); box.appendChild(txt);
      stack.appendChild(box);
      return { box, txt };
    };
    const label = mkCue('lp-video-cue-music', tr('videoCueMusic') === 'videoCueMusic' ? 'Music' : tr('videoCueMusic'));
    const flash = mkCue('lp-video-cue-flash', 'SFX');
    const credit = document.createElement('div');
    credit.className = 'lp-video-cue lp-video-cue-credit';
    wrap.appendChild(stack); wrap.appendChild(credit);
    // N'écrit dans la page que ce qui change (avant : réécriture des textes à chaque image, 60 fois par seconde).
    const put = (box, el, text) => { if (el.textContent !== text) el.textContent = text; if (box.hidden !== !text) box.hidden = !text; };
    const refresh = () => {
      const txt = cueTextAt(current.cues, video.currentTime || 0);
      put(label.box, label.txt, txt.state);
      put(flash.box, flash.txt, txt.flash);
      put(credit, credit, txt.credit ? '\u266A ' + txt.credit : '');
    };
    let raf = 0;
    const loop = () => { refresh(); resync(); raf = video.paused ? 0 : requestAnimationFrame(loop); };
    video.addEventListener('play', () => { if (!raf) raf = requestAnimationFrame(loop); });
    video.addEventListener('timeupdate', refresh);
    video.addEventListener('seeked', refresh);

    let select = null, abBtn = null;
    let switchSeq = 0; // deux changements rapprochés : seul le dernier termine (l'autre attendait encore sa vidéo)
    // Change de version : même instant, la lecture continue si elle était en cours. Renvoie false si la version est inconnue ou déjà active.
    function switchTo(key) {
      const next = versions.find(v => v.key === key);
      if (!next || next === current) return false;
      const seq = ++switchSeq;
      const t = video.currentTime || 0, playing = !video.paused;
      previous = current; current = next;
      if (select) select.value = next.key;
      const target0 = t;
      const finish = () => {
        if (seq !== switchSeq) return;
        const d = video.duration;
        const target = isFinite(d) && d > 0 ? Math.min(target0, d - 0.05) : target0; // durée inconnue : on garde l'instant tel quel
        if (Math.abs((video.currentTime || 0) - target) > 0.01) { try { video.currentTime = target; } catch (e) { /* ancien navigateur */ } }
        if (isSound(next)) audio.currentTime = target;
        if (playing) { safePlay(video); if (isSound(next)) safePlay(audio); }
        refresh();
      };
      if (isSound(next) && spare.getAttribute('src') === next.url) {
        // La piste de rechange est déjà chargée avec cette version : on l'échange avec l'active, sans attente.
        const old = audio; old.pause(); audio = spare; spare = old;
        spare.removeAttribute('src');
        matchVideo(audio);
      } else if (isSound(next)) { audio.pause(); audio.src = next.url; matchVideo(audio); }
      else { audio.pause(); audio.removeAttribute('src'); try { audio.load(); } catch (e) { /* rien à arrêter */ } }
      // Même image (deux sons sur la vidéo muette) : seul le son change, sans recharger la vidéo.
      if (video.getAttribute('src') === srcFor(next)) finish();
      else { video.src = srcFor(next); video.addEventListener('loadedmetadata', finish, { once: true }); }
      // On arme tout de suite la piste de rechange avec la version quittée : revenir en arrière (A/B) est alors immédiat.
      if (isSound(previous)) { spare.src = previous.url; try { spare.load(); } catch (e) { /* tant pis */ } }
      if (abBtn) abBtn.disabled = false;
      if (typeof opts.onVersionChange === 'function') { try { opts.onVersionChange(next, previous); } catch (e) { /* le rappel ne casse pas le lecteur */ } }
      return true;
    }
    const toggleAB = () => { if (previous) switchTo(previous.key); };
    if (versions.length > 1) {
      const bar = document.createElement('label');
      bar.className = 'lp-video-versions';
      bar.innerHTML = '<span></span><select></select>';
      bar.querySelector('span').textContent = tr('videoVersionMenuLabel');
      select = bar.querySelector('select');
      versions.forEach(v => {
        const o = document.createElement('option');
        o.value = v.key; o.textContent = v.key === 'original' ? (v.title || tr('videoVersionOriginal')) : (v.title || tr('videoVersionUntitled'));
        if (v === current) o.selected = true;
        select.appendChild(o);
      });
      select.addEventListener('change', () => switchTo(select.value));
      if (opts.ab === true) { // bascule A/B : seulement là où la page la demande (page de relecture) — pas sur les AdReels publics
        abBtn = document.createElement('button');
        abBtn.type = 'button'; abBtn.className = 'lp-video-ab'; abBtn.disabled = true;
        abBtn.textContent = '\u21C4 A/B';
        abBtn.title = tr('videoVersionABHint') === 'videoVersionABHint' ? 'Switch between the last two versions you listened to (key: B)' : tr('videoVersionABHint');
        abBtn.addEventListener('click', toggleAB);
        bar.appendChild(abBtn);
      }
      wrap.parentNode.insertBefore(bar, wrap.nextSibling);
      // Plein écran : celui de la vidéo seule (bouton natif) ne montre ni ce menu ni les étiquettes Music/SFX. On met tout le bloc
      // en plein écran et on y rentre le menu pendant ce temps (iPhone : pas de plein écran d'élément, on garde le natif).
      if (wrap.requestFullscreen || wrap.webkitRequestFullscreen) {
        video.setAttribute('controlslist', 'nofullscreen');
        wrap.classList.add('lp-video-fs');
        const fsBtn = document.createElement('button');
        fsBtn.type = 'button'; fsBtn.className = 'lp-video-fsbtn';
        fsBtn.textContent = '\u26F6'; fsBtn.title = tr('videoFullscreen') === 'videoFullscreen' ? 'Fullscreen' : tr('videoFullscreen');
        const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
        fsBtn.addEventListener('click', () => {
          if (fsEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
          const r = (wrap.requestFullscreen || wrap.webkitRequestFullscreen).call(wrap);
          if (r && r.catch) r.catch(() => { /* refusé : on reste en page */ });
        });
        bar.appendChild(fsBtn);
        const syncFs = () => {
          if (fsEl() === wrap) { bar.classList.add('lp-in-fs'); wrap.appendChild(bar); }
          else if (bar.parentNode === wrap) { bar.classList.remove('lp-in-fs'); wrap.parentNode.insertBefore(bar, wrap.nextSibling); }
        };
        document.addEventListener('fullscreenchange', syncFs);
        document.addEventListener('webkitfullscreenchange', syncFs);
      }
    }
    refresh();
    return { versions, select, refresh, get audio() { return audio; }, current: () => current, switchTo, toggleAB, previous: () => previous };
  }

  window.LayerPitchVideoVersions = { cueTextAt, mount, loadMontage };
})();
