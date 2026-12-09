// Démarrage de l'atelier vidéo (21/10, décidé par Jules-Antoine : l'outil de capture et de Versioning vit dans le Backstage,
// onglet Vidéo, et dans l'espace studio, onglet Vidéos ; la page publique du pack ne garde que le test public).
//   1. compte connecté obligatoire (sinon : lien vers la connexion) ;
//   2. liste des packs : les siens (compositeur), ou ceux achetés par l'équipe (studio, ?studio=1) ;
//   3. pack choisi (?id=) : ses morceaux, dans le vrai lecteur, avec les boutons ⏺ « armer », puis « Choisir la vidéo ».
// Changer de pack recharge l'atelier sur l'autre pack (rien ne traîne d'un pack à l'autre). Dans un cadre (Backstage, studio), l'atelier
// prévient la page qui l'accueille du pack choisi (message « lp-atelier »), pour qu'elle le retienne.
const atelierParams = new URLSearchParams(location.search);
const atelierAsStudio = atelierParams.get('studio') === '1';
const atelierEmbedded = window.parent !== window;
if (atelierEmbedded) document.body.classList.add('atelier-embedded');

function atelierTell(type, detail) {
  if (!atelierEmbedded) return;
  try { window.parent.postMessage(Object.assign({ source: 'lp-atelier', type }, detail || {}), location.origin); } catch (e) { /* page d'accueil d'une autre origine : rien à dire */ }
}
// Tout enregistrement de l'atelier (montage, version, vidéo, historique) prévient la page hôte (« changed »), pour qu'elle rafraîchisse ses
// listes (bibliothèque, Versioning, bloc vidéo). Un seul point d'écoute : les appels serveur d'écriture du client.
const ATELIER_WRITES = new Set(['save_video_capture', 'delete_video_capture', 'upsert_video', 'delete_video', 'save_video_capture_version',
  'set_video_capture_version_export', 'delete_video_capture_version', 'set_video_capture_export', 'set_video_capture_base', 'restore_video_export', 'clear_video_export_history']);
function atelierWatchWrites() {
  const c = window.LayerPitchSupabaseClient && window.LayerPitchSupabaseClient.getClient();
  if (!c || c.__lpAtelierWatched) return;
  const rpc = c.rpc.bind(c);
  c.rpc = async (name, args) => { const r = await rpc(name, args); if (ATELIER_WRITES.has(name) && r && !r.error) atelierTell('changed'); return r; };
  c.__lpAtelierWatched = true;
}
function atelierEmpty(container, html) { container.innerHTML = `<div class="atelier-empty">${html}</div>`; }

// Packs proposés : les siens (lecture publique de la table packs) ou ceux de l'équipe du studio (my_team_purchases).
async function atelierPackChoices(client) {
  if (atelierAsStudio) {
    const { data } = await client.rpc('my_team_purchases');
    const seen = new Set();
    return (data || []).filter(p => p.packId && !seen.has(p.packId) && seen.add(p.packId))
      .map(p => ({ id: p.packId, title: (p.pack && p.pack.title) || p.packId }));
  }
  const { composerId } = await window.LayerPitchAuth.getMyComposerId();
  if (!composerId) return [];
  const { data } = await client.from('packs').select('id, title, owner_id').eq('owner_id', composerId).order('title');
  return (data || []).filter(p => p.owner_id === composerId).map(p => ({ id: p.id, title: p.title || tr('atelierUntitledPack') }));
}

function atelierFillPackSelect(select, choices, packId) {
  // Un pack ouvert par un lien (montage d'un autre compte de l'équipe, pack retiré de la liste…) reste proposé.
  if (packId && !choices.some(c => c.id === packId)) choices.unshift({ id: packId, title: packId });
  select.innerHTML = (packId ? '' : `<option value="">${escapeHtml(tr('atelierPickPack'))}</option>`)
    + choices.map(c => `<option value="${escapeHtml(c.id)}" ${c.id === packId ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('');
}

// Sauvegarde dans le Backstage (04/11) : la page hôte prévient (« lp-backstage » / packsChanged) -- un pack créé puis sauvegardé
// apparaît dans la liste sans recharger la page. Aucun pack ouvert : l'atelier se relance (rien à perdre). Un pack ouvert (prise ou
// montage peut-être en cours) : seule la liste des packs est remise à jour, rien d'autre n'est touché.
let atelierPacksRefreshing = false;
window.addEventListener('message', async e => {
  if (e.origin !== location.origin || !e.data || e.data.source !== 'lp-backstage' || e.data.type !== 'packsChanged') return;
  if (atelierPacksRefreshing) return;
  atelierPacksRefreshing = true;
  try {
    const packId = atelierParams.get('id');
    if (!packId) { await init(); return; }
    const client = window.LayerPitchSupabaseClient && window.LayerPitchSupabaseClient.getClient();
    if (!client) return;
    atelierFillPackSelect(document.getElementById('atelierPackSelect'), await atelierPackChoices(client), packId);
    // Pack publié entre-temps (11/11, retour de Jules-Antoine : « j'ai ajouté un morceau au pack, il n'apparaît pas ») : les morceaux étaient lus
    // une seule fois à l'ouverture. Si le pack a été republié, l'atelier se recharge sur le même projet, après avoir enregistré ce qui était en
    // cours ; jamais pendant une prise.
    if (lastResolvedOwnerId && window.__lpPackPublishedAt) {
      const fresh = await window.LayerPitchSiteData.loadSiteDataFromPostgres(lastResolvedOwnerId);
      if (fresh && fresh.publishedAt && fresh.publishedAt !== window.__lpPackPublishedAt) {
        if (window.__lpAtelierBusy && window.__lpAtelierBusy()) return; // prise en cours : on ne touche à rien, la page se rechargera au prochain passage
        try { if (window.__lpFlushAutosave) await window.__lpFlushAutosave(); } catch (e) { return; } // l'enregistrement a échoué : on ne recharge pas, rien ne doit se perdre
        location.reload();
      }
    }
  } catch (err) {
    console.error('LayerPitch — atelier vidéo, mise à jour des packs :', err);
  } finally {
    atelierPacksRefreshing = false;
  }
});

// « ↻ » dans l'en-tête du panneau (13/11, admin) : relire le pack publié sans attendre un message du Backstage (retour de Jules-Antoine : un
// morceau ajouté au pack n'apparaissait pas). Si le pack publié est plus récent : enregistre le montage puis recharge l'atelier ; sinon dit
// que tout est à jour (ce qui est lu, c'est la dernière PUBLICATION : un morceau ajouté mais pas publié n'y est pas encore).
let atelierRefreshing = false;
async function atelierRefreshClick(ev) {
  const btn = ev.target.closest && ev.target.closest('#atelierRefreshBtn');
  if (!btn || atelierRefreshing) return;
  atelierRefreshing = true; btn.disabled = true;
  const N = window.LayerPitchNotify;
  try {
    if (window.__lpAtelierBusy && window.__lpAtelierBusy()) { N.info(tr('atelierRefreshBusy')); return; }
    if (!lastResolvedOwnerId) { atelierReloadPage(); return; }
    const fresh = await window.LayerPitchSiteData.loadSiteDataFromPostgres(lastResolvedOwnerId);
    if (fresh && fresh.publishedAt && fresh.publishedAt === window.__lpPackPublishedAt) { N.info(tr('atelierRefreshUpToDate')); return; }
    try { if (window.__lpFlushAutosave) await window.__lpFlushAutosave(); } catch (e) { N.error(tr('atelierRefreshSaveFailed')); return; }
    atelierReloadPage();
  } catch (err) {
    console.error('LayerPitch — atelier vidéo, actualisation :', err);
    N.error(tr('loadError'));
  } finally {
    atelierRefreshing = false; btn.disabled = false;
  }
}
document.addEventListener('click', atelierRefreshClick);
// Panneau détaché : sa fenêtre est fermée d'abord (pagehide remet les vrais nœuds dans la page), sinon le rechargement la viderait (page « about:blank »).
function atelierReloadPage() {
  try { if (capturePanelDetachedWindow && !capturePanelDetachedWindow.closed) capturePanelDetachedWindow.close(); } catch (e) {}
  setTimeout(() => location.reload(), 150);
}

// « Terminer le montage » (06/11) : le bouton global « Sauvegarder / publier » du Backstage demande à l'atelier de publier le montage ouvert
// (son, étiquettes), avant d'enregistrer les AdReels qui l'affichent. L'atelier répond tout de suite (finishMontageAck : « je suis là »), puis
// quand c'est fini (finishMontageResult : none = rien à publier, done = publié, error = échec + raison). Pas de panneau ouvert : none.
window.addEventListener('message', async e => {
  if (e.origin !== location.origin || !e.data || e.data.source !== 'lp-backstage' || e.data.type !== 'finishMontage') return;
  const id = e.data.id;
  atelierTell('finishMontageAck', { id });
  try {
    const status = window.__lpFinishMontage ? await window.__lpFinishMontage() : 'none';
    atelierTell('finishMontageResult', { id, status });
  } catch (err) {
    atelierTell('finishMontageResult', { id, status: 'error', message: (err && err.message) || String(err) });
  }
});

async function init() {
  const container = document.getElementById('content');
  const packId = atelierParams.get('id');
  window.__lpTrackContext = { type: 'atelier', id: packId, sessionId: null };
  atelierEmpty(container, escapeHtml(tr('atelierLoading')));
  try {
    // Lecture des données publiées (même chargeur que la page pack), puis scripts du compte (connexion, achats).
    await loadPostgresReadScripts();
    await loadPurchaseScripts();
    if (atelierAsStudio) await lpLoadScriptsInOrder(['./api/studio.js']);
    atelierWatchWrites();
    const { session } = await window.LayerPitchAuth.getSession();
    if (!session) {
      atelierEmpty(container, `${escapeHtml(tr('atelierSignIn'))} <a href="./layerpitch-backstage.html" target="_top">${escapeHtml(tr('atelierSignInLink'))}</a>`);
      return;
    }
    const client = window.LayerPitchSupabaseClient.getClient();
    const choices = await atelierPackChoices(client);
    const row = document.getElementById('atelierPackRow');
    const select = document.getElementById('atelierPackSelect');
    if (!choices.length && !packId) {
      atelierEmpty(container, escapeHtml(tr(atelierAsStudio ? 'atelierNoPacksStudio' : 'atelierNoPacks')));
      return;
    }
    atelierFillPackSelect(select, choices, packId);
    // Ouvert sur un projet vidéo (09/11, &montage=<id> depuis le Backstage) : le pack est celui du projet, choisi dans le Backstage -- ni liste de packs
    // ni phrase « choisis le pack » ici. Tutoriel : parcours guidé inchangé.
    const inProject = atelierParams.has('montage') && !atelierParams.has('tuto');
    row.hidden = inProject;
    const introEl = document.querySelector('.atelier-intro');
    if (introEl) introEl.hidden = inProject;
    if (!select.dataset.bound) {
      select.dataset.bound = '1';
      select.addEventListener('change', () => {
        if (!select.value) return;
        const next = new URLSearchParams(location.search);
        next.set('id', select.value);
        next.delete('montage');
        atelierTell('pack', { packId: select.value });
        location.search = next.toString();
      });
    }
    // Pas encore de pack : la leçon démarre quand même (sa bulle « Choisis le pack » montre la liste).
    if (!packId) { atelierEmpty(container, escapeHtml(tr('atelierPickPackHint'))); startAtelierLessonIfAsked(); return; }

    // Données publiées du compositeur du pack (le sien, ou celui qui a vendu le pack au studio) : mêmes données que la page publique.
    const { data: packRows } = await client.from('packs').select('id, owner_id').eq('id', packId);
    const owner = (packRows || []).find(p => p.id === packId);
    if (!owner) { atelierEmpty(container, escapeHtml(tr('packNotFound'))); return; }
    lastResolvedOwnerId = owner.owner_id;
    const data = await window.LayerPitchSiteData.loadSiteDataFromPostgres(owner.owner_id);
    window.__lpPackPublishedAt = data.publishedAt || null;
    const pack = (data.packs || []).find(p => p.id === packId);
    if (!pack) { atelierEmpty(container, escapeHtml(tr('packNotFound'))); return; }
    // Référence pour la capture (trackId/sfxId -> fichier réel, voir exportCaptureVideo) ; composerName : crédit compositeur de l'export.
    const mainAdReel = (data.adReels || []).find(a => a.id === 'main');
    window.__lpCaptureLibrary = {
      library: data.library || [], sfxLibrary: data.sfxLibrary || [], sfxFolders: data.sfxFolders || [],
      composerName: (mainAdReel && mainAdReel.profile && mainAdReel.profile.title) || '',
      // Ce que l'atelier PROPOSE (05/11, retour de Jules-Antoine : toute la bibliothèque s'affichait) : les morceaux du pack, ses Sfx et
      // ceux de ses morceaux. Le reste de la bibliothèque sert seulement à relire un montage qui citerait un morceau sorti du pack.
      packTrackIds: (pack.trackIds || []).slice(),
      packSfxIds: [...new Set((pack.sfxIds || []).concat(...(pack.trackIds || []).map(id => {
        const t = (data.library || []).find(x => x.id === id);
        return (t && t.sfxIds) || [];
      })))],
      // Autres packs du compositeur, proposés dans le Versioning (06/11) : pas côté studio, où le pack acheté n'ouvre pas le reste de son compte.
      otherPacks: atelierAsStudio ? [] : (data.packs || []).filter(p => p.id !== packId).map(p => ({
        id: p.id, title: p.title || p.id, trackIds: (p.trackIds || []).slice(),
        sfxIds: [...new Set((p.sfxIds || []).concat(...(p.trackIds || []).map(id => { const t = (data.library || []).find(x => x.id === id); return (t && t.sfxIds) || []; })))],
      })),
    };
    window.LayerPlayerCore.setSeqMapDensity('roomy');

    container.innerHTML = `<div class="atelier-pack-name">${escapeHtml(pack.title)}</div>
      <ol class="atelier-steps"><li>${escapeHtml(tr('atelierStepVideo'))}</li><li>${escapeHtml(tr('atelierStepArm'))}</li><li>${escapeHtml(tr('atelierStepPlay'))}</li></ol>`;
    const musicContainer = document.createElement('div');
    musicContainer.className = 'pub-section';
    container.appendChild(musicContainer);
    const libraryById = {};
    (data.library || []).forEach(t => { t.publishedAt = data.publishedAt; libraryById[t.id] = t; });
    const sfxById = {};
    (data.sfxLibrary || []).forEach(s => { s.publishedAt = data.publishedAt; sfxById[s.id] = s; });
    window.LayerPlayerCore.setSfxLibrary(sfxById);
    const packTracks = (pack.trackIds || []).map(id => libraryById[id]).filter(Boolean);
    renderTracksBlock(musicContainer, packTracks, null, data.noAiCertifiedGlobal);
    const packSfx = (pack.sfxIds || []).map(id => sfxById[id]).filter(Boolean);
    if (packSfx.length) {
      const sfxSectionEl = section(tr('sfxSection'), '');
      sfxSectionEl.classList.add('pub-section');
      packSfx.forEach(s => { sfxSectionEl.appendChild(window.LayerPlayerCore.buildSfxPlayer(s)); });
      container.appendChild(sfxSectionEl);
    }
    const open = await setupCaptureTrigger(pack, container, { asStudio: atelierAsStudio });
    // « Choisir la vidéo » juste sous le nom du pack et les étapes, avant les morceaux.
    const chooseBtn = container.querySelector('.video-capture-trigger-btn');
    if (chooseBtn) container.insertBefore(chooseBtn, musicContainer);
    if (!open) {
      const note = document.createElement('div');
      note.className = 'atelier-empty';
      note.textContent = tr(atelierAsStudio ? 'atelierNotAllowedStudio' : 'atelierNotAllowed');
      container.insertBefore(note, container.firstChild);
    }
    atelierTell('ready', { packId });
    startAtelierLessonIfAsked();
  } catch (e) {
    console.error('LayerPitch — atelier vidéo :', e);
    atelierEmpty(container, escapeHtml(tr('loadError')));
  }
}

// Mode tutoriel (?tuto&lesson=versioning) : la partie « atelier » de la leçon Versioning, guidée dans ce cadre (atelier-lecons.js) ; la
// page qui l'accueille (Backstage en mode tutoriel) reprend la main à la fin (message « lp-atelier » / lessonDone).
let atelierLessonStarted = false;
function startAtelierLessonIfAsked() {
  if (!atelierParams.has('tuto') || atelierLessonStarted || !window.LayerPitchAtelierLessons || !window.LayerPitchGuide) return;
  atelierLessonStarted = true;
  if (!atelierEmbedded) {
    const bar = document.createElement('div');
    bar.className = 'preview-mode-banner';
    bar.textContent = tr('tutoBannerText');
    document.body.prepend(bar);
    document.body.classList.add('has-preview-banner');
  }
  if (['versioning', 'versioning-pas'].includes(atelierParams.get('lesson'))) {
    // Ouverte / fermée : le Backstage cache sa propre bulle pendant que celles de l'atelier sont à l'écran (une seule bulle à la fois).
    setTimeout(() => window.LayerPitchAtelierLessons.init({ lang: currentLang(), onDone: () => atelierTell('lessonDone'), onOpen: () => atelierTell('lessonOpen'), onClose: () => atelierTell('lessonClose') }).start(), 600);
  }
}

window.addEventListener('load', () => { wireAtelierFullscreenButtons(document); init(); });
