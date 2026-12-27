/* layerpitch-import-engine.js — moteur de lecture des NOMS de fichiers audio (tempo, mesures, rôles, familles, structure).
   Fonctions pures : un nom (ou une liste de fichiers { name }) entre, une réponse sort ; aucun accès à la page, au réseau ni à
   l'audio. Une SEULE copie : le Backstage (navigateur) le charge par balise <script> et le futur serveur MCP l'importera tel quel
   (require / import) -- il ne peut donc pas y avoir deux versions qui se contredisent. Les noms lus et leurs règles sont décrits dans
   layerpitch-docs/convention-nommage-fichiers.md ; test de référence : test_import_engine.js (dossiers réels de Jules-Antoine).
   Extrait de src/backstage/16-bibliotheque-de-morceaux.js et 16a-import-de-dossier.js le 27/10 (phase 1 du MCP), sans changer le comportement. */
(function (root) {
'use strict';
// Titre affiché d'un fichier déposé (retour bêta du 11/11 : « les _ remplacés par des espaces, c'est dérangeant ») : les « _ » du
// nom du fichier sont GARDÉS tels quels ; seuls les tirets deviennent des espaces, comme avant. Les « _ » de début ou de fin
// (reste d'un jeton retiré) sont enlevés.
function titleFromFilename(filename) {
  return filename.replace(/\.[^/.]+$/, '').replace(/-+/g, ' ').replace(/^_+|_+$/g, '').trim();
}
// Reconnaissance de bpm/nombre de mesures dans le nom d'un fichier déposé (demande du 13/08, nomenclature
// de Jules-Antoine : "..._160bpm_40M.wav") — restaurée le 01/09 après une disparition accidentelle
// constatée en investiguant la dérive des tests (aucune trace de suppression volontaire, contrairement aux
// changements du 18/08 qui portent tous un commentaire de refonte). Jeton bpm ("\d+bpm") et jeton mesures
// ("\d+M") isolés par un séparateur (_, -, espace) ou une limite de chaîne des deux côtés, pour éviter un
// faux positif du type "Room40Meters" (le "M" colle directement à "eters", donc pas de limite après).
function parseAudioFilenameHints(filename) {
  const bpmMatch = filename.match(/(?:^|[_\s-])(\d+)bpm(?=[_\s.-]|$)/i);
  const barsMatch = filename.match(/(?:^|[_\s-])(\d+)M(?=[_\s.-]|$)/);
  return { bpm: bpmMatch ? parseInt(bpmMatch[1], 10) : null, bars: barsMatch ? parseInt(barsMatch[1], 10) : null };
}
// Mesures d'intro DANS une boucle (« ..._120bpm_18M_intro2M.wav » : les 2 premières mesures ne rebouclent pas), 11/10.
// Fonction à part (et non un champ de plus de parseAudioFilenameHints, dont le résultat est comparé tel quel par des tests).
function parseIntroBarsHint(filename) {
  const m = filename.match(/(?:^|[_\s-])intro(\d+)M(?=[_\s.-]|$)/i);
  return m ? parseInt(m[1], 10) : null;
}
// Même principe que titleFromFilename() ci-dessus, mais retire d'abord les jetons bpm/mesures repérés par
// parseAudioFilenameHints() — pour ne pas les laisser traîner dans le libellé affiché d'un emplacement.
function withoutAudioHints(filename) {
  return filename.replace(/\.[^/.]+$/, '')
    .replace(/(?:^|[_\s-])(\d+)bpm(?=[_\s.-]|$)/i, '')
    .replace(/(?:^|[_\s-])(\d+)M(?=[_\s.-]|$)/, '')
    .replace(/(?:^|[_\s-])intro(\d+)M(?=[_\s.-]|$)/i, '');
}
function titleFromFilenameStrippingHints(filename) {
  const title = withoutAudioHints(filename).replace(/-+/g, ' ').replace(/^_+|_+$/g, '').trim();
  return title || titleFromFilename(filename); // fichier nommé seulement « 120bpm.wav » : on garde son nom
}
// Version « de regroupement » (comportement d'avant le 11/11, « _ » et « - » -> espace) : les règles de familles de noms
// (stripVariantSuffix : « Alt Perc 1 », « Hit A »...) lisent des espaces, pas des « _ ». Usage interne seulement.
function groupingTitleFromFilename(filename) {
  return withoutAudioHints(filename).replace(/[_-]+/g, ' ').trim();
}
// Devine le rôle (intro/segment/outro) d'un fichier déposé en lot dans le mode séquentiel, à partir de
// son nom. "Segment" par défaut si rien ne correspond — reste ajustable ensuite via le sélecteur "Rôle".
// Séparateurs explicites plutôt que \b (25/09) : pour \b le tiret bas est une lettre, donc
// "The_Last_Door_Intro_120bpm_14M.wav" n'était jamais reconnu comme intro.
function guessSequentialRole(filename) {
  const n = filename.toLowerCase().replace(/\.[^/.]+$/, '');
  if (/(?:^|[^a-z0-9])intro(?:only)?(?:$|[^a-z0-9])/.test(n)) return 'intro'; // « IntroONLY » (22/10) : l'intro seule du morceau Jazz Lo du tuto
  if (/(?:^|[^a-z0-9])outro(?:only)?(?:$|[^a-z0-9])/.test(n)) return 'outro';
  return 'segment';
}
// ---- Dépôt groupé "par familles de noms" (25/09, demandes de Jules-Antoine) ----
// Sert aux pools d'une section vertical-random et à la bibliothèque Sfx (un Sfx par famille, ses fichiers en
// variations round-robin). L'intro/outro est reconnue au nom (guessSequentialRole) quand c'est pertinent, le
// reste est rangé par racine de nom commune ("Alt Perc 1", "Alt Perc 1.5" -> "Alt Perc"). Rien n'est écrit
// tant que le compositeur n'a pas validé la fenêtre de vérification (openGroupedDropDialog) : déplacer un
// fichier, renommer un groupe, piste vide par pool, tempo/mesures lus dans les noms.
function nameFamilyKey(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
// Retire les marques de variante en fin de nom, de façon répétée : "(8th)", "#2", "1.5", "BS1" -> "BS".
// Si tout le nom y passe (fichier "01.wav"), on garde le nom tel quel.
function stripVariantSuffix(label) {
  const orig = (label || '').trim();
  let s = orig, prev;
  do {
    prev = s;
    s = s.replace(/\s*\([^()]*\)\s*$/, '').replace(/\s*#?\s*\d+(?:[.,]\d+)?\s*$/, '').trim();
  } while (s && s !== prev);
  return s || orig;
}
// Variante "large" : retire aussi une lettre isolée finale ("Hit A", "Hit B", "Step v2") -- appliquée
// seulement si elle réunit vraiment plusieurs fichiers, pour ne pas abîmer un nom comme "Plan B" seul.
function stripVariantSuffixLoose(label) {
  const s = stripVariantSuffix(label);
  const t = s.replace(/\s+(?:v\d*|[a-z])$/i, '').trim();
  return t ? stripVariantSuffix(t) : s;
}
function groupFilesByNameFamily(files, detectIntroOutro) {
  let intro = null, outro = null;
  const rest = [];
  files.forEach(f => {
    const role = detectIntroOutro ? guessSequentialRole(f.name) : 'segment';
    if (role === 'intro' && !intro) intro = f;
    else if (role === 'outro' && !outro) outro = f;
    else rest.push(f);
  });
  // Nom de pool = ce qui précède le premier « _ » (« BS_Stories… », « DM_Foothills… » -> pools BS et DM) : au moins 2 fichiers qui
  // le partagent (casse ignorée) forment un seul pool (21/10, règle choisie par Jules-Antoine : plus simple et sans piège que
  // les majuscules). Un fichier sans « _ », ou seul sous son préfixe, suit les règles de familles de noms ci-dessous.
  const prefixOf = f => { const m = f.name.match(/^([^_]+)_/); const p = m ? m[1].trim() : ''; return p || null; };
  const prefixCount = new Map();
  rest.forEach(f => { const p = prefixOf(f); if (p) { const k = p.toLowerCase(); prefixCount.set(k, (prefixCount.get(k) || 0) + 1); } });
  const codeGroups = new Map();
  for (let i = rest.length - 1; i >= 0; i--) {
    const p = prefixOf(rest[i]);
    if (!p || prefixCount.get(p.toLowerCase()) < 2) continue;
    const k = p.toLowerCase();
    if (!codeGroups.has(k)) codeGroups.set(k, { label: p, files: [] });
    codeGroups.get(k).files.unshift(rest.splice(i, 1)[0]);
  }
  const strictLabel = f => stripVariantSuffix(groupingTitleFromFilename(f.name));
  const looseCount = new Map();
  rest.forEach(f => { const k = nameFamilyKey(stripVariantSuffixLoose(strictLabel(f))); looseCount.set(k, (looseCount.get(k) || 0) + 1); });
  const groups = new Map();
  rest.forEach(f => {
    const strict = strictLabel(f);
    const loose = stripVariantSuffixLoose(strict);
    const label = looseCount.get(nameFamilyKey(loose)) >= 2 ? loose : strict;
    const key = nameFamilyKey(label);
    if (!groups.has(key)) groups.set(key, { label, files: [] });
    groups.get(key).files.push(f);
  });
  // Un fichier resté seul rejoint le groupe dont le nom est le début du sien ("BS SLAP" -> "BS"), à
  // condition que ce groupe soit une vraie famille (au moins 2 fichiers) -- "Main Perc" reste à part.
  const familyKeys = [...groups.keys()].filter(k => groups.get(k).files.length >= 2);
  [...groups.keys()].forEach(k => {
    const g = groups.get(k);
    if (g.files.length !== 1) return;
    const words = k.split(' ');
    for (let n = words.length - 1; n >= 1; n--) {
      const prefix = words.slice(0, n).join(' ');
      if (familyKeys.includes(prefix)) { groups.get(prefix).files.push(...g.files); groups.delete(k); break; }
    }
  });
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  return { intro, outro, groups: [...codeGroups.values(), ...groups.values()].map(g => ({ label: g.label, files: g.files.sort(byName) })) };
}
// Premier fichier (hors intro/outro) dont le nom porte un tempo ou un nombre de mesures.
// anyRole (21/10) : morceau à couches / boucles, où « intro » dans un nom (« Jazz Hi_2bts Intro_8M_110bpm ») n'est pas un rôle à part --
// tous les fichiers comptent, sinon ce nom ne proposait jamais son tempo.
function firstFilenameHints(files, anyRole) {
  const f = files.find(x => { const h = parseAudioFilenameHints(x.name); return (anyRole || guessSequentialRole(x.name) === 'segment') && (h.bpm || h.bars || parseIntroBarsHint(x.name)); });
  // introBars (11/10, « ..._intro2M ») s'ajoute ici, pas dans parseAudioFilenameHints (comparé tel quel par des tests).
  return f ? { file: f, hints: Object.assign({}, parseAudioFilenameHints(f.name), { introBars: parseIntroBarsHint(f.name) }) } : null;
}
// Un fichier « Transition #1.wav » : audio joué à la bascule vers une boucle d'un embranchement (11/10, dossier réel de
// Jules-Antoine : « #1 … », « #2 … », « Transition #1 », « Transition #2 »).
function isTransitionFile(name) {
  return /(?:^|[^a-z0-9])transitions?(?:$|[^a-z0-9])/i.test((name || '').replace(/\.[^/.]+$/, ''));
}
// Numéro « #N » (ou « 1. » en tête) d'un nom, pour relier une transition à sa boucle.
// Le numéro doit être isolé : « #1bis_SecretLever_Transition » n'est PAS le « #1 » d'une boucle (11/10, dossier RobotAdventure).
function folderImportNumber(name) {
  const m = (name || '').match(/#\s*(\d+(?:[.,]\d+)?)(?![A-Za-z0-9])/) || (name || '').match(/^\s*(\d+)\s*[.\-_ ]/);
  return m ? m[1].replace(',', '.') : null;
}
// Boucles + transitions rattachées : par numéro commun, puis par ordre pour les transitions restantes.
function pairLoopsWithTransitions(files) {
  const transitions = files.filter(f => isTransitionFile(f.name));
  const loops = files.filter(f => !isTransitionFile(f.name));
  if (!loops.length) return { loops: files, transitions: [], pairs: [] };
  const taken = new Set();
  const pairs = loops.map(l => {
    const n = folderImportNumber(l.name);
    const t = n && transitions.find(x => !taken.has(x) && folderImportNumber(x.name) === n);
    if (t) taken.add(t);
    return { loop: l, transition: t || null };
  });
  const rest = transitions.filter(t => !taken.has(t));
  pairs.forEach(pr => { if (!pr.transition && rest.length) pr.transition = rest.shift(); });
  return { loops, transitions, pairs, unassigned: rest };
}
// Structure la plus probable pour un dossier, avec la raison (affichée au compositeur). Pure : testée sans page.
// Ordre : le nom du dossier d'abord (il l'a écrit), puis l'intensité dans les noms, puis les alternatives numérotées,
// puis une intro/outro, sinon une couche par fichier.
function guessFolderStructure(folderName, files) {
  const n = nameFamilyKey(folderName || '');
  if (/embranch|branching/.test(n)) return { mode: 'embranchement-vertical', why: 'name' };
  if (/random|aleatoire/.test(n) && /vertical|layer|couche/.test(n)) return { mode: 'vertical-random', why: 'name' };
  if (/sequenti/.test(n)) return { mode: 'sequential', why: 'name' };
  if (/layer|vertical|couche/.test(n)) return { mode: 'vertical', why: 'name' };
  // Des transitions rattachées à des boucles : un embranchement. Prudence : « Transition » est aussi un nom courant dans
  // un séquentiel (« #1bis_SecretLever_Transition »), donc : jamais avec intro/outro, et seulement si chaque transition
  // porte le numéro d'une boucle ou si le dossier n'a pas de familles d'alternatives.
  const transFiles = files.filter(f => isTransitionFile(f.name)), otherFiles = files.filter(f => !isTransitionFile(f.name));
  if (transFiles.length && otherFiles.length && !otherFiles.some(f => guessSequentialRole(f.name) !== 'segment')) {
    const loopNumbers = new Set(otherFiles.map(f => folderImportNumber(f.name)).filter(Boolean));
    const allNumbered = transFiles.every(t => { const n = folderImportNumber(t.name); return n && loopNumbers.has(n); });
    if (allNumbered) return { mode: 'embranchement-vertical', why: 'transitions' };
    // Une transition qui ne porte le numéro d'aucune boucle : embranchement, ou séquentiel avec une bifurcation ? Rien ne
    // le dit dans les noms -> on le demande, on ne présélectionne rien (RobotAdventure : séquentiel à embranchement).
    if (!groupFilesByNameFamily(otherFiles, false).groups.some(x => x.files.length >= 2)) return { mode: 'vertical', why: 'transitionsUnclear' };
  }
  // Un seul fichier (21/10) : un morceau statique, une seule piste -- ni couches, ni étapes, ni boucles à empiler.
  if (files.length === 1) return { mode: 'static', why: 'single' };
  const intensity = files.filter(f => /(?:^|[^a-z])(?:low|med|medium|mid|high)[\s_-]?intensit|intensit/i.test(f.name)).length;
  if (files.length >= 2 && intensity >= 2) return { mode: 'vertical', why: 'intensity' };
  const g = groupFilesByNameFamily(files, true);
  if (g.groups.some(x => x.files.length >= 2)) return { mode: 'vertical-random', why: 'variants' };
  if (g.intro || g.outro) return { mode: 'sequential', why: 'introOutro' };
  return { mode: 'vertical', why: 'default' };
}
// Slots du séquentiel : « Door #1.1 », « Door #1.2 » forment le slot « Door #1 » (variations) ; « Door #2 » est un autre slot.
// Plus fin que la famille de noms des pools, qui réunirait « Door #1 » et « Door #2 » en un seul groupe.
function groupFilesBySequentialSlot(files) {
  let intro = null, outro = null;
  const order = [], bySlot = new Map();
  files.forEach(f => {
    const role = guessSequentialRole(f.name);
    if (role === 'intro' && !intro) { intro = f; return; }
    if (role === 'outro' && !outro) { outro = f; return; }
    const base = groupingTitleFromFilename(f.name);
    const m = base.match(/^(.*\d)\s*[.,]\s*\d+$/);
    const label = m ? m[1].trim() : base;
    const key = nameFamilyKey(label);
    if (!bySlot.has(key)) { bySlot.set(key, { label, files: [] }); order.push(key); }
    bySlot.get(key).files.push(f);
  });
  return { intro, outro, groups: order.map(k => bySlot.get(k)) };
}
const FOLDER_IMPORT_MODES = ['vertical-random', 'vertical', 'sequential', 'embranchement-vertical'];
const FOLDER_IMPORT_AUDIO_RE = /\.(wav|mp3)$/i;
const folderImportByName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
// ---- Fiche de réglages (28/11) : ce qu'un assistant peut dicter en plus de la structure ----
// UNE seule définition, contrôlée deux fois : par le programme local avant l'envoi, puis par le Backstage avant d'appliquer (le plan
// reçu est une donnée non fiable). Une clé inconnue est refusée : l'assistant ne doit pas promettre ce que LayerPitch ne sait pas faire.
// Branchement mode par mode ; aujourd'hui : couches additives (vertical).
const RECIPE_MODES = ['vertical', 'embranchement-vertical', 'sequential', 'vertical-random', 'static'];
const RECIPE_KEYS = {
  vertical: ['layers', 'control', 'sliderLabel', 'sliderPoints', 'sliderStart', 'loopEngine', 'bpm', 'beatsPerBar', 'introBars', 'loopEndBar', 'loopCount', 'normalizeVolume', 'description', 'tags', 'note'],
  'embranchement-vertical': ['loops', 'bpm', 'beatsPerBar', 'normalizeVolume', 'description', 'tags', 'note'],
  static: ['loop', 'loopEngine', 'bpm', 'beatsPerBar', 'introBars', 'loopEndBar', 'loopCount', 'normalizeVolume', 'description', 'tags', 'note'],
  sequential: ['slots', 'intro', 'outro', 'bpm', 'beatsPerBar', 'normalizeVolume', 'description', 'tags', 'note'],
  'vertical-random': ['pools', 'freeLayers', 'intro', 'outro', 'bpm', 'beatsPerBar', 'introBars', 'loopEndBar', 'normalizeVolume', 'description', 'tags', 'note'],
};
// Étapes d'un séquentiel et groupes d'un tirage au sort : des fichiers rangés ensemble, avec l'intro et l'outro à part.
const RECIPE_GROUP_KEYS = { slots: ['name', 'files', 'bpm', 'cut', 'noRepeat'], pools: ['name', 'files', 'silent'] };
function checkRecipeGroups(key, raw, names, errors) {
  const list = Array.isArray(raw[key]) ? raw[key] : [];
  const seen = new Set(), out = {}, groups = [], used = new Set();
  const fail = m => errors.push(key + ' : ' + m);
  const cite = (v, where) => {
    const f = typeof v === 'string' ? recipeFileKey(v) : '';
    if (!names.includes(f)) { errors.push(where + ' : fichier inconnu « ' + f.slice(0, 80) + ' »'); return null; }
    if (seen.has(f)) { errors.push(where + ' : fichier cité deux fois « ' + f.slice(0, 80) + ' »'); return null; }
    seen.add(f); return f;
  };
  ['intro', 'outro'].forEach(k => { if (raw[k] !== undefined && raw[k] !== null) { const f = cite(raw[k], k); if (f) out[k] = f; } });
  if (!list.length) fail('au moins un groupe de fichiers');
  list.forEach(g => {
    if (!g || typeof g !== 'object') { fail('chaque groupe est un objet'); return; }
    Object.keys(g).forEach(k => { if (!RECIPE_GROUP_KEYS[key].includes(k)) fail('réglage inconnu « ' + String(k).slice(0, 40) + ' »'); });
    const name = typeof g.name === 'string' && g.name.trim() && g.name.length <= 80 ? g.name.trim() : null;
    if (!name) { fail('chaque groupe a un « name » (80 caractères au plus)'); return; }
    if (used.has(name.toLowerCase())) fail('deux groupes portent le nom « ' + name.slice(0, 40) + ' »');
    used.add(name.toLowerCase());
    const files = (Array.isArray(g.files) ? g.files : []).map(f => cite(f, key)).filter(Boolean);
    if (!files.length) fail('le groupe « ' + name.slice(0, 40) + ' » n\'a aucun fichier');
    const o = { name, files };
    if (g.bpm !== undefined) { if (typeof g.bpm === 'number' && g.bpm >= 20 && g.bpm <= 400) o.bpm = g.bpm; else fail('« bpm » : un nombre de 20 à 400'); }
    if (g.cut !== undefined) { if (['fade', 'hard'].includes(g.cut)) o.cut = g.cut; else fail('« cut » : « fade » ou « hard »'); }
    ['noRepeat', 'silent'].forEach(k => { if (g[k] !== undefined) { if (typeof g[k] === 'boolean') o[k] = g[k]; else fail('« ' + k + ' » : true ou false'); } });
    groups.push(o);
  });
  if (seen.size !== names.length) fail('cite chaque fichier une fois, dans un groupe, « intro » ou « outro »');
  out[key] = groups;
  return out;
}
// Réglages d'une boucle d'embranchement : les mêmes que ceux de la fenêtre du morceau, avec les mêmes conditions.
const RECIPE_LOOP_KEYS = ['file', 'name', 'transition', 'initial', 'bars', 'switch', 'cut', 'detour', 'detourMode', 'autoReturn'];
function checkRecipeLoops(raw, names, errors) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set(), loops = [];
  const fail = m => errors.push('loops : ' + m);
  const cite = f => {
    if (!names.includes(f)) { fail('fichier inconnu « ' + f.slice(0, 80) + ' »'); return false; }
    if (seen.has(f)) { fail('fichier cité deux fois « ' + f.slice(0, 80) + ' »'); return false; }
    seen.add(f); return true;
  };
  list.forEach(l => {
    if (!l || typeof l !== 'object') { fail('chaque boucle est un objet'); return; }
    Object.keys(l).forEach(k => { if (!RECIPE_LOOP_KEYS.includes(k)) fail('réglage inconnu « ' + String(k).slice(0, 40) + ' »'); });
    const file = typeof l.file === 'string' ? recipeFileKey(l.file) : '';
    if (!cite(file)) return;
    const o = { file };
    if (l.name !== undefined) { if (typeof l.name === 'string' && l.name.trim() && l.name.length <= 80) o.name = l.name.trim(); else fail('nom de boucle vide ou trop long'); }
    if (l.transition !== undefined && l.transition !== null) { const t = typeof l.transition === 'string' ? recipeFileKey(l.transition) : ''; if (cite(t)) o.transition = t; }
    if (l.initial !== undefined) { if (typeof l.initial === 'boolean') { if (l.initial) o.initial = true; } else fail('« initial » : true ou false'); }
    if (l.bars !== undefined) { if (Number.isInteger(l.bars) && l.bars >= 1 && l.bars <= 999) o.bars = l.bars; else fail('« bars » : un nombre de mesures (1 à 999)'); }
    if (l.switch !== undefined) { if (['immediate', 'beat', 'bar'].includes(l.switch)) o.switch = l.switch; else fail('« switch » : « immediate », « beat » ou « bar »'); }
    if (l.cut !== undefined) { if (['fade', 'hard'].includes(l.cut)) o.cut = l.cut; else fail('« cut » : « fade » ou « hard »'); }
    if (l.detour !== undefined) { if (typeof l.detour === 'boolean') o.detour = l.detour; else fail('« detour » : true ou false'); }
    if (l.detourMode !== undefined) { if (['once', 'loop'].includes(l.detourMode) && l.detour === true) o.detourMode = l.detourMode; else fail('« detourMode » : « once » ou « loop », seulement avec « detour » : true'); }
    if (l.autoReturn !== undefined) {
      const a = l.autoReturn, ok = a && typeof a === 'object' && Number.isInteger(a.after) && a.after >= 1 && a.after <= 999 && ['beats', 'bars', 'seconds'].includes(a.unit);
      if (!ok) fail('« autoReturn » : { "after": 4, "unit": "bars" } (beats, bars ou seconds)');
      else if (l.detour === true) fail('« autoReturn » ne vaut pas pour un détour');
      else o.autoReturn = { after: a.after, unit: a.unit };
    }
    loops.push(o);
  });
  if (seen.size !== names.length) fail('cite chaque fichier une fois, comme boucle (« file ») ou comme « transition »');
  const initial = loops.filter(l => l.initial);
  if (initial.length > 1) fail('une seule boucle de départ (« initial »)');
  const start = initial[0] || loops[0];
  if (start && (start.detour || start.autoReturn)) fail('la boucle de départ ne peut être ni un détour ni à retour automatique');
  return loops;
}
const RECIPE_LOOP_COUNTS = ['infinite', 1, 2, 3, 5, 10];
// Même nom de fichier quelle que soit la façon dont les accents sont écrits (macOS les décompose).
const recipeFileKey = s => String(s || '').normalize('NFC');
// Rend { errors: [textes], recipe } : recipe ne contient que des valeurs vérifiées, null s'il y a la moindre erreur.
function checkRecipe(mode, raw, fileNames) {
  if (!RECIPE_MODES.includes(mode)) return { errors: ['Les réglages ne sont pas encore pris en charge pour cette structure.'], recipe: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['La fiche de réglages doit être un objet JSON.'], recipe: null };
  const errors = [], out = {};
  const names = (fileNames || []).map(recipeFileKey);
  const text = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
  const int = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);
  const take = (key, value, message) => { if (value === null) errors.push(key + ' : ' + message); else out[key] = value; };
  Object.keys(raw).forEach(k => { if (!RECIPE_KEYS[mode].includes(k)) errors.push('Réglage inconnu : ' + String(k).slice(0, 40)); });
  const has = k => raw[k] !== undefined;
  if (has('layers')) {
    const list = Array.isArray(raw.layers) ? raw.layers : [];
    const seen = new Set(), layers = [];
    list.forEach(l => {
      const file = l && typeof l.file === 'string' ? recipeFileKey(l.file) : '';
      if (!names.includes(file)) { errors.push('layers : fichier inconnu « ' + file.slice(0, 80) + ' »'); return; }
      if (seen.has(file)) { errors.push('layers : fichier cité deux fois « ' + file.slice(0, 80) + ' »'); return; }
      seen.add(file);
      if (l.name !== undefined && text(l.name, 80) === null) errors.push('layers : nom de couche vide ou trop long');
      layers.push(l.name !== undefined ? { file, name: String(l.name).trim() } : { file });
    });
    if (list.length !== names.length || seen.size !== names.length) errors.push('layers : cite chaque fichier une fois, de la première couche à la dernière');
    out.layers = layers;
  }
  if (mode === 'sequential' || mode === 'vertical-random') Object.assign(out, checkRecipeGroups(mode === 'sequential' ? 'slots' : 'pools', raw, names, errors));
  if (has('loop')) take('loop', typeof raw.loop === 'boolean' ? raw.loop : null, 'true ou false');
  if (mode === 'static' && raw.loop !== true && ['loopEngine', 'introBars', 'loopEndBar', 'loopCount'].some(has)) errors.push('loop : les réglages de boucle demandent « loop » : true');
  if (has('freeLayers')) {
    take('freeLayers', typeof raw.freeLayers === 'boolean' ? raw.freeLayers : null, 'true ou false');
    if (raw.freeLayers === true && ['bpm', 'beatsPerBar', 'introBars', 'loopEndBar'].some(has)) errors.push('freeLayers : les couches libres n\'ont ni tempo ni mesures');
  }
  if (has('loops')) out.loops = checkRecipeLoops(raw.loops, names, errors);
  if (has('control')) take('control', ['buttons', 'slider'].includes(raw.control) ? raw.control : null, '« buttons » ou « slider »');
  if (out.control === 'slider' && names.length < 2) errors.push('control : un curseur demande au moins deux couches');
  ['sliderLabel', 'sliderPoints', 'sliderStart'].forEach(k => { if (has(k) && raw.control !== 'slider') errors.push(k + ' : ne vaut qu\'avec « control » : « slider »'); });
  if (has('sliderLabel')) take('sliderLabel', text(raw.sliderLabel, 60), '60 caractères au plus');
  if (has('sliderStart')) take('sliderStart', int(raw.sliderStart, 0, 100), 'un entier de 0 à 100');
  if (has('sliderPoints')) {
    const p = raw.sliderPoints;
    const ok = Array.isArray(p) && p.length === names.length - 1 && p.every((v, i) => int(v, 1, 99) !== null && (i === 0 || v > p[i - 1]));
    take('sliderPoints', ok ? p.slice() : null, (names.length - 1) + ' pourcentage(s) croissant(s), entre 1 et 99 (entrée de chaque couche après la première)');
  }
  if (has('loopEngine')) take('loopEngine', ['simple', 'quantized'].includes(raw.loopEngine) ? raw.loopEngine : null, '« simple » ou « quantized »');
  if (has('bpm')) take('bpm', typeof raw.bpm === 'number' && raw.bpm >= 20 && raw.bpm <= 400 ? raw.bpm : null, 'un nombre de 20 à 400');
  if (has('beatsPerBar')) take('beatsPerBar', int(raw.beatsPerBar, 1, 16), 'un entier de 1 à 16');
  if (has('introBars')) take('introBars', int(raw.introBars, 1, 999), 'un nombre de mesures (1 à 999)');
  if (has('loopEndBar')) take('loopEndBar', int(raw.loopEndBar, 1, 9999), 'le numéro de la dernière mesure de la boucle (intro comprise)');
  if (has('loopCount')) take('loopCount', RECIPE_LOOP_COUNTS.includes(raw.loopCount) ? raw.loopCount : null, '« infinite », 1, 2, 3, 5 ou 10');
  // Un moteur « simple » reboucle tout le fichier : les réglages au tempo n'existent qu'en « quantized » (donner « loopEndBar » le suffit).
  const quantized = raw.loopEngine === 'quantized' || (!has('loopEngine') && has('loopEndBar'));
  if (raw.loopEngine === 'simple' && ['introBars', 'loopEndBar', 'loopCount'].some(has)) errors.push('loopEngine : « simple » reboucle le fichier entier, sans « introBars », « loopEndBar » ni « loopCount »');
  else if ((mode === 'vertical' || mode === 'static') && !quantized && (has('introBars') || has('loopCount'))) errors.push('introBars / loopCount : demandent « loopEngine » : « quantized »');
  if ((mode === 'vertical' || mode === 'static') && quantized && !has('bpm')) errors.push('loopEngine : le bouclage quantifié demande « bpm »');
  if (out.introBars && out.loopEndBar && out.introBars >= out.loopEndBar) errors.push('introBars : doit être plus petit que « loopEndBar »');
  if (has('normalizeVolume')) take('normalizeVolume', typeof raw.normalizeVolume === 'boolean' ? raw.normalizeVolume : null, 'true ou false');
  if (has('description')) take('description', text(raw.description, 1000), '1000 caractères au plus');
  if (has('note')) take('note', text(raw.note, 500), '500 caractères au plus');
  if (has('tags')) {
    const ok = Array.isArray(raw.tags) && raw.tags.length >= 1 && raw.tags.length <= 20 && raw.tags.every(t => text(t, 40) !== null && !t.includes(','));
    take('tags', ok ? raw.tags.map(t => t.trim()) : null, '1 à 20 mots-clés de 40 caractères au plus, sans virgule');
  }
  return { errors, recipe: errors.length ? null : out };
}
// ---- Fiche d'AdReel (13/12) : l'AdReel que l'assistant propose de créer avec le morceau importé ----
// Même principe que la fiche de réglages : définition unique, contrôle strict (clé inconnue = fiche refusée), refait côté Backstage.
// Les images viennent du MÊME dossier que les sons ; chaque bloc cite le nom du fichier.
// Blocs repris tels quels de l'AdReel principal : leur contenu existe déjà dans le compte, l'assistant ne dit que leur place.
const ADREEL_FROM_MAIN = ['video', 'packs', 'contact', 'socials'];
const ADREEL_BLOCK_TYPES = ['text', 'photo', 'tracks', 'bio', 'testimonials', 'linkpreview', 'story'].concat(ADREEL_FROM_MAIN);
const ADREEL_ONCE = ['tracks', 'bio', 'testimonials', 'linkpreview', 'story'].concat(ADREEL_FROM_MAIN);
// Mode histoire : des étapes sur le morceau importé. « level » = numéro de couche ou de boucle (à partir de 1), « sequence » = numéro d'étape d'un séquentiel.
function checkStoryBlock(b, o, where, fail) {
  Object.keys(b).forEach(k => { if (!['type', 'steps', 'endText'].includes(k)) fail(where + ' : réglage inconnu « ' + String(k).slice(0, 40) + ' »'); });
  const str = (v, max) => typeof v === 'string' && v.length <= max;
  if (b.endText !== undefined) { if (str(b.endText, 300)) o.endText = b.endText.trim(); else fail(where + ' : « endText » 300 caractères au plus'); }
  const list = Array.isArray(b.steps) ? b.steps : [];
  if (!list.length || list.length > 40) fail(where + ' : « steps » : 1 à 40 étapes');
  o.steps = list.map((s, i) => {
    const at = where + ' étape ' + (i + 1);
    if (!s || typeof s !== 'object') { fail(at + ' : une étape est un objet'); return {}; }
    Object.keys(s).forEach(k => { if (!['text', 'button', 'clicks', 'level', 'sequence'].includes(k)) fail(at + ' : réglage inconnu « ' + String(k).slice(0, 40) + ' »'); });
    const out = {};
    if (str(s.text, 300) && s.text.trim()) out.text = s.text.trim(); else fail(at + ' : « text » est obligatoire (300 caractères au plus)');
    if (s.button !== undefined) { if (str(s.button, 60)) out.button = s.button.trim(); else fail(at + ' : « button » 60 caractères au plus'); }
    if (s.clicks !== undefined) { if (Number.isInteger(s.clicks) && s.clicks >= 1 && s.clicks <= 10) out.clicks = s.clicks; else fail(at + ' : « clicks » de 1 à 10'); }
    ['level', 'sequence'].forEach(k => { if (s[k] !== undefined) { if (Number.isInteger(s[k]) && s[k] >= 1 && s[k] <= 40) out[k] = s[k]; else fail(at + ' : « ' + k + ' » : un numéro à partir de 1'); } });
    return out;
  });
}
const ADREEL_IMAGE_RE = /\.(png|jpe?g|webp)$/i;
const ADREEL_ALIGNS = ['left', 'center', 'right'];
function checkAdreelRecipe(raw, imageNames) {
  const err = [];
  const fail = (m) => { err.push(m); };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['La fiche d\'AdReel doit être un objet JSON.'], adreel: null };
  const names = (imageNames || []).map(recipeFileKey);
  const text = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
  const known = (obj, keys, where) => Object.keys(obj).forEach(k => { if (!keys.includes(k)) fail(where + ' : réglage inconnu « ' + String(k).slice(0, 40) + ' »'); });
  const image = (v, where) => {
    const f = typeof v === 'string' ? recipeFileKey(v) : '';
    if (!names.includes(f)) { fail(where + ' : image inconnue « ' + f.slice(0, 80) + ' » (png, jpg ou webp, dans le dossier)'); return null; }
    return f;
  };
  known(raw, ['name', 'lang', 'copyFrom', 'blocks', 'background'], 'AdReel');
  const out = {};
  const name = text(raw.name, 80);
  if (name === null) fail('name : le nom de l\'AdReel est obligatoire (80 caractères au plus)'); else out.name = name;
  if (raw.lang !== undefined) { if (['fr', 'en'].includes(raw.lang)) out.lang = raw.lang; else fail('lang : « fr » ou « en »'); }
  if (raw.copyFrom !== undefined) { if (raw.copyFrom === 'main') out.copyFrom = 'main'; else fail('copyFrom : seul « main » (l\'AdReel principal) est possible'); }
  const list = Array.isArray(raw.blocks) ? raw.blocks : null;
  const blocks = [];
  if (!list || !list.length || list.length > 12) fail('blocks : 1 à 12 blocs, dans l\'ordre de la page');
  else {
    const seen = {};
    list.forEach((b, i) => {
      const where = 'blocks[' + (i + 1) + ']';
      if (!b || typeof b !== 'object' || !ADREEL_BLOCK_TYPES.includes(b.type)) { fail(where + ' : type à choisir parmi ' + ADREEL_BLOCK_TYPES.join(', ')); return; }
      if (ADREEL_ONCE.includes(b.type)) { if (seen[b.type]) fail(where + ' : un seul bloc « ' + b.type + ' » par AdReel'); seen[b.type] = true; }
      const o = { type: b.type };
      if (b.type === 'text') {
        known(b, ['type', 'content', 'title', 'align'], where);
        const c = text(b.content, 2000); if (c === null) fail(where + ' : « content » est obligatoire (2000 caractères au plus)'); else o.content = c;
        if (b.title !== undefined) { const t = text(b.title, 80); if (t === null) fail(where + ' : « title » 80 caractères au plus'); else o.title = t; }
        if (b.align !== undefined) { if (ADREEL_ALIGNS.includes(b.align)) o.align = b.align; else fail(where + ' : « align » : left, center ou right'); }
      } else if (b.type === 'photo') {
        known(b, ['type', 'file', 'size', 'align', 'caption'], where);
        const f = image(b.file, where + ' file'); if (f) o.file = f;
        if (b.size !== undefined) { if (Number.isInteger(b.size) && b.size >= 20 && b.size <= 100 && b.size % 5 === 0) o.size = b.size; else fail(where + ' : « size » de 20 à 100 par pas de 5 (en %)'); }
        if (b.align !== undefined) { if (ADREEL_ALIGNS.includes(b.align)) o.align = b.align; else fail(where + ' : « align » : left, center ou right'); }
        if (b.caption !== undefined) { const c = text(b.caption, 120); if (c === null) fail(where + ' : « caption » 120 caractères au plus'); else o.caption = c; }
      } else if (b.type === 'linkpreview') {
        known(b, ['type', 'title', 'description', 'image'], where);
        const t = text(b.title, 90); if (t === null) fail(where + ' : « title » est obligatoire (90 caractères au plus)'); else o.title = t;
        if (b.description !== undefined) { const d = text(b.description, 200); if (d === null) fail(where + ' : « description » 200 caractères au plus'); else o.description = d; }
        if (b.image !== undefined) { const f = image(b.image, where + ' image'); if (f) o.image = f; }
      } else if (b.type === 'story') checkStoryBlock(b, o, where, fail);
      else {
        known(b, ['type'], where);
        if (ADREEL_FROM_MAIN.includes(b.type) && raw.copyFrom !== 'main') fail(where + ' : le bloc « ' + b.type + ' » est repris de l\'AdReel principal, il demande « copyFrom » : « main »');
      }
      blocks.push(o);
    });
    if (!seen.tracks) fail('blocks : il faut un bloc « tracks » (c\'est lui qui montre le morceau importé)');
    if ((seen.bio || seen.testimonials) && !raw.copyFrom) { /* blocs vides : permis, le récapitulatif le dit */ }
  }
  out.blocks = blocks;
  if (raw.background !== undefined) {
    const bg = raw.background;
    if (!bg || typeof bg !== 'object' || Array.isArray(bg)) fail('background : { "file": "image.png", "opacity": 0.15 }');
    else {
      known(bg, ['file', 'opacity'], 'background');
      const f = image(bg.file, 'background file');
      const o = { };
      if (f) o.file = f;
      if (bg.opacity !== undefined) { if (typeof bg.opacity === 'number' && bg.opacity >= 0.05 && bg.opacity <= 1) o.opacity = bg.opacity; else fail('background : « opacity » de 0.05 à 1'); }
      out.background = o;
    }
  }
  return { errors: err, adreel: err.length ? null : out };
}
// Noms des images citées par la fiche (sans doublon) : ce sont les seules qui partent avec les sons.
function adreelImageFiles(a) {
  const set = [];
  const add = f => { if (f && !set.includes(f)) set.push(f); };
  ((a && a.blocks) || []).forEach(b => { add(b.file); add(b.image); });
  if (a && a.background) add(a.background.file);
  return set;
}
const engine = {
  checkAdreelRecipe, adreelImageFiles, ADREEL_IMAGE_RE,
  RECIPE_MODES, recipeFileKey, checkRecipe,
  titleFromFilename, parseAudioFilenameHints, parseIntroBarsHint, titleFromFilenameStrippingHints, guessSequentialRole,
  nameFamilyKey, stripVariantSuffix, stripVariantSuffixLoose, groupFilesByNameFamily, firstFilenameHints,
  isTransitionFile, folderImportNumber, pairLoopsWithTransitions, guessFolderStructure, groupFilesBySequentialSlot,
  FOLDER_IMPORT_MODES, FOLDER_IMPORT_AUDIO_RE, folderImportByName,
};
if (typeof module !== 'undefined' && module.exports) module.exports = engine;
if (root) root.LayerPitchImportEngine = engine;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
