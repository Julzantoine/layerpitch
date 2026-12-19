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
if (failures) { console.log(failures + ' échec(s)'); process.exit(1); }
console.log('Tout est bon.');
