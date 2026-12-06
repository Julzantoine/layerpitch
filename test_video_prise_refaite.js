// Prise refaite (03/12) : avec la barre d'étapes, « Remplacer » garde le montage ouvert (pas de second projet du même nom).
const fs = require('fs');
const cap = fs.readFileSync(__dirname + '/src/atelier/18-panneau-de-capture.js', 'utf8');
const ok = /if \(!additive && !stepsV2\) \{\s*currentCaptureId = null;/.test(cap) && (cap.match(/currentCaptureId = null;/g) || []).length === 2;
console.log((ok ? 'OK   - ' : 'FAIL - ') + 'prise remplacée : le montage ouvert est conservé');
process.exit(ok ? 0 : 1);
