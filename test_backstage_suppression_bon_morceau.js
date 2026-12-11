// Suppression d'un morceau (Backstage) : c'est le morceau choisi qui part, jamais un autre (bug 11/12 : choisir « Badlands » faisait sélectionner « Dungeon crawler »).
const { loadBackstage } = require('./scripts/test-harness.js');
(async () => {
  const dom = await loadBackstage({ scripts: ['layerpitch-i18n.js', 'layerpitch-notify.js', 'layerpitch-help.js', 'player.js'] });
  const { window } = dom; const doc = window.document;
  let failures = 0;
  const check = (l, c) => { console.log((c ? 'OK  ' : 'FAIL') + ' - ' + l); if (!c) failures++; };
  const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const real = window.LayerPitchNotify.confirm;
  window.LayerPitchNotify.confirm = (...a) => { const r = real(...a); setTimeout(() => click(doc.querySelector('#lpConfirmOverlay .lp-confirm-ok')), 0); return r; };
  const settle = () => new Promise(r => setTimeout(r, 30));
  const ev = c => window.eval(c);
  window.LayerPitchTracks = { deleteTrack: async () => ({ ok: true }) };
  for (let i = 0; i < 5; i++) click(doc.getElementById('btnAddLibraryTrack'));
  ev(`library[0].id='dc'; library[0].title='Dungeon crawler';
      library[1].id='bad'; library[1].title='Badlands'; library[1].folderId='f1';
      library[2].id='x2'; library[2].title='Autre dossier'; library[2].folderId='f1';
      library[3].id='z'; library[3].title='Zeta';
      library[4].id='bad2'; library[4].title='Badlands (copie)';
      libraryFolders = [{ id: 'f1', label: 'Dossier' }];
      manageLibrarySelectedId='dc'; renderLibrary();`);
  const rowOf = id => doc.querySelector(`#libraryMaster .seq-master-item[data-drag-id="${id}"]`);
  // 1) Sélection d'un morceau rangé dans un dossier
  click(rowOf('bad'));
  check('clic sur Badlands (dans un dossier) : Badlands sélectionné', ev('manageLibrarySelectedId') === 'bad');
  const btn = () => doc.querySelector('#libraryDetail [data-action="remove-track"]');
  check('le bouton Supprimer affiché vise Badlands', ev('library')[parseInt(btn().dataset.ti, 10)].id === 'bad');
  click(btn()); await settle();
  check('Badlands est le seul morceau supprimé', ev('library.map(t=>t.id).join()') === 'dc,x2,z,bad2');
  check('après suppression : le voisin affiché (Autre dossier) est sélectionné, pas le 1er morceau', ev('manageLibrarySelectedId') === 'x2');
  check('rien d\'autre supprimé en insistant : Supprimer vise le voisin, pas Dungeon crawler', ev('library')[parseInt(btn().dataset.ti, 10)].id === 'x2');
  // 2) Dernier morceau affiché retiré : le précédent affiché est sélectionné
  click(rowOf('z'));
  click(btn()); await settle();
  check('Zeta seul retiré', ev('library.map(t=>t.id).join()') === 'dc,x2,bad2');
  check('dernier de la liste retiré : le précédent affiché est sélectionné', ev('manageLibrarySelectedId') === 'bad2');
  // 3) Retrait d'un morceau NON affiché : la sélection ne bouge pas
  ev("manageLibrarySelectedId = 'dc'; renderLibrary();");
  const other = [...doc.querySelectorAll('[data-action="remove-track"]')];
  check('un seul morceau affiché à la fois', other.length === 1 && ev('library')[parseInt(other[0].dataset.ti, 10)].id === 'dc');
  process.exit(failures ? 1 : 0);
})();
