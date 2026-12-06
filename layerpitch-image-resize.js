// LayerPitchImageResize — allège une image trop lourde AVANT son envoi (1/12) : un fond de 5000 × 5000 pesant 8,8 Mo
// partait tel quel et alourdissait la page publique. Côté le plus long ramené à 2000 px, format conservé (la
// transparence d'un logo PNG/WebP reste ; l'extension du fichier envoyé reste juste).
//
//   const bytes = await LayerPitchImageResize.shrink(bytes, contentType)   -> Uint8Array ou Blob, comme reçu
//
// Au moindre doute, le fichier d'origine est renvoyé tel quel : GIF, SVG, AVIF, image animée (APNG, WebP animé),
// image déjà légère, navigateur qui ne sait pas réécrire le format, résultat plus lourd que l'original, ou erreur.
// L'envoi n'échoue jamais à cause de l'allègement.
(function () {
  const MAX_SIDE = 2000;
  const LIGHT_ENOUGH = 1.5 * 1024 * 1024; // en dessous, une image qui tient dans MAX_SIDE n'est pas touchée
  const QUALITY = 0.85;
  const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  // Un PNG animé porte un bloc « acTL », un WebP animé un bloc « ANIM » : les redessiner n'en garderait que la première image.
  function isAnimated(u8, type) {
    const marker = type === 'image/png' ? 'acTL' : type === 'image/webp' ? 'ANIM' : null;
    if (!marker) return false;
    const head = u8.subarray(0, 65536);
    const codes = Array.from(marker, c => c.charCodeAt(0));
    for (let i = 0; i + 3 < head.length; i++) {
      if (head[i] === codes[0] && head[i + 1] === codes[1] && head[i + 2] === codes[2] && head[i + 3] === codes[3]) return true;
    }
    return false;
  }

  // Taille d'arrivée : jamais agrandie.
  function targetSize(width, height) {
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scaled: scale < 1 };
  }

  async function shrink(input, contentType) {
    try {
      if (!TYPES.includes(contentType) || typeof createImageBitmap !== 'function') return input;
      const isBlob = typeof Blob !== 'undefined' && input instanceof Blob;
      const u8 = isBlob ? new Uint8Array(await input.arrayBuffer()) : input;
      if (isAnimated(u8, contentType)) return input;
      const bitmap = await createImageBitmap(new Blob([u8], { type: contentType })); // orientation EXIF appliquée par défaut
      const size = targetSize(bitmap.width, bitmap.height);
      if (!size.scaled && u8.byteLength <= LIGHT_ENOUGH) { bitmap.close && bitmap.close(); return input; }
      const canvas = document.createElement('canvas');
      canvas.width = size.width; canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      bitmap.close && bitmap.close();
      const out = await new Promise(resolve => canvas.toBlob(resolve, contentType, QUALITY));
      // Un navigateur qui ne sait pas écrire ce format rend du PNG : on ne l'enverrait pas sous une autre extension.
      if (!out || out.type !== contentType || out.size >= u8.byteLength) return input;
      return isBlob ? out : new Uint8Array(await out.arrayBuffer());
    } catch (e) {
      console.warn('LayerPitch — image envoyée telle quelle (allègement impossible) :', e);
      return input;
    }
  }

  window.LayerPitchImageResize = { shrink, targetSize, isAnimated, MAX_SIDE };
})();
