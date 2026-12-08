// ---- Règles entre triggers (24/09) ----
// trigger.relations = { activates:[{triggerId, delaySec}], cuts:[triggerId], requires:[triggerId], autoOffSec }.
//   Active aussi (cascade) : quand ce trigger s'active, les triggers listés s'activent à leur tour, chacun après
//     son délai ; quand il se coupe, ceux qu'il avait activés se coupent (sauf s'ils ont été repris à la main).
//   Coupe (exclusion)      : quand ce trigger s'active, les triggers listés sont coupés.
//   Nécessite (condition)  : ce trigger ne peut être activé QUE tant que les triggers listés sont actifs ; si l'un
//     d'eux se coupe, celui-ci se coupe aussi. Ne bride que le VISITEUR (source 'visitor') : une bascule ou une
//     cascade -- décisions du compositeur -- passe outre.
//   Se coupe seul : autoOffSec secondes après son activation.
// Fonction PURE : ne connaît ni l'audio ni l'horloge. Le lecteur lui fournit un vrai temps (setTimeout) et applique
// les effets dans hooks.apply ; l'outil vidéo lui fournit un temps SIMULÉ (simulateTriggerRules) pour que le son
// exporté suive exactement les mêmes règles qu'en jeu.
// hooks : { schedule(delaySec, fn) -> handle, cancel(handle), apply(id, active, cause) }
// ---- Cascade par étapes (6/10) ----
// trigger.steps = [{ id, label?, delaySec, durationSec?, fx, children?:[étapes] }] : des groupes d'effets qui démarrent delaySec
// secondes APRÈS LEUR PARENT (le trigger pour les étapes du premier niveau, l'étape-mère pour les enfants ; 0 = en même temps), et
// qui durent durationSec (vide = jusqu'à la fin du trigger), avec leurs propres fondus fadeSec / fadeOutSec (vide = ceux du trigger).
// Pas de nouveau mécanisme : chaque étape devient un trigger invisible, relié au trigger d'origine (la RACINE) par « Active aussi »
// avec son départ cumulé depuis l'appui (startSec) ; le moteur de règles ci-dessous, le lecteur et l'export vidéo les traitent
// comme n'importe quelle cascade. Chaque étape a sa propre vie : la fin d'une étape (ou des effets propres du trigger) ne coupe
// JAMAIS celles qui suivent -- seule la coupure du trigger entier (second appui, ou fin de tout) les arrête (7/10, demande de
// Jules-Antoine : la durée de l'effet « parent » ne doit pas rendre les étapes suivantes inaudibles).
// Durée du trigger lui-même (« Durée de l'effet avant retour automatique ») : avec une cascade elle ne concerne que SES effets
// propres, déplacés dans une étape « self » (départ 0) ; le trigger se termine alors tout seul quand tout est fini, si toutes les
// durées sont connues, sinon au second appui. Les copies portent rootId et startSec. Fonction PURE.
const TRIGGER_STEPS_MAX_DEPTH = 5;
// Cibles d'un événement (7/10, « un événement agit sur plusieurs voix ») : trigger.targets = [cible, ...] (une cible = { type: 'track' |
// 'layer' | 'loop' | 'slot' | 'pool' | 'intro' | 'outro' | 'transition', ... }) ; à défaut, l'ancienne cible unique trigger.target.
// Une étape peut avoir ses propres cibles (step.targets) ; sans cible, elle reprend celles de l'événement.
function triggerTargets(d) {
  const t = Array.isArray(d && d.targets) && d.targets.length ? d.targets : (d && d.target ? [d.target] : [{ type: 'track' }]);
  return t.filter(Boolean);
}
function expandTriggerSteps(triggers) {
  const out = [];
  (triggers || []).forEach(d => {
    if (!d || !d.id) { out.push(d); return; }
    const rootTargets = triggerTargets(d);
    const hasSteps = Array.isArray(d.steps) && d.steps.length;
    if (!hasSteps && rootTargets.length < 2) { out.push(d); return; }
    const kids = [];
    // Une copie par cible (même départ, même durée) ; id logique = baseId, avec « @i » quand il y a plusieurs cibles.
    function make(baseId, node, targets, start, dur, parentId, extra) {
      targets.forEach((tg, i) => {
        kids.push(Object.assign({ id: targets.length > 1 ? baseId + '@' + i : baseId, stepKey: baseId, label: node.label || '', target: tg, fx: node.fx || {}, visible: false,
          // Fondus : ceux de l'étape s'ils sont renseignés, sinon ceux de l'événement.
          fadeSec: node.fadeSec != null ? node.fadeSec : (d.fadeSec != null ? d.fadeSec : null), fadeOutSec: node.fadeOutSec != null ? node.fadeOutSec : (d.fadeOutSec != null ? d.fadeOutSec : null),
          relations: dur ? { autoOffSec: dur } : null, stepOf: parentId, rootId: d.id, startSec: start, durationSec: dur }, extra || {}));
      });
    }
    function walk(parentId, steps, startSec, depth) {
      (steps || []).forEach((s, i) => {
        if (!s || depth > TRIGGER_STEPS_MAX_DEPTH) return;
        const id = parentId + '~' + (s.id || i);
        const start = startSec + (+s.delaySec > 0 ? +s.delaySec : 0);
        const dur = +s.durationSec > 0 ? +s.durationSec : 0;
        make(id, s, Array.isArray(s.targets) && s.targets.length ? s.targets.filter(Boolean) : rootTargets, start, dur, parentId);
        walk(id, s.children, start, depth + 1);
      });
    }
    const ownRel = Object.assign({}, d.relations);
    const ownDur = +ownRel.autoOffSec > 0 ? +ownRel.autoOffSec : 0;
    const root = Object.assign({}, d);
    // Effets propres de l'événement : dans une étape « self » (départ 0) dès qu'il a une durée propre ou plusieurs cibles ; l'événement
    // lui-même devient un simple porteur (le bouton).
    if (ownDur || rootTargets.length > 1) {
      make(d.id + '~self', d, rootTargets, 0, ownDur, d.id, { isSelf: true });
      root.fx = {};
      root.target = rootTargets[0];
    }
    walk(d.id, d.steps, 0, 1);
    const rel = Object.assign({}, ownRel);
    rel.activates = (rel.activates || []).concat(kids.map(k => ({ triggerId: k.id, delaySec: k.startSec })));
    if (ownDur) {
      // Fin de l'événement = fin de la dernière étape, seulement si toutes ont une durée (sinon il dure jusqu'au second appui).
      const allFinite = kids.every(k => k.durationSec > 0);
      rel.autoOffSec = allFinite ? Math.max.apply(null, kids.map(k => k.startSec + k.durationSec)) : null;
    }
    root.relations = rel;
    out.push(root);
    kids.forEach(k => out.push(k));
  });
  return out;
}
function createTriggerRuleEngine(defs, hooks) {
  const byId = new Map();
  (defs || []).forEach(d => { if (d && d.id) byId.set(d.id, d); });
  const active = [];             // dans l'ordre d'activation
  const cascadedBy = new Map();  // id -> Set des triggers dont la cascade le maintient actif
  const timers = new Map();      // id -> [handles] (coupure auto + cascades en attente ÉMISES par id)
  let depth = 0;
  const rel = id => (byId.get(id) && byId.get(id).relations) || {};
  const isActive = id => active.indexOf(id) >= 0;
  const requiresMet = id => (rel(id).requires || []).every(r => isActive(r));
  function addTimer(owner, h) { (timers.get(owner) || timers.set(owner, []).get(owner)).push(h); }
  function clearTimers(owner) { (timers.get(owner) || []).forEach(h => hooks.cancel(h)); timers.delete(owner); }
  function activate(id, source) {
    if (isActive(id) || depth > 25) return; // 25 : garde-fou contre une boucle de cascades mal configurée
    depth++;
    active.push(id);
    hooks.apply(id, true, source);
    const r = rel(id);
    (r.cuts || []).forEach(x => { if (x !== id && isActive(x)) deactivate(x, 'cut'); });
    (r.activates || []).forEach(a => {
      if (!a || a.triggerId === id || !byId.has(a.triggerId)) return;
      const fire = () => {
        if (!isActive(id)) return; // la source s'est coupée avant l'échéance : la cascade n'a plus lieu
        if (isActive(a.triggerId)) return; // déjà actif (à la main) : reste indépendant de cette cascade
        let set = cascadedBy.get(a.triggerId);
        if (!set) { set = new Set(); cascadedBy.set(a.triggerId, set); }
        set.add(id);
        activate(a.triggerId, 'cascade');
      };
      const d = +a.delaySec > 0 ? +a.delaySec : 0;
      if (d > 0) addTimer(id, hooks.schedule(d, fire)); else fire();
    });
    if (+r.autoOffSec > 0) addTimer(id, hooks.schedule(+r.autoOffSec, () => { if (isActive(id)) deactivate(id, 'auto'); }));
    depth--;
  }
  function deactivate(id, cause) {
    const i = active.indexOf(id);
    if (i < 0) return;
    active.splice(i, 1);
    clearTimers(id);
    cascadedBy.delete(id);
    hooks.apply(id, false, cause);
    (rel(id).activates || []).forEach(a => {
      const set = a && cascadedBy.get(a.triggerId);
      if (set && set.has(id)) {
        set.delete(id);
        if (!set.size) { cascadedBy.delete(a.triggerId); if (isActive(a.triggerId)) deactivate(a.triggerId, 'cascade-off'); }
      }
    });
    active.slice().forEach(x => { if ((rel(x).requires || []).indexOf(id) >= 0) deactivate(x, 'requires-lost'); });
  }
  return {
    // source : 'visitor' (bouton public) | 'composer' (bascule) | 'cascade'. Renvoie false si la demande est refusée
    // (condition « Nécessite » non remplie pour un visiteur), true sinon (y compris si rien ne change).
    request(id, want, source) {
      if (!byId.has(id)) return false;
      source = source || 'composer';
      if (want) {
        if (isActive(id)) return true;
        if (source === 'visitor' && !requiresMet(id)) return false;
        cascadedBy.delete(id);
        activate(id, source);
      } else {
        if (!isActive(id)) return true;
        deactivate(id, source);
      }
      return true;
    },
    isActive,
    activeList: () => active.slice(),
    canActivate: id => isActive(id) || requiresMet(id),
    missingRequirements: id => (rel(id).requires || []).filter(r => !isActive(r)),
    reset() {
      [...timers.keys()].forEach(clearTimers);
      active.splice(0).forEach(id => hooks.apply(id, false, 'reset'));
      cascadedBy.clear();
    }
  };
}
// ---- Sfx liés à un événement (06/12, demande de Jules-Antoine : battement de cœur de « Low life ») ----
// Deux réglages, rangés dans trigger.relations (ils suivent donc les mêmes copies et sauvegardes que « Active aussi ») :
//   loopsSfx : [sfxId]  -- ces Sfx du morceau jouent EN BOUCLE tant que l'événement est actif, et s'arrêtent (en fondu) avec lui ;
//   cutBySfx : [sfxId]  -- quand l'un de ces Sfx est joué, l'événement est coupé (« la potion de soin arrête Low life »).
// Fonctions PURES : le lecteur les utilise en direct, l'export vidéo avec le temps simulé (mêmes règles des deux côtés).
function triggerLoopedSfxIds(d) {
  const l = d && d.relations && d.relations.loopsSfx;
  return Array.isArray(l) ? l.filter(Boolean) : [];
}
// « Événements » ou « Effets » (07/12) : relations.playsSfx = Sfx joués UNE fois à l'activation ; relations.hiddenSfx = Sfx lancés
// par l'événement dont le bouton n'est pas montré. trigger.showIn ('event' | 'fx') force la rangée ; sinon un bouton qui lance
// au moins un son est un événement, les autres des effets.
function triggerPlayedSfxIds(d) {
  const l = d && d.relations && d.relations.playsSfx;
  return Array.isArray(l) ? l.filter(Boolean) : [];
}
function triggerRowKind(d) {
  if (d && (d.showIn === 'event' || d.showIn === 'fx')) return d.showIn;
  return triggerLoopedSfxIds(d).length || triggerPlayedSfxIds(d).length ? 'event' : 'fx';
}
// Sfx du morceau sans bouton : demandés par au moins un événement qui les lance (sinon ils resteraient injoignables).
function eventHiddenSfxIds(triggers) {
  const out = new Set();
  (triggers || []).forEach(d => {
    const hidden = d && d.relations && d.relations.hiddenSfx;
    if (!Array.isArray(hidden)) return;
    const launched = triggerLoopedSfxIds(d).concat(triggerPlayedSfxIds(d));
    hidden.forEach(id => { if (launched.indexOf(id) >= 0) out.add(id); });
  });
  return out;
}
// Départs des Sfx joués une fois : [{ t, sfxId, triggerId }] à chaque activation (changes = résultat des règles, un morceau).
function sfxShotTimes(defs, changes) {
  const byId = new Map();
  (defs || []).forEach(d => { if (d && d.id) byId.set(d.id, d); });
  const on = new Set(), out = [];
  (changes || []).slice().sort((a, b) => a.t - b.t).forEach(c => {
    if (!c.active) { on.delete(c.triggerId); return; }
    if (on.has(c.triggerId)) return;
    on.add(c.triggerId);
    triggerPlayedSfxIds(byId.get(c.triggerId)).forEach(sfxId => out.push({ t: c.t, sfxId, triggerId: c.triggerId }));
  });
  return out;
}
// Attente avant d'arrêter un événement quand un Sfx le coupe (08/12) : le retour à la normale (fondu de sortie) doit se TERMINER
// avec la fin audible de ce Sfx. Son plus court que le fondu, ou durée inconnue : arrêt immédiat.
function sfxCutDelaySec(d, audibleSec) {
  const v = d && d.fadeOutSec != null ? d.fadeOutSec : (d && d.fadeSec != null ? d.fadeSec : 0.1);
  return audibleSec > 0 ? Math.max(0, audibleSec - Math.max(0, +v || 0)) : 0;
}
// Fin audible d'un son : dernier échantillon au-dessus de -50 dB (les fichiers finissent souvent par un long silence).
function sfxAudibleSec(buf) {
  if (!buf || !buf.getChannelData) return buf && buf.duration > 0 ? buf.duration : 0;
  let last = 0;
  for (let ch = 0; ch < (buf.numberOfChannels || 1); ch++) {
    const data = buf.getChannelData(ch);
    for (let i = data.length - 1; i > last; i--) if (Math.abs(data[i]) > 0.003) { last = i; break; }
  }
  return last ? last / buf.sampleRate : buf.duration;
}
// Identifiants des événements que ce Sfx coupe quand il est joué.
function triggersCutBySfx(defs, sfxId) {
  return (defs || []).filter(d => d && d.id && d.relations && Array.isArray(d.relations.cutBySfx) && d.relations.cutBySfx.indexOf(sfxId) >= 0).map(d => d.id);
}
// Plages pendant lesquelles chaque Sfx en boucle sonne : changes = [{t, triggerId, active}] d'UN morceau (résultat des règles),
// defs = ses événements (déjà développés), endT = fin du rendu, stopTimes = instants où le morceau s'arrête (la boucle s'y coupe).
// Renvoie [{ sfxId, triggerId, start, stop, fadeOutSec }].
function sfxLoopSpans(defs, changes, endT, stopTimes) {
  const byId = new Map();
  (defs || []).forEach(d => { if (d && d.id) byId.set(d.id, d); });
  const open = new Map(), spans = [];
  const close = (key, at) => {
    const o = open.get(key); if (!o) return;
    open.delete(key);
    spans.push({ sfxId: o.sfxId, triggerId: o.triggerId, start: o.start, stop: at, fadeOutSec: o.fadeOutSec });
  };
  (changes || []).slice().sort((a, b) => a.t - b.t).forEach(c => {
    const d = byId.get(c.triggerId);
    triggerLoopedSfxIds(d).forEach(sfxId => {
      const key = c.triggerId + '|' + sfxId;
      if (c.active) { if (!open.has(key)) open.set(key, { sfxId, triggerId: c.triggerId, start: c.t, fadeOutSec: sfxLoopFadeOutSec(d) }); }
      else close(key, c.t);
    });
  });
  [...open.keys()].forEach(k => close(k, endT));
  const stops = (stopTimes || []).slice().sort((a, b) => a - b);
  return spans.map(s => {
    const st = stops.find(x => x > s.start);
    return st != null && st < s.stop ? Object.assign({}, s, { stop: st }) : s;
  }).filter(s => s.stop > s.start);
}
// Durée du fondu de sortie d'une boucle : celle de l'événement (retour à la normale), à défaut son fondu d'entrée, à défaut 0,25 s.
function sfxLoopFadeOutSec(d) {
  const v = d && d.fadeOutSec != null ? d.fadeOutSec : (d && d.fadeSec != null ? d.fadeSec : 0.25);
  return v > 0 ? Math.min(v, 10) : 0.05;
}
// Rejoue une suite de demandes datées [{t, id, active, source}] avec un temps SIMULÉ (aucune horloge réelle) et
// renvoie tous les changements d'état résultants [{t, id, active}], cascades temporisées et coupures automatiques
// comprises. Utilisé par l'export de l'outil vidéo (capture-render.js).
function simulateTriggerRules(defs, requests) {
  const queue = [];
  let now = 0, seq = 0;
  const changes = [];
  const engine = createTriggerRuleEngine(defs, {
    schedule: (d, fn) => { const h = { t: now + d, fn, seq: seq++, dead: false }; queue.push(h); return h; },
    cancel: h => { h.dead = true; },
    apply: (id, on) => changes.push({ t: now, id, active: on })
  });
  (requests || []).forEach(r => queue.push({ t: r.t, seq: seq++, dead: false, fn: () => engine.request(r.id, r.active, r.source) }));
  while (queue.length) {
    queue.sort((a, b) => (a.t - b.t) || (a.seq - b.seq));
    const h = queue.shift();
    if (h.dead) continue;
    now = h.t;
    h.fn();
  }
  return changes;
}
