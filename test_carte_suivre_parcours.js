// « Suivre les parcours » : le chemin le plus court le long des traits, et les réglages (vitesse, arrêt) gardés à la sauvegarde.
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
let failures = 0;
const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
const w = new JSDOM('<div id="host"></div>', { url: 'https://beta.layerpitch.com/projet.html', runScripts: 'outside-only' }).window;
w.eval(fs.readFileSync(path.join(__dirname, 'projet-carte.js'), 'utf8'));
const M = w.LayerPitchLevelMap.model;
const node = (id, x, y, extra) => Object.assign({ id, type: 'place', x, y }, extra);
const map = M.normalize({
  nodes: [node('a', 0, 0), node('b', 300, 0), node('c', 300, 300), node('d', 600, 300), node('seul', 900, 900),
    node('q', 150, 100, { type: 'quest', side: true, anchor: { kind: 'edge', id: 'ab', t: 0.5 } })],
  edges: [{ id: 'ab', from: 'a', to: 'b' }, { id: 'bc', from: 'b', to: 'c' }, { id: 'cd', from: 'c', to: 'd' }],
});
const places = r => r.map(p => p.node).filter(Boolean).join(' ');
let r = M.planRoute(map, { x: 0, y: 0 }, { x: 600, y: 300 });
check('de a à d : toutes les étapes', places(r) === 'b c d');
check('chaque tronçon connaît son parcours', r.map(p => p.edge).join(' ') === 'ab ab bc cd' || r.map(p => p.edge).join(' ') === 'ab bc cd');
check('retour', places(M.planRoute(map, { x: 600, y: 300 }, { x: 0, y: 0 })) === 'c b a');
r = M.planRoute(map, { x: 0, y: 0 }, { x: 150, y: 100 });
check('une quête annexe se rejoint par son point d\'accroche', places(r) === 'q' && r.length === 2);
r = M.planRoute(map, { x: 100, y: 60 }, { x: 300, y: 300 });
check('départ hors des traits : rejoint d\'abord un trait', r[0].edge === null && places(r).endsWith('b c'));
r = M.planRoute(map, { x: 50, y: 0 }, { x: 250, y: 0 });
check('deux points d\'un même parcours : direct', r.length >= 1 && r[r.length - 1].x === 250 && r.every(p => p.y === 0));
check('élément relié à rien : pas de chemin', M.planRoute(map, { x: 0, y: 0 }, { x: 900, y: 900 }) === null);
check('aucun parcours : pas de chemin', M.planRoute(M.normalize({ nodes: [node('a', 0, 0)], edges: [] }), { x: 0, y: 0 }, { x: 9, y: 9 }) === null);
const plain = M.normalize({ nodes: [], edges: [] });
check('cartes d\'avant : case décochée', plain.followPaths === undefined && M.pathRate(plain) === 100 && M.pathPause(plain) === 1);
const set = M.normalize({ nodes: [], edges: [], followPaths: true, pathRate: 9000, pathPause: 0 });
check('réglages gardés et bornés, arrêt nul permis', set.followPaths === true && set.pathRate === 400 && M.pathPause(set) === 0);
process.exit(failures ? 1 : 0);
