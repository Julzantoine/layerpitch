/* ---------------- AdReel proposé par l'assistant (13/12) ----------------
   Le plan déposé par l'assistant peut contenir une « fiche d'AdReel » (plan.adreel : nom, blocs dans l'ordre, images du dossier,
   filigrane, texte du lien). Une fois le morceau construit (fenêtre d'import habituelle, validée par le compositeur), on lui montre
   ce qui sera créé ; s'il accepte, l'AdReel est créé EN BROUILLON comme s'il l'avait monté lui-même (mêmes blocs, mêmes champs) :
   rien n'est publié avant « Sauvegarder / publier ». Les images restent en mémoire jusqu'à la publication (pendingFile, comme un
   fichier choisi à la main). La fiche reçue est une donnée non fiable : revérifiée ici par le moteur partagé. */

// Bloc de l'AdReel principal qu'un AdReel proposé peut reprendre (vidéo, packs, contact, réseaux), ou null (absent, masqué faute de feu vert).
function assistantMainBlock(type) {
  if (type === 'socials' && !flagOpen('adreel_socials')) return null;
  const main = adReels.find(x => x.id === 'main');
  return (main && main.blocks.find(b => b.type === type)) || null;
}

// Mode histoire : même feu vert que le bouton « + Histoire guidée », et seulement si cette version de la page le connaît.
function assistantStoryOpen() {
  return (currentUserIsAdmin || flagOpen('adreel_story')) && !!(window.LayerPlayerCore && window.LayerPlayerCore.normalizeStoryBlock);
}
// Étapes dictées -> format du bloc : un numéro (à partir de 1) devient la couche/boucle ou l'emplacement du morceau ; hors du morceau : ignoré.
function assistantStorySteps(steps, track) {
  const count = { level: (track.loops || []).length || (track.layers || []).length, sequence: (track.segmentSlots || []).length };
  return steps.map(s => ({
    text: s.text, button: s.button || '', clicks: s.clicks || 1,
    actions: ['level', 'sequence'].filter(k => s[k] && s[k] <= count[k]).map(k => ({ type: k, index: s[k] - 1 })),
  }));
}

// Texte du récapitulatif montré avant la création : une ligne par bloc, dans l'ordre de la page.
function assistantAdreelSummary(a, tracks) {
  const line = b => {
    if (['video', 'packs', 'contact', 'socials'].includes(b.type)) return tr(assistantMainBlock(b.type) ? 'adreelAsstBlkCopied_' + b.type : 'adreelAsstBlkMissing_' + b.type);
    if (b.type === 'story') return assistantStoryOpen() ? tr('adreelAsstBlkStory', { n: b.steps.length, title: tracks[0].title }) : tr('adreelAsstNoStory');
    if (b.type === 'text') return tr('adreelAsstBlkText', { text: b.content.length > 70 ? b.content.slice(0, 70) + '…' : b.content });
    if (b.type === 'tracks') return tr('adreelAsstBlkTracks', { title: tracks.map(t => t.title).join(', ') });
    if (b.type === 'bio') return tr(a.copyFrom ? 'adreelAsstBlkBioCopied' : 'adreelAsstBlkBioEmpty');
    if (b.type === 'testimonials') return tr(a.copyFrom ? 'adreelAsstBlkTestiCopied' : 'adreelAsstBlkTestiEmpty');
    if (b.type === 'photo') return tr('adreelAsstBlkPhoto', { file: b.file, size: b.size && currentUserIsAdmin ? b.size + ' %' : tr('adreelAsstFullSize') });
    return tr('adreelAsstBlkLink', { title: b.title, image: b.image || tr('adreelAsstNoImage') });
  };
  const lines = [tr(a.copyFrom ? 'adreelAsstBlkHeaderCopied' : 'adreelAsstBlkHeaderEmpty')].concat(a.blocks.map(line)).map((l, i) => (i + 1) + '. ' + l);
  if (a.background && a.background.file) lines.push(tr('adreelAsstBackground', { file: a.background.file, pct: Math.round((a.background.opacity || NEW_BG_IMAGE_OPACITY) * 100) }));
  return lines.join('\n');
}

// Crée l'AdReel (en mémoire, brouillon) et l'affiche. images : Map nom normalisé -> File. Renvoie l'id, ou null s'il n'a pas pu être créé.
function createAdReelFromAssistant(a, tracks, images) {
  const file = name => (name ? images.get(recipeFileKey(name)) || null : null);
  const main = a.copyFrom === 'main' ? adReels.find(x => x.id === 'main') : null;
  if (a.copyFrom === 'main' && !main) window.LayerPitchNotify.info(tr('adreelAsstNoMain'));
  const baseId = slug(a.name);
  let id = baseId;
  for (let n = 2; adReels.some(x => x.id === id); n++) id = baseId + '-' + n;
  const profile = { title: '', subtitle: '', bio: '', contactEmail: '', contactUrl: '', logo: null, photo: null, theme: Object.assign({}, DEFAULT_THEME) };
  const has = type => a.blocks.some(b => b.type === type);
  if (main && has('bio')) { profile.bio = main.profile.bio || ''; profile.photo = main.profile.photo || null; profile.photoOriginalName = main.profile.photoOriginalName || null; }
  // Tous les AdReels du compositeur commencent par l'en-tête (nom, accroche, logo) : on le pose toujours, rempli depuis le principal.
  if (main) ['title', 'subtitle', 'logo', 'logoOriginalName', 'contactEmail', 'contactUrl'].forEach(k => { if (main.profile[k]) profile[k] = main.profile[k]; });
  const bg = a.background && file(a.background.file);
  if (bg) { profile.theme.bgImageOriginalName = a.background.file; if (a.background.opacity) profile.theme.bgImageOpacity = a.background.opacity; }
  const sameTypeInMain = type => (main && main.blocks.find(b => b.type === type)) || null;
  const header = { id: genId(), type: 'header' };
  const mainHeader = sameTypeInMain('header');
  if (mainHeader && mainHeader.appearance) header.appearance = Object.assign({}, mainHeader.appearance);
  if (mainHeader && mainHeader.elementAppearance) header.elementAppearance = JSON.parse(JSON.stringify(mainHeader.elementAppearance));
  const blocks = [header];
  a.blocks.forEach(b => {
    if (['video', 'packs', 'contact', 'socials'].includes(b.type)) { // même copie que « Dupliquer » un AdReel
      const src = assistantMainBlock(b.type);
      if (src) blocks.push(buildBlocksForNewAdReel({ blocks: [src] }, true)[0]);
      return;
    }
    if (b.type === 'story') {
      if (assistantStoryOpen()) blocks.push({ id: genId(), type: 'story', trackId: tracks[0].id, endText: b.endText || '', steps: assistantStorySteps(b.steps, tracks[0]) });
      return;
    }
    const o = { id: genId(), type: b.type };
    if (b.type === 'text') { o.content = b.content; o.align = b.align || 'left'; if (b.title) o.title = b.title; }
    else if (b.type === 'photo') {
      const f = file(b.file);
      if (!f) return;
      o.align = b.align || 'center'; o.images = [{ file: null, originalFileName: b.file, pendingFile: f }];
      if (b.caption) o.caption = b.caption;
      if (b.size) { if (currentUserIsAdmin) o.size = b.size; else window.LayerPitchNotify.info(tr('adreelAsstPhotoSize')); } // même réserve que le curseur de taille de l'écran
    } else if (b.type === 'linkpreview') {
      if (!flagOpen('adreel_link_preview_block')) { window.LayerPitchNotify.info(tr('adreelAsstNoLinkFlag')); return; }
      Object.assign(o, { title: b.title, description: b.description || '', image: null, imageOriginalName: b.image || null, pendingFile: file(b.image), autoFit: true, fitMode: 'fill', fitColor: '#ffffff' });
    } else if (b.type === 'bio' || b.type === 'testimonials') { // même apparence que sur l'AdReel principal
      const src = sameTypeInMain(b.type);
      if (src && src.appearance) o.appearance = Object.assign({}, src.appearance);
      if (src && src.elementAppearance) o.elementAppearance = JSON.parse(JSON.stringify(src.elementAppearance));
    }
    blocks.push(o);
  });
  const ar = {
    id, label: a.name, blocks, profile, lang: a.lang || currentLang(),
    testimonials: (main && has('testimonials')) ? (main.testimonials || []).map(t => ({ ...t })) : [],
    trackIds: tracks.map(t => t.id), trackOverrides: {},
    allowIndexing: false, // jamais indexé à la création (27/10) ; au compositeur de le cocher
    logoPendingFile: null, photoPendingFile: null, themeBgImagePendingFile: bg || null,
    folderId: null,
  };
  adReels.push(ar);
  blocks.forEach(b => collapsedBlockIds.add(b.id));
  hasUnsavedEdits = true;
  trackBackstageEvent('adreel_add', { via: 'assistant' });
  switchAdReel(id);
  if (bg) { // mêmes réglages que le choix manuel d'une image de fond : textes lisibles dessus ; puis l'opacité dictée, s'il y en a une
    onNewThemeBgImage(bg);
    if (a.background.opacity) {
      handleThemeFieldChange('bgImageOpacity', a.background.opacity);
      document.getElementById('appThemeBgImageOpacity').value = a.background.opacity;
      document.getElementById('appThemeBgImageOpacityValue').textContent = Math.round(a.background.opacity * 100) + '%';
    }
  }
  openTab('content');
  return id;
}

// Après la création du morceau : montre ce qui sera créé, puis crée l'AdReel si le compositeur est d'accord.
async function offerAssistantAdreel(rawAdreel, tracks, imageFiles) {
  if (!rawAdreel) return null;
  const a = checkAdreelRecipe(rawAdreel, imageFiles.map(f => f.name)).adreel;
  if (!a || !tracks || !tracks.length) { window.LayerPitchNotify.error(tr('adreelAsstIgnored')); return null; }
  const taken = adReels.find(x => (x.label || x.id).trim().toLowerCase() === a.name.toLowerCase());
  const ok = await window.LayerPitchNotify.confirm(
    tr('adreelAsstConfirm', { name: a.name, lines: assistantAdreelSummary(a, tracks), taken: taken ? tr('adreelAsstTaken') : '' }),
    { okLabel: tr('adreelAsstCreate'), cancelLabel: tr('adreelAsstSkip') });
  if (!ok) return null;
  const images = new Map(imageFiles.map(f => [recipeFileKey(f.name), f]));
  const id = createAdReelFromAssistant(a, tracks, images);
  if (id) window.LayerPitchNotify.info(tr('adreelAsstDone', { name: a.name }));
  return id;
}
