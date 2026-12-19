// Retours d'Alexandre (19/12) : panneau Apparence réduit au thème, barre du haut sans « ← Projets » ni « Tutoriel », bandeaux fermables.
const fs = require('fs'), path = require('path');
let failures = 0;
const check = (l, c) => { console.log((c ? 'OK  ' : 'FAIL') + ' - ' + l); if (!c) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const ap = read('layerpitch-appearance.js'), shell = read('layerpitch-shell.js'), pj = read('projet.html'), i18n = read('layerpitch-i18n.js');
check('Apparence : plus de couleur de fond ni d\'image dans le panneau', !/lpApBg|lpApPick|appearanceBgColor|appearanceImagePick/.test(ap));
check('Apparence : le thème Jour / Nuit reste', /data-theme="light"/.test(ap) && /data-theme="dark"/.test(ap));
check('Apparence : plus de couleur, d\'image ni de décor d\'équipe (anciens réglages ignorés)', !/setOverride|lpWatermarkLayer|scaleImage|KEYS\.bg|KEYS\.image/.test(ap));
check('barre du haut : plus de « ← Projets »', !/pj-bar-back/.test(pj));
check('barre du haut : plus de bouton Tutoriel (déjà dans la colonne de gauche)', !/tutoriels\.html'\)\)\}">\$\{CAP_ICON\}/.test(shell));
check('bandeaux : ✕ sur visite, démo, copie de démo ; « Plus tard » sur la bienvenue', ['visit', 'demo', 'copy', 'welcome'].every(k => pj.includes(`bannerX('${k}')`) && pj.includes(`bannerClosed('${k}')`)));
check('bandeaux : fermeture retenue par Projet (session pour la bienvenue)', /lp_banner_closed:/.test(pj) && /kind === 'welcome' \? sessionStorage : localStorage/.test(pj));
check('textes « Plus tard » en FR et EN', /bannerLater: "Plus tard"/.test(i18n) && /bannerLater: "Later"/.test(i18n));
check('Moodboard : import en une vignette de la taille d\'une carte (plus de bande à trois zones)', !/tile3-cell|wide tile3/.test(pj) && /tileTitle_board/.test(pj) && /id="tileNote"/.test(pj));
check('taille des vignettes : curseur 50-100 % dans Apparence, lu par les grilles Moodboard et Images', /lpApThumb/.test(ap) && /setThumbSize/.test(ap) && /300px \* var\(--thumb-scale, 1\)/.test(pj) && /230px \* var\(--thumb-scale, 1\)/.test(pj) && /--thumb-max-mood/.test(pj) && /--thumb-max-mood/.test(ap));
check('texte du curseur en FR et EN', /appearanceThumbSize: "Taille des vignettes"/.test(i18n) && /appearanceThumbSize: "Thumbnail size"/.test(i18n));
check('Apparence : plus de bouton « Apparence » dans le menu « … » du Projet (ni dialogue de décor d\'équipe)', !/appearanceBtn|openAppearanceDialog|applyProjectAppearance|S\.appearance/.test(pj));
check('Apparence : contraste renforcé (classe lp-contrast, mémorisé), bouton dans le panneau', /lp-contrast/.test(ap) && /layerpitch_contrast/.test(ap) && /lpApContrast/.test(ap) && /appearanceContrast: "Contraste"/.test(i18n));
check('Apparence : dans le menu de la roue sur les pages à barre du haut, dans la colonne sinon', /id="lpGearAp"/.test(shell) && /window\.LayerPitchAppearance && !state\.header\) html \+= `<button type="button" class="lp-ap-btn"/.test(shell));
check('menu de la roue : plus de Boutique ni de Mes Adaptive OST', !/syncGearMenu|lpGearExtra/.test(shell));
check('menus déroulants du Projet : un clic ailleurs ou Échap les referme', /function closeDropdowns/.test(pj) && /details\.fb-dd\[open\], details\.pj-more\[open\]/.test(pj));
// « Fixer en haut » (19/12)
check('Fixer en haut : entrée du menu de la carte, punaise, rechargement des cartes fixées', /data-act="fix"/.test(pj) && /fixed-badge/.test(pj) && /async function loadFixed/.test(pj) && /await loadFixed\(\);\n  S\.myComposerId/.test(pj) && /fixedFirst\(sortAssets/.test(pj));
check('Fixer en haut : textes FR et EN, trace dans l\'activité', /fixTop: "Fixer en haut"/.test(i18n) && /fixTop: "Pin to top"/.test(i18n) && /act_asset_fixed:/.test(i18n));
{
  const src = pj.match(/const fixedIds = [^\n]*\nfunction fixedFirst[^\n]*\n/)[0];
  const S = { fixed: [{ sectionId: null, assetId: 'c' }, { sectionId: 's1', assetId: 'x' }, { sectionId: null, assetId: 'a' }] };
  const { fixedFirst } = new Function('S', src + 'return { fixedFirst };')(S);
  const list = ['a', 'b', 'c', 'd'].map(id => ({ id }));
  check('les cartes fixées passent en tête dans l\'ordre de fixation, les autres gardent leur ordre', fixedFirst(list, null).map(x => x.id).join('') === 'cabd');
  check('un autre Moodboard (dossier) a ses propres cartes fixées', fixedFirst([{ id: 'x' }, { id: 'y' }], 's1').map(x => x.id).join('') === 'xy' && fixedFirst(list, 's2').map(x => x.id).join('') === 'abcd');
  check('une carte fixée absente de la liste (filtrée) est ignorée', fixedFirst(list.filter(x => x.id !== 'c'), null).map(x => x.id).join('') === 'abd');
}
// Pastille du tchat replié par compte (19/12)
check('non-lus : repère serveur lu avant markProjectSeen, le plus récent des deux gagne', /S\.serverSeen = null;[\s\S]{0,260}PJ\.lastSeen\(projectId\)[\s\S]{0,200}markProjectSeen\(\);\n  await loadMessages/.test(pj) && /Math\.max\(t\(lastSeen\(\)\), t\(S\.serverSeen\)\)/.test(pj));
// « Ce que voit ce compte » (19/12)
{
  const adm = fs.readFileSync(path.join(__dirname, 'admin.html'), 'utf8'), apiAdm = fs.readFileSync(path.join(__dirname, 'api', 'admin.js'), 'utf8');
  check('fiche admin : bouton Voir par compte, panneau, appel de admin_account_view', /view-account-btn/.test(adm) && /async function showAccountView/.test(adm) && /admin_account_view/.test(apiAdm) && /getAccountView/.test(apiAdm));
  check('fiche admin : lecture seule (aucune écriture dans le panneau)', !/set_feature_released|\.update\(|\.insert\(/.test(adm.slice(adm.indexOf('async function showAccountView'), adm.indexOf('// ---- Comptes / suspension ----'))));
}
if (failures) { console.log(failures + ' échec(s)'); process.exit(1); }
console.log('Tout est bon.');
