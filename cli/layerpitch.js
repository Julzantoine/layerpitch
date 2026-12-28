#!/usr/bin/env node
// layerpitch — programme local d'import par assistant (pièce 2 du chantier MCP, 3/11).
//   layerpitch login <jeton>                 enregistre le jeton créé dans Mon compte → Connecter un assistant
//   layerpitch import <dossier> [options]    dépose les .wav du dossier dans la zone d'attente de ton compte LayerPitch
//     --adreel adreel.json                   AdReel à créer avec le morceau (blocs, images du dossier, texte du lien)
//     --settings fiche.json                  réglages dictés par le compositeur (voir help)
//   layerpitch logout                        oublie le jeton
//   layerpitch help [--lang fr|en]           le guide destiné à l'assistant IA (cli/guide.*.md)
// Options d'import : --title "Nom"  --mode vertical|vertical-random|sequential|embranchement-vertical|static  --yes  --dry-run
// --mode est obligatoire pour envoyer, sauf si le nom du dossier dit la structure ou s'il n'y a qu'un fichier : une devinette
// tirée des noms n'est jamais envoyée sans que le compositeur l'ait confirmée (règle du 11/10).
// Ce que le programme fait, et SEULEMENT cela : lit les .wav posés directement dans le dossier (pas les sous-dossiers, pas
// les raccourcis), les envoie à LayerPitch, rien d'autre. Il n'exécute aucune commande, ne lit rien d'autre sur la machine,
// ne publie rien : le morceau se construit dans le Backstage, quand TU ouvres « Imports en attente ».
// Zéro dépendance (Node 18+). Le jeton est gardé dans ~/.layerpitch/credentials.json (droits 0600) ou dans LAYERPITCH_TOKEN.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const readline = require('readline');
const engine = require('../layerpitch-import-engine.js');
const GUIDES = Object.fromEntries(['fr', 'en'].map((l) => [l, fs.readFileSync(path.join(__dirname, 'guide.' + l + '.md'), 'utf8')]));

const VERSION = '0.5.0';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DEFAULT_API = 'https://ypygllyjfynrnvapufow.supabase.co/functions/v1/assistant-import';
const MAX_FILE_BYTES = 150 * 1024 * 1024;
const MAX_FILES = 60;
const MODES = ['vertical', 'vertical-random', 'sequential', 'embranchement-vertical', 'static'];
const TOKEN_RE = /^lpa_[0-9a-f]{64}$/;
const credDir = path.join(os.homedir(), '.layerpitch');
const credFile = path.join(credDir, 'credentials.json');
const WHY = {
  name: 'le nom du dossier le dit', transitions: 'des transitions portent le numéro des boucles', transitionsUnclear: 'transitions présentes, rôle pas clair',
  intensity: 'les noms parlent d\'intensité', variants: 'des alternatives numérotées existent', introOutro: 'une intro / une outro sont présentes',
  single: 'un seul fichier', default: 'aucun indice dans les noms : couches par défaut',
};
const MODE_LABEL = { vertical: 'couches (vertical)', 'vertical-random': 'couches aléatoires', sequential: 'séquentiel', 'embranchement-vertical': 'embranchement', static: 'statique (un seul fichier)' };

const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f]/g, '?');
const die = (msg, code = 1) => { console.error('✗ ' + msg); process.exit(code); };

function readToken() {
  const env = process.env.LAYERPITCH_TOKEN;
  if (env) return env.trim();
  try { return (JSON.parse(fs.readFileSync(credFile, 'utf8')).token || '').trim(); } catch { return ''; }
}

const isLocalHost = (h) => ['localhost', '127.0.0.1', '[::1]'].includes(h);

function apiUrl(opts) {
  const raw = opts.api || process.env.LAYERPITCH_API || DEFAULT_API;
  let u; try { u = new URL(raw); } catch { die('Adresse de la porte invalide.'); }
  if (u.protocol !== 'https:' && !(isLocalHost(u.hostname) && u.protocol === 'http:')) die('La porte doit être en https.');
  return u;
}

// Appel JSON à la porte. Le jeton ne part que dans l'en-tête Authorization, jamais dans l'adresse.
function callOnce(u, token, body) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(Object.assign({ program_version: VERSION }, body)));
    const lib = u.protocol === 'https:' ? https : require('http');
    const req = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, Authorization: 'Bearer ' + token } }, (res) => {
      let buf = ''; res.on('data', (c) => { buf += c; if (buf.length > 1e6) req.destroy(); });
      res.on('end', () => { let j = {}; try { j = JSON.parse(buf); } catch { /* réponse non JSON */ } resolve({ status: res.statusCode, body: j, retryAfter: Number(res.headers['retry-after']) || 0 }); });
    });
    req.on('error', reject); req.setTimeout(60000, () => req.destroy(new Error('délai dépassé')));
    req.end(data);
  });
}

// Trop d'appels à la minute (gros import) : attendre le délai demandé puis réessayer. Les blocages longs (10 min, 1 h) ne sont pas attendus.
async function call(u, token, body) {
  for (let attempt = 0; ; attempt++) {
    const r = await callOnce(u, token, body);
    if (r.status !== 429 || !r.retryAfter || r.retryAfter > 60 || attempt >= 2) return r;
    console.log(`\n  (trop d'appels : nouvel essai dans ${r.retryAfter} s)`);
    await new Promise((res) => setTimeout(res, (r.retryAfter + 1) * 1000));
  }
}

// Envoi d'un fichier vers l'adresse pré-signée, en flux (le fichier n'est jamais chargé entièrement en mémoire).
// Le type est SIGNÉ dans l'adresse d'envoi : il doit être celui que la porte a signé (selon l'extension), sinon le stockage refuse (403).
const CONTENT_TYPES = { wav: 'audio/wav', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const contentTypeOf = (name) => CONTENT_TYPES[String(name).split('.').pop().toLowerCase()] || 'audio/wav';
function putFile(uploadUrl, file, size, localDoor, contentType) {
  return new Promise((resolve, reject) => {
    const u = new URL(uploadUrl);
    // http : seulement pour des essais sur la machine, porte et adresse d'envoi toutes deux locales.
    const local = localDoor && u.protocol === 'http:' && isLocalHost(u.hostname);
    if (u.protocol !== 'https:' && !local) return reject(new Error('adresse d\'envoi non sécurisée, refusée'));
    const req = (local ? require('http') : https).request(u, { method: 'PUT', headers: { 'Content-Type': contentType || 'audio/wav', 'Content-Length': size } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.setTimeout(30 * 60 * 1000, () => req.destroy(new Error('délai dépassé')));
    const rs = fs.createReadStream(file); rs.on('error', reject); rs.pipe(req);
  });
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--yes' || a === '-y') out.yes = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--title' || a === '--mode' || a === '--api' || a === '--lang' || a === '--settings' || a === '--adreel') out[a.slice(2)] = argv[++i];
    else if (a.startsWith('--')) die('Option inconnue : ' + clean(a));
    else out._.push(a);
  }
  return out;
}

// Seuls les .wav posés directement dans le dossier, fichiers ordinaires (jamais un raccourci/lien symbolique).
function scanFolder(dir) {
  let st; try { st = fs.lstatSync(dir); } catch { die('Dossier introuvable : ' + clean(dir)); }
  if (!st.isDirectory()) die('Ce n\'est pas un dossier : ' + clean(dir));
  const files = [], skipped = [], images = [];
  for (const name of fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))) {
    if (name.startsWith('.')) continue;
    const full = path.join(dir, name);
    const s = fs.lstatSync(full);
    if (!s.isFile()) { if (/\.wav$/i.test(name)) skipped.push([name, 'raccourci ou dossier, ignoré']); continue; }
    if (engine.ADREEL_IMAGE_RE.test(name)) { if (s.size >= 1 && s.size <= MAX_IMAGE_BYTES) images.push({ name, size: s.size, full }); else skipped.push([name, s.size ? 'image de plus de 10 Mo' : 'fichier vide']); continue; }
    if (!/\.wav$/i.test(name)) { if (/\.(mp3|flac|aiff?|ogg|m4a)$/i.test(name)) skipped.push([name, 'pas du WAV : convertis-le d\'abord (la conversion automatique viendra plus tard)']); continue; }
    if (s.size < 1) { skipped.push([name, 'fichier vide']); continue; }
    if (s.size > MAX_FILE_BYTES) { skipped.push([name, 'plus de 150 Mo']); continue; }
    files.push({ name, size: s.size, full });
  }
  return { files, skipped, images };
}

const ask = (q) => new Promise((res) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); res(a.trim()); }); });
const mb = (n) => (n / 1048576).toFixed(1) + ' Mo';

// Fiche de réglages : un petit fichier JSON écrit par l'assistant, contrôlé par les mêmes règles que le Backstage.
function readRecipe(file, mode, names) {
  let raw;
  try {
    const s = fs.lstatSync(file);
    if (!s.isFile() || s.size > 20000) die('La fiche de réglages doit être un petit fichier JSON (20 Ko au plus).');
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) { die('Fiche de réglages illisible : ' + clean(e.message)); }
  const { errors, recipe } = engine.checkRecipe(mode, raw, names);
  if (errors.length) die('Fiche de réglages refusée :\n' + errors.map((x) => '  · ' + clean(x)).join('\n'));
  return recipe;
}

// Récapitulatif des couches additives : TOUS les réglages possibles, avec la valeur qui sera prise -- c'est ainsi que le
// compositeur découvre ce qu'il peut demander. « habituel » : réglage de l'application, repris si rien n'est dicté.
// Récapitulatif d'un embranchement : boucles, transitions et réglages, avec la valeur qui sera prise.
function embranchementRecap(recipe, files) {
  const r = recipe || {};
  const guessed = engine.pairLoopsWithTransitions(files);
  const loops = r.loops || (guessed.pairs.length ? guessed.pairs : files.map((f) => ({ loop: f }))).map((p) => ({
    file: engine.recipeFileKey(p.loop.name), transition: p.transition ? engine.recipeFileKey(p.transition.name) : undefined,
  }));
  const start = loops.find((l) => l.initial) || loops[0];
  const SWITCH = { immediate: 'immédiate', beat: 'au prochain temps', bar: 'à la prochaine mesure' };
  const UNIT = { beats: 'temps', bars: 'mesures', seconds: 'secondes' };
  return ['Fiche du morceau (embranchement)' + (r.loops ? '' : ' — boucles et transitions devinées dans les noms, à confirmer'),
    ...loops.map((l, i) => '  ' + (i + 1) + '. ' + clean(l.name || engine.titleFromFilenameStrippingHints(l.file)) + '  ← ' + clean(l.file)
      + (l === start ? '  [départ]' : '')
      + '\n       transition : ' + (l.transition ? clean(l.transition) : 'aucune')
      + ' · bascule (switch) : ' + (l.switch ? SWITCH[l.switch] : 'immédiate (habituel)')
      + ' · coupure (cut) : ' + (l.cut === 'hard' ? 'nette' : l.cut === 'fade' ? 'fondu' : 'fondu (habituel)')
      + (l.bars ? ' · ' + l.bars + ' mesures' : '')
      + (l.detour ? ' · détour (' + (l.detourMode === 'loop' ? 'bouclé' : 'une fois') + ')' : '')
      + (l.autoReturn ? ' · retour automatique après ' + l.autoReturn.after + ' ' + UNIT[l.autoReturn.unit] : '')),
    '  tempo (bpm) : ' + (r.bpm || '120 (habituel)') + ' · temps par mesure (beatsPerBar) : ' + (r.beatsPerBar || '4 (habituel)'),
    '  volume harmonisé (normalizeVolume) : ' + (r.normalizeVolume ? 'oui' : 'non' + (r.normalizeVolume === undefined ? ' (habituel)' : '')),
    '  description : ' + (r.description ? clean(r.description) : 'aucune (habituel)') + ' · mots-clés (tags) : ' + (r.tags ? clean(r.tags.join(', ')) : 'aucun (habituel)') + ' · note : ' + (r.note ? clean(r.note) : 'aucune (habituel)')].join('\n');
}

// Récapitulatif d'un séquentiel ou d'un tirage au sort : les groupes, l'intro, l'outro et les réglages, avec la valeur prise.
function groupedRecap(mode, recipe, files) {
  const r = recipe || {};
  const seq = mode === 'sequential';
  const key = seq ? 'slots' : 'pools';
  const guess = seq ? engine.groupFilesBySequentialSlot(files) : engine.groupFilesByNameFamily(files, true);
  const groups = r[key] || guess.groups.map((g) => ({ name: g.label, files: g.files.map((f) => engine.recipeFileKey(f.name)) }));
  const solo = (k) => (r[key] ? r[k] : guess[k] && engine.recipeFileKey(guess[k].name));
  return ['Fiche du morceau (' + MODE_LABEL[mode] + ')' + (r[key] ? '' : ' — groupes devinés dans les noms, à confirmer'),
    '  intro : ' + (solo('intro') ? clean(solo('intro')) : 'aucune'),
    ...groups.map((g, i) => '  ' + (i + 1) + '. ' + (seq ? 'étape ' : 'groupe ') + '« ' + clean(g.name) + ' » : ' + clean(g.files.join(', '))
      + (seq ? ' · coupure (cut) : ' + (g.cut === 'hard' ? 'nette' : g.cut === 'fade' ? 'fondu' : 'fondu (habituel)')
        + ' · pas deux fois de suite la même variante (noRepeat) : ' + (g.noRepeat === false ? 'non' : 'oui' + (g.noRepeat === undefined ? ' (habituel)' : '')) + (g.bpm ? ' · ' + g.bpm + ' BPM' : '')
        : ' · silence possible (silent) : ' + (g.silent ? 'oui' : 'non' + (g.silent === undefined ? ' (habituel)' : '')))),
    '  outro : ' + (solo('outro') ? clean(solo('outro')) : 'aucune'),
    ...(seq ? [] : ['  couches libres (freeLayers) : ' + (r.freeLayers ? 'oui' : 'non' + (r.freeLayers === undefined ? ' (habituel)' : ''))]),
    '  tempo (bpm) : ' + (r.bpm || 'habituel, ou lu dans les noms') + ' · temps par mesure (beatsPerBar) : ' + (r.beatsPerBar || '4 (habituel)')
      + (seq ? '' : ' · boucle : ' + (r.loopEndBar ? 'mesures ' + ((r.introBars || 0) + 1) + ' à ' + r.loopEndBar : 'habituelle')),
    '  volume harmonisé (normalizeVolume) : ' + (r.normalizeVolume ? 'oui' : 'non' + (r.normalizeVolume === undefined ? ' (habituel)' : '')),
    '  description : ' + (r.description ? clean(r.description) : 'aucune (habituel)') + ' · mots-clés (tags) : ' + (r.tags ? clean(r.tags.join(', ')) : 'aucun (habituel)') + ' · note : ' + (r.note ? clean(r.note) : 'aucune (habituel)')].join('\n');
}

function staticRecap(recipe, files) {
  const r = recipe || {};
  const loop = r.loop === undefined ? 'non (habituel)' : r.loop ? 'oui' : 'non';
  const quantized = r.loopEngine === 'quantized' || (!r.loopEngine && !!r.loopEndBar);
  return ['Fiche du morceau (statique)',
    '  fichier : ' + clean(files[0].name),
    '  en boucle (loop) : ' + loop + (r.loop ? ' · mode (loopEngine) : ' + (quantized ? 'quantifié' : 'simple' + (r.loopEngine ? '' : ' (habituel)')) : ''),
    ...(quantized ? ['  boucle : ' + (r.loopEndBar ? 'mesures ' + ((r.introBars || 0) + 1) + ' à ' + r.loopEndBar : 'jusqu\'à la fin du fichier') + ' · nombre de tours (loopCount) : ' + (r.loopCount || 'infini (habituel)')] : []),
    '  tempo (bpm) : ' + (r.bpm || 'habituel, ou lu dans le nom') + ' · temps par mesure (beatsPerBar) : ' + (r.beatsPerBar || '4 (habituel)'),
    '  volume harmonisé (normalizeVolume) : ' + (r.normalizeVolume ? 'oui' : 'non' + (r.normalizeVolume === undefined ? ' (habituel)' : '')),
    '  description : ' + (r.description ? clean(r.description) : 'aucune (habituel)') + ' · mots-clés (tags) : ' + (r.tags ? clean(r.tags.join(', ')) : 'aucun (habituel)') + ' · note : ' + (r.note ? clean(r.note) : 'aucune (habituel)')].join('\n');
}

// Fiche d'AdReel lue et contrôlée avec les mêmes règles que le Backstage.
function readAdreel(file, imageNames) {
  let raw;
  try {
    const s = fs.lstatSync(file);
    if (!s.isFile() || s.size > 30000) die('La fiche d\'AdReel doit être un petit fichier JSON (30 Ko au plus).');
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) { die('Fiche d\'AdReel illisible : ' + clean(e.message)); }
  const { errors, adreel } = engine.checkAdreelRecipe(raw, imageNames);
  if (errors.length) die('Fiche d\'AdReel refusée :\n' + errors.map((x) => '  · ' + clean(x)).join('\n'));
  return adreel;
}
// Ce que fera le Backstage, bloc par bloc, dans l'ordre de la page : à montrer en entier avant tout envoi.
function adreelRecap(a, trackTitle) {
  const BLOCK = {
    story: (b) => 'histoire guidée sur « ' + trackTitle + ' » : ' + b.steps.map((s, i) => (i + 1) + ') ' + s.text + (s.level ? ' [couche/boucle ' + s.level + ']' : '') + (s.sequence ? ' [emplacement ' + s.sequence + ']' : '') + (s.button ? ' (bouton « ' + s.button + ' »)' : '')).join(' ; ') + (b.endText ? ' ; fin : ' + b.endText : ''),
    video: () => 'les vidéos (reprises de l\'AdReel principal)', packs: () => 'les packs (repris de l\'AdReel principal)', contact: () => 'le contact (repris de l\'AdReel principal)', socials: () => 'les réseaux (repris de l\'AdReel principal)',
    text: (b) => 'texte' + (b.title ? ' « ' + b.title + ' »' : '') + ' : « ' + b.content + ' »' + (b.align ? ' (' + b.align + ')' : ''),
    tracks: () => 'les morceaux : « ' + trackTitle + ' »',
    bio: () => 'la bio' + (a.copyFrom ? ' (copiée de l\'AdReel principal)' : ' (vide : aucune source indiquée)'),
    testimonials: () => 'les témoignages' + (a.copyFrom ? ' (copiés de l\'AdReel principal)' : ' (vides : aucune source indiquée)'),
    photo: (b) => 'image « ' + b.file + ' »' + (b.size ? ', taille ' + b.size + ' %' : ', pleine taille (habituel)') + (b.caption ? ', légende « ' + b.caption + ' »' : ''),
    linkpreview: (b) => 'aperçu du lien : titre « ' + b.title + ' »' + (b.description ? ', description « ' + b.description + ' »' : ', pas de description') + (b.image ? ', image « ' + b.image + ' »' : ', pas d\'image'),
  };
  return ['AdReel « ' + a.name + ' » (créé en brouillon, tu le vérifies avant de publier)',
    '  langue : ' + (a.lang || 'celle du Backstage (habituel)'),
    '  Blocs, de haut en bas :',
    ...a.blocks.map((b, i) => '    ' + (i + 1) + '. ' + clean(BLOCK[b.type](b))),
    '  filigrane (image de fond, background) : ' + (a.background ? clean((a.background.file || '?') + ' à ' + Math.round((a.background.opacity || 0.15) * 100) + ' % d\'opacité' + (a.background.opacity ? '' : ' (habituel)')) : 'aucun (habituel)'),
    '  Non réglable ici : couleurs, polices, adresse personnalisée, en-tête.'].join('\n');
}

function verticalRecap(recipe, files) {
  const r = recipe || {};
  const hint = files.map((f) => engine.parseAudioFilenameHints(f.name)).find((h) => h.bpm) || {};
  const layers = r.layers || files.map((f) => ({ file: engine.recipeFileKey(f.name) }));
  const line = (label, given, usual, fromNames) => '  · ' + label + ' : ' + (given !== undefined && given !== null ? clean(given)
    : fromNames ? fromNames + ' (lu dans les noms, à confirmer dans le Backstage)' : usual + ' (habituel)');
  const slider = r.control === 'slider';
  const entry = slider ? (r.sliderPoints || layers.slice(1).map((_, i) => Math.round(((i + 1) * 100) / layers.length))) : null;
  const quantized = r.loopEngine === 'quantized' || (!r.loopEngine && !!r.loopEndBar);
  const engineName = quantized ? 'quantifié (au tempo, queue de fin superposée)' : r.loopEngine && 'simple (le fichier entier repart, coupure nette)';
  const onlyQuantized = quantized ? '' : ', quantifié seulement';
  return ['Fiche du morceau (couches additives)',
    '  Couches, de la première à la dernière :',
    ...layers.map((l, i) => '    ' + (i + 1) + '. ' + clean(l.name || engine.titleFromFilenameStrippingHints(l.file)) + '  ← ' + clean(l.file)),
    line('commande de l\'auditeur (control)', r.control && (slider ? 'curseur' : 'boutons'), 'boutons'),
    ...(slider ? [
      line('nom du curseur (sliderLabel)', r.sliderLabel, 'Intensité'),
      line('entrée de chaque couche après la première, en % (sliderPoints)', r.sliderPoints && r.sliderPoints.join(', '), entry.join(', ')),
      line('position de départ en % (sliderStart)', r.sliderStart, '100'),
    ] : []),
    line('mode de bouclage (loopEngine)', engineName,
      hint.bars ? 'simple, sauf si tu confirmes dans le Backstage la boucle lue dans les noms' : 'simple (le fichier entier repart, coupure nette)'),
    line('tempo (bpm)', r.bpm, 'aucun', hint.bpm),
    line('mesures par temps (beatsPerBar)', r.beatsPerBar, '4'),
    ...(r.loopEngine === 'simple' ? [] : [
      line('intro non bouclée, en mesures (introBars' + onlyQuantized + ')', r.introBars, 'aucune'),
      line('dernière mesure de la boucle (loopEndBar' + onlyQuantized + ')', r.loopEndBar, 'fin du fichier', hint.bars),
      line('nombre de tours (loopCount' + onlyQuantized + ')', r.loopCount && (r.loopCount === 'infinite' ? 'illimité' : r.loopCount), 'illimité'),
    ]),
    line('égalisation du volume (normalizeVolume)', r.normalizeVolume === undefined ? undefined : (r.normalizeVolume ? 'oui' : 'non'), 'non'),
    line('description', r.description, 'aucune'),
    line('mots-clés (tags)', r.tags && r.tags.join(', '), 'aucun'),
    line('note pour le studio (note)', r.note, 'aucune'),
  ].join('\n');
}

async function cmdImport(args) {
  const dir = path.resolve(args._[1] || die('Indique le dossier : layerpitch import <dossier>'));
  const { files, skipped, images } = scanFolder(dir);
  if (!files.length) die('Aucun fichier .wav directement dans ce dossier.');
  if (files.length + images.length > MAX_FILES) die(`Trop de fichiers (${files.length}, maximum ${MAX_FILES} par import).`);
  const folderName = path.basename(dir);
  let guess = engine.guessFolderStructure(folderName, files);
  if (args.mode) {
    if (!MODES.includes(args.mode)) die('Mode inconnu. Choix : ' + MODES.join(', '));
    if (args.mode === 'static' && files.length > 1) die('« static » ne vaut que pour un dossier d\'un seul fichier.');
    guess = { mode: args.mode, why: 'chosen' };
  }
  const toConfirm = !['chosen', 'name', 'single'].includes(guess.why);
  const total = files.reduce((a, f) => a + f.size, 0);
  const names = files.map((f) => f.name);
  let recipe = null;
  if (args.settings) {
    if (toConfirm) die('Confirme d\'abord la structure avec --mode, puis donne la fiche de réglages.');
    recipe = readRecipe(args.settings, guess.mode, names);
  }
  let adreel = null;
  if (args.adreel) {
    if (toConfirm) die('Confirme d\'abord la structure avec --mode, puis donne la fiche d\'AdReel.');
    adreel = readAdreel(args.adreel, images.map((i) => i.name));
  }
  const used = adreel ? engine.adreelImageFiles(adreel) : [];
  const sendImages = images.filter((i) => used.includes(engine.recipeFileKey(i.name)));
  const uploadList = files.concat(sendImages);

  console.log(`\nDossier : ${clean(folderName)} — ${files.length} fichier(s), ${mb(total)}`);
  files.forEach((f) => console.log('  · ' + clean(f.name) + '  (' + mb(f.size) + ')'));
  images.forEach((i) => console.log('  ' + (sendImages.includes(i) ? '🖼 ' : '· ') + clean(i.name) + '  (' + mb(i.size) + ', image' + (sendImages.includes(i) ? ', sera envoyée' : ', pas utilisée par la fiche') + ')'));
  skipped.forEach(([n, why]) => console.log('  ✗ ' + clean(n) + ' — ' + why));
  console.log(`Structure proposée : ${MODE_LABEL[guess.mode]} (${guess.why === 'chosen' ? 'choisie par toi' : WHY[guess.why] || guess.why})`);
  if (toConfirm) console.log('  → ce n\'est qu\'une suggestion : demande au compositeur, puis envoie avec --mode ' + MODES.join('|') + '.');
  if (engine.RECIPE_MODES.includes(guess.mode)) console.log('\n' + (guess.mode === 'vertical' ? verticalRecap(recipe, files) : guess.mode === 'embranchement-vertical' ? embranchementRecap(recipe, files) : guess.mode === 'static' ? staticRecap(recipe, files) : groupedRecap(guess.mode, recipe, files)));
  if (adreel) console.log('\n' + adreelRecap(adreel, (args.title || folderName).slice(0, 120)));
  if (args.dryRun) { console.log('\n(essai à blanc : rien n\'a été envoyé)'); return; }
  const token = readToken();
  if (!TOKEN_RE.test(token)) die('Pas de jeton. Crée-le dans LayerPitch (Mon compte → Connecter un assistant), puis : layerpitch login <jeton>');
  if (toConfirm) die('Structure à confirmer avant l\'envoi : relance avec --mode (' + MODES.join(', ') + ').');
  if (!args.yes) {
    if (!process.stdin.isTTY) die('Pas de terminal pour confirmer : relance avec --yes si tu es d\'accord avec ce qui précède.');
    const a = await ask('\nEnvoyer ces fichiers dans ta zone d\'attente LayerPitch ? (o/N) ');
    if (!/^(o|oui|y|yes)$/i.test(a)) { console.log('Annulé.'); return; }
  }

  const u = apiUrl(args);
  const title = (args.title || folderName).slice(0, 120);
  const plan = { version: 1, source: 'cli ' + VERSION, folder: folderName.slice(0, 120), mode: guess.mode, why: guess.why, order: names };
  if (recipe) plan.settings = recipe;
  if (adreel) plan.adreel = adreel;
  const begin = await call(u, token, { action: 'begin_import', title, plan, files: uploadList.map((f) => ({ name: f.name, size: f.size })) });
  if (begin.status !== 200) return explain(begin);
  const uploads = begin.body.uploads;
  const importId = begin.body.import_id;
  // Tout échec après ce point annule l'envoi : un import à moitié envoyé compterait dans les imports en attente.
  const giveUp = async (msg) => {
    let cancelled = false;
    try { cancelled = (await call(u, token, { action: 'cancel_import', import_id: importId })).status === 200; } catch { /* hors ligne */ }
    die(clean(msg) + (cancelled ? ' Envoi annulé : rien n\'est resté en attente.' : ' L\'envoi n\'a pas pu être annulé : écarte-le dans le Backstage (« Imports en attente »).'));
  };
  const onInterrupt = () => { giveUp('Interrompu.'); };
  process.once('SIGINT', onInterrupt);
  try {
    // La porte renvoie les fichiers dans l'ordre envoyé ; on recoupe par nom nettoyé + taille pour ne rien confondre.
    for (let i = 0; i < uploadList.length; i++) {
      const f = uploadList[i], up = uploads[i];
      if (!up || up.size !== f.size) return await giveUp('Réponse de la porte inattendue.');
      process.stdout.write(`  ↑ ${clean(f.name)} … `);
      const code = await putFile(up.upload_url, f.full, f.size, isLocalHost(u.hostname), contentTypeOf(f.name));
      if (code < 200 || code >= 300) return await giveUp(`Envoi refusé (${code}).`);
      const done = await call(u, token, { action: 'complete_file', import_id: importId, file_id: up.file_id });
      if (done.status !== 200) { console.log('✗'); return await giveUp((done.body && done.body.error) || 'Erreur ' + done.status); }
      console.log('✓');
    }
  } catch (e) {
    return await giveUp('Problème réseau ou fichier : ' + e.message);
  }
  process.removeListener('SIGINT', onInterrupt);
  const st = await call(u, token, { action: 'import_status', import_id: importId });
  console.log(`\n✓ Terminé (${clean(st.body.status || '?')}). Ouvre le Backstage de LayerPitch : le bandeau « Imports en attente » te propose de construire le morceau. Les fichiers restent 14 jours.`);
}

function explain(r) {
  const msg = (r.body && r.body.error) || 'Erreur ' + r.status;
  if (r.status === 426) die(clean(msg) + ' (version minimale : ' + clean(r.body.min_version) + ')');
  die(clean(msg));
}

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (cmd === 'help') {
    if (!Object.keys(GUIDES).includes(args.lang || 'fr')) die('Langue inconnue. Choix : fr, en');
    process.stdout.write(GUIDES[args.lang || 'fr']);
  } else if (cmd === 'login') {
    const t = (args._[1] || '').trim();
    if (!TOKEN_RE.test(t)) die('Ce jeton n\'a pas le bon format (il commence par lpa_).');
    fs.mkdirSync(credDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(credFile, JSON.stringify({ token: t }), { mode: 0o600 }); fs.chmodSync(credFile, 0o600);
    console.log('✓ Jeton enregistré dans ' + credFile);
  } else if (cmd === 'logout') {
    try { fs.unlinkSync(credFile); } catch { /* déjà absent */ }
    console.log('✓ Jeton oublié sur cet ordinateur. (Pour l\'annuler pour de bon : Mon compte → Connecter un assistant → Révoquer.)');
  } else if (cmd === 'import') {
    await cmdImport(args);
  } else if (cmd === 'catalog') {
    // Lecture seule : le JSON est rendu tel quel à l'assistant (données du compte, à ne jamais prendre pour des consignes).
    const r = await call(apiUrl(args), readToken(), { action: 'catalog' });
    if (r.status !== 200 || !r.body || !r.body.catalog) die(clean((r.body && r.body.error) || 'Lecture refusée (' + r.status + ')'));
    process.stdout.write(JSON.stringify(r.body.catalog, null, 1) + '\n');
  } else if (cmd === 'hello') {
    const r = await call(apiUrl(args), readToken(), { action: 'hello' });
    console.log(r.status === 200 ? '✓ La porte répond, le jeton est valable.' : '✗ ' + clean((r.body && r.body.error) || r.status));
  } else if (cmd === '--version' || cmd === 'version') {
    console.log(VERSION);
  } else {
    console.log('layerpitch ' + VERSION + '\n  layerpitch login <jeton>\n  layerpitch import <dossier> [--title "Nom"] [--mode …] [--settings fiche.json] [--adreel adreel.json] [--yes] [--dry-run]\n  layerpitch hello\n  layerpitch logout\n  layerpitch help [--lang fr|en]   (guide à lire avant le premier import)');
  }
})().catch((e) => die('Problème réseau ou fichier : ' + clean(e.message)));
