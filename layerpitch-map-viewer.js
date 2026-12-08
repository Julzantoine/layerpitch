// layerpitch-map-viewer.js — LayerPitch, la carte de niveau montrée dans un AdReel (5/12 ; migration 20261205010000).
// reel.js charge ce fichier, la carte et son moteur à l'approche du bloc. Aucun son avant que le visiteur ne lance la balade.
// La page ne choisit pas ce qu'elle a le droit de voir : get_public_map applique le mode du bloc (dernière version ou toutes).
//   window.LayerPitchMapViewer.open(host, { ownerId, adReelId, blockId, secret, tr, lang })
(function () {
  function audioEnv(files) {
    const P = window.LayerPlayerCore;
    let rack = document.getElementById('mapAudioRack');
    if (!rack) { rack = document.createElement('div'); rack.id = 'mapAudioRack'; rack.setAttribute('aria-hidden', 'true'); rack.style.cssText = 'position:absolute;left:-9999px;top:0;width:640px;pointer-events:none'; document.body.appendChild(rack); }
    const factory = window.LayerPitchLevelMapAudio.createVoiceFactory({
      audioContext: () => P.audioContext(),
      fetchBytes: url => P.fetchAudioBytes(url),
      decode: bytes => P.decodeAudioCompat(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
      resolve: async ref => {
        if (ref.kind === 'sfx') {
          const r = await window.LayerPitchSfx.listSfxByIds([ref.id]);
          const sfx = r.sfx && r.sfx[0];
          const alts = ((sfx && sfx.alternatives) || []).filter(a => a.file);
          return alts.length && sfx.base ? { type: 'url', url: sfx.base + encodeURIComponent(alts[Math.floor(Math.random() * alts.length)].file), loop: false } : null;
        }
        if (ref.kind === 'asset') { const url = await fileUrl(files()[ref.id]); return url ? { type: 'url', url, loop: true } : null; }
        const r = await window.LayerPitchTracks.listTracksByIds([ref.id]);
        return r.tracks && r.tracks[0] ? { type: 'track', track: r.tracks[0] } : null;
      },
      mountTrackControl: async track => {
        const row = P.buildTrackRow(track, null, false);
        rack.appendChild(row);
        P.initTrackPlayer(track, row, null, { concurrent: true });
        return row.lpControl;
      },
    });
    const pending = new Set();
    return {
      voiceFactory: async ref => { try { await P.resumeAudio(); return await factory(ref); } catch (e) { console.warn('carte : son indisponible', ref, e); return null; } },
      preload: async ref => { try { return await factory(ref); } catch (e) { return null; } },
      now: () => P.audioNow(),
      schedule: (fn, at) => { const id = setTimeout(() => { pending.delete(id); fn(); }, Math.max(0, (at - P.audioNow()) * 1000)); pending.add(id); return () => { clearTimeout(id); pending.delete(id); }; },
    };
  }
  async function fileUrl(fileId) {
    if (!fileId) return null;
    const { data, error } = await window.LayerPitchSupabaseClient.getClient().functions.invoke('project-file-url', { body: { action: 'read', fileId } });
    return error || !data ? null : data.url || null;
  }

  async function open(host, opts) {
    const tr = opts.tr;
    let view = null, files = {};
    host.innerHTML = '<div class="reel-map-bar" hidden></div><div class="reel-map-stage"></div>';
    const bar = host.querySelector('.reel-map-bar'), stage = host.querySelector('.reel-map-stage');
    async function load(publicationId) {
      const { data, error } = await window.LayerPitchSupabaseClient.getClient().rpc('get_public_map',
        { p_owner_id: opts.ownerId, p_ad_reel_id: opts.adReelId, p_block_id: opts.blockId, p_publication_id: publicationId || null, p_secret: opts.secret || null });
      if (error || !data || !data.ok) { stage.innerHTML = `<p class="reel-map-msg">${tr('map_view_unavailable')}</p>`; return; }
      // En changeant de version, le visiteur reste sur la même carte et au même endroit s'ils existent encore.
      const was = view && view.state, pos = was && view.audio && view.state.now && view.state.now.position, wasMap = was && was.current, walking = !!(was && was.play);
      if (view) view.destroy();
      const pub = data.publication; files = pub.files || {};
      const openId = pub.maps.some(m => m.id === wasMap) ? wasMap : pub.root;
      view = window.LayerPitchLevelMap.mount(stage, {
        tr, lang: opts.lang, viewer: true, canEdit: false, libraries: { track: [], sfx: [], asset: [], folders: {} }, maps: pub.maps, openId,
        audio: audioEnv(() => files), imageUrl: id => fileUrl(files[id]), save: async () => ({}), remove: async () => ({}),
      });
      // Changement de version en pleine balade : elle reprend. Sinon rien ne joue tant que le visiteur ne le demande pas.
      if (walking) { const play = stage.querySelector('#lmPlay'); if (play) play.click(); if (pos && view.state.play) view.standAt(pos); }
      else { const shown = view; requestAnimationFrame(() => { if (view === shown && !shown.state.play) shown.fit(); }); }
      if (data.versions.length > 1) {
        bar.hidden = false;
        bar.innerHTML = `<label>${tr('map_view_version')} <select></select></label>`;
        const sel = bar.querySelector('select');
        data.versions.forEach(v => {
          const o = document.createElement('option');
          o.value = v.id; o.textContent = (v.label ? v.label + ' — ' : '') + new Date(v.createdAt).toLocaleDateString(opts.lang, { dateStyle: 'medium' });
          o.selected = v.id === pub.id; sel.appendChild(o);
        });
        sel.onchange = () => load(sel.value);
      }
    }
    await load(null);
  }
  window.LayerPitchMapViewer = { open };
})();
