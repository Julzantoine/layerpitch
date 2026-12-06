// Dépôt groupé : ni le titre du morceau ni les libellés ne gardent les indications de tempo/mesures lues dans les noms.
const { loadBackstage } = require('./scripts/test-harness.js');

(async () => {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-help.js', 'player.js'] });
  const { window } = dom;
  const doc = window.document;
  let failures = 0;
  function check(label, cond) { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; }
  const q = sel => doc.querySelector(sel);
  function drop(el, files) {
    const dt = { files, types: ['Files'] };
    for (const type of ['dragover', 'drop']) {
      const ev = new window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'dataTransfer', { value: dt });
      el.dispatchEvent(ev);
    }
  }
  const F = name => new window.File([new Uint8Array(8)], name, { type: 'audio/wav' });

  q('#btnAddLibraryTrack').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const select = q('#libraryContainer select[data-field="mode"][data-ti="0"]');
  select.value = 'vertical';
  select.dispatchEvent(new window.Event('input', { bubbles: true }));
  const target = q('#libraryContainer [data-role="modeMaster"]');
  drop(target, ['Foret_Basse_120bpm_16M.wav', 'Foret_Cordes_120bpm_16M.wav'].map(F));
  const track = window.eval('library[0]');

  check('titre du morceau sans tempo ni mesures', track.title === 'Foret_Basse');
  check('libellés des couches sans tempo ni mesures', track.layers.map(l => l.label).join('|') === 'Foret_Basse|Foret_Cordes');
  check('nom fait des seuls jetons : conservé plutôt que vide', window.eval("titleFromFilenameStrippingHints('120bpm.wav')") === '120bpm');

  console.log(failures ? failures + ' échec(s)' : 'Tout est OK');
  process.exit(failures ? 1 : 0);
})();
