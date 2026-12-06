// Case « Couches libres » d'une section du layering vertical randomisé (30/11) : admin seulement, masque tempo et
// repères, et le réglage est bien repris dans l'aperçu (les copies champ par champ oublient facilement un champ).
const { loadBackstage } = require('./scripts/test-harness.js');

(async () => {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-help.js', 'player.js'] });
  const { window } = dom;
  const doc = window.document;
  let failures = 0;
  function check(label, cond) { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; }
  const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const setValue = (el, value) => { el.value = value; el.dispatchEvent(new window.Event('input', { bubbles: true })); };
  const q = sel => doc.querySelector(sel);
  const box = () => q('input[data-section-field="freeLayers"]');
  const openSection = () => {
    click(q('[data-action="add-section"]'));
    click(q('[data-action="select-seq-slot"][data-si="0"]'));
  };

  click(q('#btnAddLibraryTrack'));
  setValue(q('#libraryContainer select[data-field="mode"][data-ti="0"]'), 'vertical-random');
  openSection();
  check('non-admin : pas de case « Couches libres »', !box());

  window.eval("currentUserIsAdmin = true; myFlags = new Proxy({}, { get: () => true }); renderLibrary();");
  check('admin : la case est proposée', !!box() && !box().checked);
  const bpm = () => q('input[data-section-field="bpm"]');
  check('tempo visible tant que la case n\'est pas cochée', !bpm().closest('[style*="display:none"]'));
  box().checked = true;
  box().dispatchEvent(new window.Event('input', { bubbles: true }));
  box().dispatchEvent(new window.Event('change', { bubbles: true }));
  check('cochée : le réglage est gardé après le re-rendu', box().checked);
  check('cochée : tempo et repères masqués', !!bpm().closest('[style*="display:none"]'));
  check('les pools restent affichés', !!q('[data-role="vrsPools"]') && !q('[data-role="vrsPools"]').closest('[style*="display:none"]'));
  check('l\'aperçu reçoit le réglage', window.eval('buildPreviewTrack(library[0]).sections.some(s => s.freeLayers === true)'));

  const field = k => q(`[data-pool-alt-field="${k}"]`);
  const type = (el, v) => { el.value = v; el.dispatchEvent(new window.Event('input', { bubbles: true })); el.dispatchEvent(new window.Event('change', { bubbles: true })); };
  check('variation vide : choix de la durée du silence', !!field('silenceMode') && !!field('silenceMin') && !field('silenceMax'));
  type(field('silenceMode'), 'range');
  check('« Entre deux valeurs » : deux champs', !!field('silenceMin') && !!field('silenceMax'));
  type(field('silenceMin'), '2,5');
  type(field('silenceMax'), '8');
  check('l\'aperçu reçoit les durées (virgule acceptée)', window.eval('JSON.stringify(buildPreviewTrack(library[0]).sections[0].pools[0].alternatives[0].silence)') === '{"mode":"range","min":2.5,"max":8}');

  // Poids par variation (30/11)
  check('admin : champ « Poids » proposé, vide par défaut', !!field('weight') && field('weight').value === '');
  type(field('weight'), '250');
  check('poids borné à 100 et repris dans l\'aperçu', window.eval('buildPreviewTrack(library[0]).sections[0].pools[0].alternatives[0].weight') === 100);
  type(field('weight'), '');
  check('poids effacé : retour au défaut', window.eval('buildPreviewTrack(library[0]).sections[0].pools[0].alternatives[0].weight') === null);
  window.eval("currentUserIsAdmin = false; renderLibrary();");
  check('non-admin : pas de champ « Poids »', !field('weight'));

  window.close();
  if (failures) { console.log(failures + ' échec(s)'); process.exit(1); }
  console.log('Tout est bon.');
  process.exit(0);
})();
