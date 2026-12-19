// Lot R4, côté pages : empreinte du contenu (api/projects.js), doublons reconnus sur le contenu (projet.html), arrêt au plafond, dossier au nom
// à espace, brouillon du tchat Accueil studio par Projet, canal privé, droit de supprimer, AIFF, limites. Sans navigateur : le code est lu
// dans les sources et exécuté avec des bouchons.
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const path = require('path');
(async () => {
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const html = read('projet.html'), api = read('api/projects.js'), home = read('layerpitch-studio-home.js');
  const grab = (src, startRe, endRe) => { const a = src.search(startRe); const rest = src.slice(a); const b = rest.search(endRe); return rest.slice(0, b); };

  // ---- api/projects.js : empreinte et envoi
  const calls = [];
  const sandbox = {
    window: {
      crypto: { subtle: { digest: (alg, buf) => Promise.resolve(crypto.createHash('sha256').update(Buffer.from(buf)).digest().buffer.slice(0)) } },
      LayerPitchSupabaseClient: { getClient: () => ({
        rpc: async (name, args) => { calls.push([name, args]); return { data: null, error: null }; },
        functions: { invoke: async (name, o) => ({ data: { data: { url: 'https://r2/put', fileId: 'f1', headers: {} } }.data && { ok: true, url: 'https://r2/put', fileId: 'f1', headers: {} }, error: null }) },
      }) },
    },
    fetch: async () => ({ ok: true }), console, Uint8Array, Array, Promise,
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(api, sandbox);
  const P = sandbox.window.LayerPitchProjects;
  const mkFile = (txt, name) => ({ name, size: Buffer.byteLength(txt), arrayBuffer: async () => new Uint8Array(Buffer.from(txt)).buffer });
  const sha = t => crypto.createHash('sha256').update(t).digest('hex');
  check('empreinte : SHA-256 du contenu', (await P.hashFile(mkFile('abc', 'a.wav'))) === sha('abc'));
  check('deux contenus de même taille ont deux empreintes', (await P.hashFile(mkFile('abc', 'a.wav'))) !== (await P.hashFile(mkFile('abd', 'a.wav'))));
  check('fichier trop gros : pas d\'empreinte (jamais pris pour un doublon)', (await P.hashFile({ name: 'big.wav', size: P.HASH_MAX_BYTES + 1, arrayBuffer: async () => { throw new Error('ne doit pas être lu'); } })) === null);
  const r = await P.upload('p1', mkFile('abc', 'a.wav'));
  const done = calls.find(c => c[0] === 'complete_project_file');
  check('l\'envoi termine avec l\'empreinte', !r.error && done && done[1].p_hash === sha('abc'));
  calls.length = 0;
  await P.upload('p1', mkFile('abc', 'a.wav'), null, null);
  check('empreinte inconnue : envoi sans empreinte (comme avant)', calls.find(c => c[0] === 'complete_project_file')[1].p_hash === undefined);

  // ---- projet.html : doublons et plafond (fonctions extraites et exécutées)
  const fnsSrc = grab(html, /const L7_STORAGE_RE/, /async function l7Deposit\(rawItems\)/);
  const S = { content: { assets: [{ id: 'A1', fileId: 'F1' }, { id: 'A2', fileId: 'F2' }, { id: 'A3', fileId: 'F3' }] } };
  let uploads = 0, uploadErr = null;
  const ctx = {
    S, projectId: 'p1', console,
    PJ: {
      fileHashes: async () => ({ error: null, data: { F1: { hash: sha('abc'), size: 3 }, F2: { hash: sha('zzz'), size: 3 } } }),
      hashFile: file => P.hashFile(file),
      upload: async () => { uploads++; return uploadErr ? { data: null, error: uploadErr } : { data: { fileId: 'new' }, error: null }; },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(fnsSrc + '\nthis.__x = { l7HashIndex, l7Fingerprint, l7Upload, L7_STORAGE_RE };', ctx);
  const X = ctx.__x;
  const idx = await X.l7HashIndex();
  check('l\'index ne garde que les fichiers qui ont un objet ET une empreinte', idx.size === 2);
  const same = await X.l7Fingerprint(mkFile('abc', 'autre-nom.wav'), idx);
  check('même contenu, autre nom : reconnu comme doublon', same.dup && same.dup.id === 'A1');
  const diff = await X.l7Fingerprint(mkFile('abd', 'porte.wav'), idx);
  check('même taille mais contenu différent : jamais pris pour un doublon', diff.dup === null && diff.hash === sha('abd'));
  const noHash = await X.l7Fingerprint({ name: 'gros.wav', size: 3, arrayBuffer: async () => { throw new Error('x'); } }, idx);
  check('lecture impossible : pas de doublon, le fichier part', noHash.dup === null && noHash.hash === null);
  uploadErr = 'Plus assez de place : 4,9 Go utilisés sur 5 Go.';
  uploads = 0; await X.l7Upload(mkFile('abc', 'a.wav'), 'h');
  check('plafond atteint : un seul essai (pas de nouvel essai)', uploads === 1);
  uploadErr = 'Envoi interrompu (réseau)'; uploads = 0; await X.l7Upload(mkFile('abc', 'a.wav'), 'h');
  check('coupure réseau : une seconde chance', uploads === 2);
  check('tous les messages de plafond sont reconnus', ['Plus assez de place : 1 Mo utilisés sur 1 Mo.', 'Not enough space: 1 used out of 1.', 'Quota de stockage du propriétaire dépassé (5 Go)', 'x [storage_full|1|2]'].every(m => X.L7_STORAGE_RE.test(m)) && !X.L7_STORAGE_RE.test('Envoi interrompu (réseau)'));
  check('le dépôt s\'arrête et dit combien de fichiers ne sont pas partis', /if \(L7_STORAGE_RE\.test\(up\.error\)\) aborted = up\.error/.test(html) && /l7_aborted', \{ n: /.test(html));

  // ---- dossier à espace
  const sections = { sections: [{ id: 'S1', title: 'Portes', parentId: null }] };
  const made = [];
  const c2 = { S: { sections }, projectId: 'p1', PJ: { createSection: async (pid, title, parent) => { made.push(title); return { data: { id: 'new-' + title }, error: null }; } } };
  vm.createContext(c2);
  vm.runInContext(grab(html, /async function l7EnsureFolder/, /\/\/ Un refus « plus de place »/) + '\nthis.__f = l7EnsureFolder;', c2);
  const cache = new Map();
  const f1 = await c2.__f(['Portes  '], cache), f2 = await c2.__f(['Portes'], cache), f3 = await c2.__f(['  Bois   clair '], cache);
  check('dossier « Portes  » = dossier « Portes » existant, rien de créé', f1.id === 'S1' && f2.id === 'S1' && !made.includes('Portes') && !made.includes('Portes  '));
  check('un nouveau dossier est créé sans espaces en trop', f3.id === 'new-Bois clair' && made.length === 1);

  // ---- brouillon du tchat Accueil studio
  check('brouillon par Projet (clé = Projet), jamais envoyé à un autre', /chat\.drafts\[old\.dataset\.project/.test(home) && /box\.dataset\.project !== chat\.projectId/.test(home) && /PJ\(\)\.post\(sentTo/.test(home));

  // ---- canal privé, droit de suppression, AIFF, limites, ZIP, dossiers
  check('canal temps réel privé par Projet', /client\.channel\('projet-prive:' \+ projectId, \{ config: \{ private: true/.test(html) && !/channel\('project:'/.test(html));
  check('plus aucune adresse e-mail dans la présence', !/track\(\{[^}]*email/.test(html));
  const can = new Function('S', 'isMineAsset', 'return ' + grab(html, /const canDelAsset = /, /;\n/).replace(/^const canDelAsset = /, ''));
  const canDel = can({ project: { role: 'member' } }, a => a.mine), canDelAdm = can({ project: { role: 'admin' } }, a => false);
  check('supprimer : l\'auteur oui, un autre membre non, l\'administrateur oui', canDel({ mine: true }) && !canDel({ mine: false }) && canDelAdm({ id: 1 }));
  check('les boutons « supprimer » sont masqués pour les autres', (html.match(/canDelAsset\(/g) || []).length >= 8);
  check('AIFF illisible : message dit tout de suite', /canPlayType\('audio\/aiff'\)[\s\S]{0,200}l7_cantPlay/.test(html));
  check('limites de longueur posées sur les champs', /const LIMIT_RULES/.test(html) && /new MutationObserver\(ms =>/.test(html));
  check('ZIP : taille mesurée à l\'ouverture, entrées comptées, pauses', /L7_ZIP_ENTRIES/.test(html) && /total > L7_ZIP_TOTAL/.test(html) && /l7Breathe\(\)/.test(html));
  check('gros dossier : lecture plafonnée', /out\.length >= L7_READ_CAP/.test(html));
  check('même fichier : plus de remplacement par nom + taille dans le dépôt', !/a\.fileName === file\.name && Number\(a\.fileSize\) === file\.size/.test(grab(html, /async function l7Upload|const L7_STORAGE_RE/, /async function l7Deposit\(rawItems\)/)));

  // ---- i18n : clés présentes en FR et EN
  const i18n = read('layerpitch-i18n.js');
  for (const k of ['l7_dupSkipped', 'deleteOnlyAuthor', 'l7_cantPlay', 'l7_aborted', 'similarNames']) check('clé ' + k + ' en français et en anglais', (i18n.match(new RegExp('\\b' + k + ':', 'g')) || []).length >= 2);
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
