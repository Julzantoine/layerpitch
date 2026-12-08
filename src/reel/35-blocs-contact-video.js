const LAYERPITCH_FUNCTIONS_URL = 'https://ypygllyjfynrnvapufow.supabase.co/functions/v1';
const LAYERPITCH_ANON_KEY = 'sb_publishable_bpjR1M-no9BaxD6QjwcNlQ_og_IgcRb';

// onSubmit (facultatif, vitrines de Projet, 28/09) : la page fournit elle-même l'envoi ({ name, email, message } ->
// { ok, error }) ; sans lui, comportement de l'AdReel (relais submit-contact-message vers l'e-mail du compositeur).
function renderContactBlockItem(container, profile, onSubmit) {
  // hasContact : drapeau public posé par la base (l'adresse elle-même est privée depuis le 18/11, audit sécurité I1) ;
  // contactEmail : aperçu du Backstage et faux serveur du tutoriel, qui ont encore l'adresse sous la main.
  const hasContactEmail = profile && (profile.hasContact === true || (profile.contactEmail && String(profile.contactEmail).trim()));
  if (!hasContactEmail && !onSubmit) return; // pas configuré côté backstage : ce bloc ne s'affiche simplement pas
  const el = section(tr('contactSection'), '');
  el.innerHTML += `
    <form data-role="contactForm" class="contact-form">
      <label>${tr('formName')}</label>
      <input type="text" name="name" required>
      <label>${tr('formEmail')}</label>
      <input type="email" name="email" required>
      <label>${tr('formMessage')}</label>
      <textarea name="message" required rows="5"></textarea>
      <button type="submit" data-role="contactSubmit">${tr('send')}</button>
      <div class="contact-form-status" data-role="contactStatus"></div>
    </form>
  `;
  container.appendChild(el);
  const form = el.querySelector('[data-role="contactForm"]');
  const submitBtn = el.querySelector('[data-role="contactSubmit"]');
  const statusEl = el.querySelector('[data-role="contactStatus"]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    submitBtn.disabled = true;
    statusEl.textContent = tr('sending');
    statusEl.className = 'contact-form-status';
    try {
      const adReelId = (window.__lpTrackContext && window.__lpTrackContext.id) || 'main';
      // Le même identifiant d'AdReel (« main ») existe chez chaque compositeur : on précise lequel.
      const ownerId = (window.__lpTrackContext && window.__lpTrackContext.ownerId) || null;
      const formData = new FormData(form);
      if (onSubmit) {
        const r = await onSubmit({ name: formData.get('name'), email: formData.get('email'), message: formData.get('message') });
        if (r && r.ok) { trackPublicEvent('contact_submit', {}); form.innerHTML = `<div class="contact-form-status success">${tr('sent')}</div>`; }
        else { statusEl.textContent = (r && r.error) || tr('genericError'); statusEl.className = 'contact-form-status error'; submitBtn.disabled = false; }
        return;
      }
      const res = await fetch(`${LAYERPITCH_FUNCTIONS_URL}/submit-contact-message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: LAYERPITCH_ANON_KEY, Authorization: `Bearer ${LAYERPITCH_ANON_KEY}` },
        body: JSON.stringify({
          adReelId,
          ownerId,
          name: formData.get('name'),
          email: formData.get('email'),
          message: formData.get('message'),
        }),
      });
      if (res.ok) {
        trackPublicEvent('contact_submit', {});
        form.innerHTML = `<div class="contact-form-status success">${tr('sent')}</div>`;
      } else {
        const data = await res.json().catch(() => ({}));
        statusEl.textContent = data.error || tr('genericError');
        statusEl.className = 'contact-form-status error';
        submitBtn.disabled = false;
      }
    } catch (err) {
      statusEl.textContent = tr('networkError');
      statusEl.className = 'contact-form-status error';
      submitBtn.disabled = false;
    }
  });
}

// Bloc « Carte interactive » (5/12) : { type: 'map', mapId, mapTitle, versions: 'latest' | 'all', skin: 'dark' | 'light' | 'page', accent }.
// La carte se charge toute seule à l'approche du bloc, sans son : la balade ne commence qu'au geste du visiteur.
// ctx.map = { ownerId, adReelId, secret } (fourni par la page AdReel ; absent ailleurs : le bloc ne s'affiche pas).
let reelMapScripts = null;
function reelMapTr(key, vars) {
  const I18N = window.LAYERPITCH_I18N || {}, lang = pageLang === 'en' ? 'en' : 'fr';
  let s = (I18N[lang] && I18N[lang].projects && I18N[lang].projects[key]) || tr(key);
  Object.keys(vars || {}).forEach(k => { s = s.split('{' + k + '}').join(vars[k]); });
  return s;
}
function renderMapBlockItem(container, block, map) {
  if (!block.mapId || !map || !map.ownerId) return;
  const el = section(block.mapTitle || reelMapTr('map_view_fallbackTitle'), '');
  const host = document.createElement('div');
  host.className = 'reel-map skin-' + (block.skin === 'light' || block.skin === 'page' ? block.skin : 'dark');
  if (/^#[0-9a-f]{6}$/i.test(block.accent || '')) {
    host.style.setProperty('--accent', block.accent);
    host.style.setProperty('--accent-soft', `color-mix(in srgb, ${block.accent} 18%, transparent)`);
  }
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'reel-map-open'; btn.textContent = reelMapTr('map_view_loading'); btn.disabled = true;
  host.appendChild(btn);
  let started = false;
  async function load() {
    if (started) return;
    started = true; btn.disabled = true; btn.textContent = reelMapTr('map_view_loading');
    try {
      if (!window.LayerPitchMapViewer) {
        reelMapScripts = reelMapScripts || lpLoadScriptsInOrder(['./projet-carte-audio.js', './projet-carte.js', './layerpitch-map-viewer.js']);
        await reelMapScripts;
      }
      await window.LayerPitchMapViewer.open(host, { ownerId: map.ownerId, adReelId: map.adReelId, blockId: block.id, secret: map.secret, tr: reelMapTr, lang: pageLang });
    } catch (e) {
      console.warn('carte indisponible', e);
      // Échec (réseau) : le bouton permet de réessayer.
      reelMapScripts = null; started = false; host.innerHTML = ''; host.appendChild(btn); btn.disabled = false; btn.textContent = reelMapTr('map_view_explore');
    }
  }
  btn.onclick = load;
  el.appendChild(host);
  container.appendChild(el);
  if (!window.IntersectionObserver) { load(); return; }
  const io = new IntersectionObserver(entries => { if (entries.some(x => x.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: '600px 0px' });
  io.observe(host);
}

// Suivi des vidéos d'un AdReel (8/12) : 'video_play' à la première lecture de chaque vidéo dans la visite, puis
// 'video_watch' (secondes réellement lues) pour les vidéos hébergées chez nous. YouTube et lien externe : le clic seulement.
function reelVideoKey(v) { return String(v.title || v.montageId || (v.url || '').split('/').pop() || 'video').slice(0, 120); }
function reelTrackVideo(video, v) {
  let started = false, since = null, timer = null, carry = 0;
  const flush = () => {
    if (since == null) return;
    const t = performance.now() / 1000;
    carry += Math.max(0, t - since);
    since = t;
    const seconds = Math.round(carry);
    if (seconds < 1) return;
    carry = 0;
    const duration = Math.round(video.duration);
    trackPublicEvent('video_watch', Object.assign({ video: reelVideoKey(v), seconds }, duration > 0 && isFinite(duration) ? { durationSec: duration } : {}));
  };
  const stop = () => { flush(); since = null; clearInterval(timer); };
  video.addEventListener('playing', () => {
    if (!started) { started = true; trackPublicEvent('video_play', { video: reelVideoKey(v), kind: 'library' }); }
    if (since == null) { since = performance.now() / 1000; timer = setInterval(flush, 15000); }
  });
  ['pause', 'ended', 'waiting'].forEach(name => video.addEventListener(name, stop));
  window.addEventListener('pagehide', flush);
}

function renderVideoBlockItem(container, block) {
  if (!block.videos || block.videos.length === 0) return;
  const makeCard = (v) => {
    // Vidéo de la bibliothèque du compositeur (composer_videos, voir layerpitch-backstage.html) :
    // v.url pointe déjà vers un .mp4 hébergé sur R2 (résolu à la sélection côté Backstage, jamais une
    // page YouTube/Vimeo) -- lu directement avec <video>, pas d'iframe externe à charger.
    if (v.source === 'library' && (v.url || v.montageId)) {
      const wrap = document.createElement('div');
      wrap.className = 'video-card video-card-native';
      const video = document.createElement('video');
      video.className = 'video-embed-native';
      if (v.url) video.src = v.url; // montage versionné : sans URL, c'est le lecteur de versions qui pose la source
      video.controls = true;
      video.preload = 'metadata';
      if (v.thumbnail) video.poster = resolveImageUrl(v.thumbnail);
      wrap.appendChild(video);
      reelTrackVideo(video, v);
      // Vidéo issue d'un montage (21/10) : menu des versions sous le lecteur + étiquette « ce qui joue », lus en direct
      // (layerpitch-video-versions.js) ; v.url reste la version par défaut si la lecture échoue.
      if (v.montageId && window.LayerPitchVideoVersions) {
        window.LayerPitchVideoVersions.mount(video, wrap, { montageId: v.montageId, defaultKey: v.defaultVersion || 'original', hidden: v.hiddenVersions || [], tr })
          .catch(e => console.warn('versions vidéo indisponibles', e));
      }
      return wrap;
    }

    const ytId = extractYouTubeId(v.url);
    const thumbUrl = v.thumbnail ? resolveImageUrl(v.thumbnail) : (ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : null);
    const bg = thumbUrl ? `background-image:${reelCssUrl(thumbUrl)}; background-size:cover; background-position:center;` : '';

    if (ytId) {
      // Vignette cliquable : la vidéo YouTube ne se charge (iframe) qu'au clic — plus rapide et plus respectueux
      // de la vie privée du visiteur que d'intégrer YouTube dès l'affichage de la page.
      const card = document.createElement('div');
      card.className = 'video-card';
      card.style.cssText = bg;
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.innerHTML = `<div class="vt">${escapeHtml(v.title || '')}</div><div class="play-dot"></div>`;
      const activate = () => {
        trackPublicEvent('video_play', { video: reelVideoKey(v), kind: 'youtube' });
        const iframe = document.createElement('iframe');
        iframe.className = 'video-embed-frame';
        iframe.src = `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0`;
        iframe.title = v.title || tr('videoFallbackTitle');
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
        iframe.allowFullscreen = true;
        card.replaceWith(iframe);
      };
      card.addEventListener('click', activate, { once: true });
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } }, { once: true });
      return card;
    }

    // Repli : URL non reconnue comme YouTube (Vimeo, autre) -> comportement existant, lien externe.
    const hasUrl = !!v.url;
    const el = document.createElement(hasUrl ? 'a' : 'div');
    el.className = 'video-card' + (hasUrl ? '' : ' disabled');
    el.style.cssText = bg;
    if (hasUrl) {
      el.href = v.url; el.target = '_blank'; el.rel = 'noopener';
      el.addEventListener('click', () => trackPublicEvent('video_play', { video: reelVideoKey(v), kind: 'link' }));
    }
    el.innerHTML = `<div class="vt">${escapeHtml(v.title || '')}</div>${hasUrl ? '<div class="play-dot"></div>' : ''}`;
    return el;
  };
  const makeItem = (v) => {
    const wrap = document.createElement('div');
    wrap.className = 'video-item';
    wrap.appendChild(makeCard(v));
    if (v.comment && v.comment.trim()) {
      const p = document.createElement('div');
      p.className = 'video-comment';
      p.textContent = v.comment;
      wrap.appendChild(p);
    }
    return wrap;
  };
  const el = document.createElement('div');
  el.className = 'block';
  if (block.videos.length === 1) {
    el.appendChild(makeItem(block.videos[0]));
  } else {
    const grid = document.createElement('div');
    grid.className = 'video-grid-multi';
    block.videos.forEach(v => grid.appendChild(makeItem(v)));
    el.appendChild(grid);
  }
  container.appendChild(el);
}
// Applique les surcharges de texte propres à cet AdReel (titre/description/labels de couche/labels de
// stinger) par-dessus le morceau tel qu'il vit dans la Bibliothèque — sans jamais modifier ce dernier.
// Absent = le texte de la Bibliothèque reste affiché tel quel.
function applyTrackOverride(track, ov) {
  if (!ov) return track;
  const merged = { ...track };
  if (ov.title !== undefined) merged.title = ov.title;
  if (ov.description !== undefined) merged.description = ov.description;
  if (ov.layers && Object.keys(ov.layers).length) {
    const key = track.mode === 'vertical-random' ? 'fixedLayers' : 'layers';
    merged[key] = (track[key] || []).map((l, i) => (ov.layers[i] !== undefined ? { ...l, label: ov.layers[i] } : l));
  }
  // Contrairement aux couches (propres au morceau), un Sfx est une entrée de bibliothèque partagée —
  // on ne peut pas réécrire son titre directement sans affecter tous les autres morceaux qui le
  // référencent aussi. La surcharge est donc portée à part (sfxLabelOverrides), lue par le rendu du
  // bouton Sfx du morceau (buildTrackRow / initTrackPlayer, player.js) plutôt que d'être fusionnée dans
  // une copie de l'entrée Sfx elle-même.
  if (ov.sfx && Object.keys(ov.sfx).length) merged.sfxLabelOverrides = ov.sfx;
  return merged;
}
