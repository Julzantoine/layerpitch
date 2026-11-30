  /* ---- Moteur quantifié classique (vertical/statique avec loopEngine "quantized" — BPM + mesures,
     retrigger avec queue de fin superposée). Le vertical-random a désormais son propre moteur séparé,
     voir plus bas, puisque son minutage varie section par section plutôt que d'être fixe pour tout le
     morceau. ---- */
  function scheduleGeneration(ctxStartTime, bufferOffset) {
    // Repère de capture : une nouvelle génération de toutes les couches (moteur quantifié), depuis bufferOffset, au niveau
    // d'intensité en cours -- programmée jusqu'à 1 s plus tôt (at = son instant de départ). Une génération programmée puis annulée par un
    // arrêt est effacée par le repère voices_stop qui la précède.
    captureMark('layer_gen', { trackId: track.id, bufferOffset, level, at: ctxStartTime, rate: trackPitchRatio });
    { const tt = trackTempo(track); chainNoteGen(ctxStartTime, bufferOffset, tt.secondsPerBeat, tt.beatsPerBar, loopOutSec); }
    const thisGenSources = [];
    const p = profiles[level] || profiles[0];
    const gensThisRound = [];
    for (let i = 0; i < buffers.length; i++) {
      if (!buffers[i]) continue;
      const src = ctx.createBufferSource();
      src.buffer = buffers[i];
      applyTrackPitchRate(src, ctxStartTime);
      const g = ctx.createGain();
      const key = 'layer-' + i;
      const base = (p[i] || 0) * effGain(layersToLoad[i]);
      g.gain.setValueAtTime(base * voiceGain(key), ctxStartTime);
      const fxChain = buildTargetFxChain('layer:' + i, layersToLoad[i] && layersToLoad[i].fx, src, ctxStartTime);
      if (fxChain) { src.connect(fxChain.input); fxChain.output.connect(g); } else { src.connect(g); }
      g.connect(trackMasterGain);
      // Ce moteur régénère une chaîne à chaque nouvelle génération sans jamais les déconnecter -- sans
      // conséquence pour les nœuds fx natifs (filtre/reverb/écho, coût quasi nul une fois la source
      // arrêtée), mais un bitcrusher (ScriptProcessorNode) continuerait de traiter du silence en boucle
      // indéfiniment si on le laissait connecté. src.onended se déclenche de façon fiable à la fin
      // naturelle de CETTE génération (chaque source ici joue une fois, sans loop -- la suivante prend le
      // relais) et aussi si stopSimple()-équivalent l'arrête manuellement (.stop() déclenche onended) --
      // point de nettoyage correct dans les deux cas, jamais de fuite à accumuler sur une session longue.
      if (fxChainHasLeakyNode(fxChain)) {
        src.onended = () => { disconnectLeakyFxNodes(fxChain); };
      }
      journalVoice(src, g, fxChain);
      src.start(ctxStartTime, bufferOffset);
      activeGenSources.push({ src, gain: g, voiceKey: key, baseGain: base });
      thisGenSources.push(src);
      gensThisRound[i] = g;
    }
    currentGainNodes = gensThisRound;
    lastGenSources = thisGenSources;
    scheduledGens.push({ ctxStartTime, bufferOffset, ratio: trackPitchRatio });
    const cutoff = ctx.currentTime - Math.max(cycleLength / trackPitchRatio, 4) * 2;
    if (scheduledGens.length > 6) scheduledGens = scheduledGens.filter(g => g.ctxStartTime >= cutoff);
  }
  function schedulerTick() {
    const lookahead = 1.0;
    while (nextGenStartCtxTime < ctx.currentTime + lookahead) {
      if ((track.maxLoops && loopsPlayed >= track.maxLoops) || chainFinishRequested) {
        clearInterval(schedulerTimer);
        schedulerTimer = null;
        armFinalGenerationEnd();
        if (chainHooks) chainHooks.onFinalBoundary(nextGenStartCtxTime); // la section suivante démarre ici, sous la queue
        return;
      }
      scheduleGeneration(nextGenStartCtxTime, nextGenBufferOffset);
      loopsPlayed++;
      // /trackPitchRatio : cycleLength reste la durée MUSICALE nominale (réutilisée telle quelle ailleurs,
      // ex. affichage) -- seul l'avancement du planificateur en temps RÉEL doit en tenir compte, puisqu'un
      // buffer joué à trackPitchRatio défile trackPitchRatio fois plus vite que sa durée nominale.
      nextGenStartCtxTime += cycleLength / trackPitchRatio;
      nextGenBufferOffset = loopInSec;
    }
  }
  // Une fois la limite de boucles atteinte : on n'interrompt pas la génération en cours (qui contient
  // la queue déjà présente dans le fichier après le point de sortie) — elle continue de jouer seule,
  // sans rien programmer par-dessus. C'est ça, l'outro : pas un fichier séparé, juste l'absence de relance.
  function armFinalGenerationEnd() {
    const marker = lastGenSources[0];
    if (!marker) return;
    finalGenerationMarkerSrc = marker;
    // Chaîne sur un éventuel onended déjà posé par scheduleGeneration (nettoyage du bitcrusher) plutôt
    // que de l'écraser -- même risque et même correctif que armSeqFinalEnd()/armVRFinalEnd().
    const previousOnEnded = marker.onended;
    marker.onended = () => {
      if (previousOnEnded) previousOnEnded();
      if (finalGenerationMarkerSrc !== marker) return; // piste arrêtée/relancée entretemps : on ignore
      activeGenSources = [];
      playing = false;
      playingTrackIds.delete(track.id); releaseWakeLockIfIdle();
      cancelAnimationFrame(rafId);
      offsetAt = startTrackSec;
      updateProgressAt(offsetAt);
      setStoppedUI();
      if (activeTrackId === track.id) activeTrackId = null;
    };
  }
  // Séquentiel hybride : position dans le fichier de ce qu'on entend, et limite au-delà de laquelle on ne coupe plus (fin de boucle).
  function chainBufferPosition() {
    const now = ctx.currentTime;
    const usesGens = useQuantizedLoop || isSequential || isVerticalRandom || isEmbrVert;
    if (usesGens) {
      const gen = [...chainGens].reverse().find(g => g.at <= now) || chainGens[0];
      if (!gen) return null;
      return { now, start: gen.offset, sec: gen.offset + (now - gen.at) * trackPitchRatio, limit: gen.limit, secondsPerBeat: gen.secondsPerBeat, beatsPerBar: gen.beatsPerBar };
    }
    if (!sources.length) return null;
    const played = (now - startedAt) * trackPitchRatio; // négatif tant que le départ programmé n'est pas atteint
    const tt = trackTempo(track);
    return { now, start: 0, sec: loops && played > 0 ? played % track.duration : played, limit: track.duration, secondsPerBeat: tt.secondsPerBeat, beatsPerBar: tt.beatsPerBar };
  }
  // Prochain instant de sortie (horloge audio), ou null s'il n'y en a pas avant la fin de la boucle.
  function chainNextExitSec(mode, points) {
    const pos = chainBufferPosition();
    if (!pos) return null;
    // Jamais avant le début de ce qui est programmé (une section qui vient d'être lancée démarre un peu plus tard).
    const earliest = Math.max(pos.sec + 0.06 * trackPitchRatio, pos.start);
    let exit;
    if (mode === 'point') {
      exit = (points || []).map(b => b * pos.secondsPerBeat).sort((a, b) => a - b).find(s => s >= earliest);
    } else {
      const unit = mode === 'bar' ? pos.secondsPerBeat * pos.beatsPerBar : pos.secondsPerBeat;
      exit = Math.ceil(earliest / unit - 1e-9) * unit;
    }
    if (exit == null || exit >= pos.limit - 1e-4) return null;
    return pos.now + (exit - pos.sec) / trackPitchRatio; // même instant que la position lue : sinon la sortie glisse de quelques ms
  }
  // Demande de finir sans couper : fin de boucle, ou, pour le séquentiel et le vertical-random, leur propre fin (outro comprise).
  function chainRequestEnd() {
    chainFinishRequested = true;
    if (!playing) return;
    if (isSequential) goToEndRequested = true;
    else if (isVerticalRandom) {
      if (!sectionScheduler) return;
      sectionScheduler.requestGoToEnd();
      // Couches libres : aucune fin de cycle à attendre, la section ne finirait jamais seule -- on la quitte tout de suite.
      if (vrFree) { vrLeftFreeAtEnd = !outroBuffer; leaveFreeSection(); }
    }
    else if (!useQuantizedLoop && !isEmbrVert) armChainEndSimple();
  }
  // Coupe la section à cet instant, avec un fondu. La suivante démarre au début du fondu.
  function chainCutAt(at, fadeSec) {
    const fade = Math.max(0.01, fadeSec || 0);
    [schedulerTimer, seqSchedulerTimer, vrSchedulerTimer, embrSchedulerTimer].forEach(id => { if (id) clearInterval(id); });
    schedulerTimer = seqSchedulerTimer = vrSchedulerTimer = embrSchedulerTimer = null;
    finalGenerationMarkerSrc = null; seqFinalMarkerSrc = null; chainEmbrMarker = null;
    const voices = isSequential ? seqActiveSources.map(v => v.src)
      : isEmbrVert ? embrActiveGenSources.map(v => v.src)
      : (useQuantizedLoop || isVerticalRandom) ? activeGenSources.map(v => v.src)
      : sources.filter(Boolean);
    voices.forEach(src => { if (!useQuantizedLoop && !isSequential && !isVerticalRandom && !isEmbrVert) src.onended = null; try { src.stop(at + fade); } catch (e) {} });
    const g = trackMasterGain.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(1, at);
    g.linearRampToValueAtTime(0, at + fade);
    if (chainCutTimer) clearTimeout(chainCutTimer);
    chainCutTimer = setTimeout(() => {
      chainCutTimer = null;
      const cb = lpEndedCb;
      lpEndedCb = null;
      stopThisTrack();
      if (cb) cb();
    }, (at + fade - ctx.currentTime) * 1000 + 30);
    chainHooks.onFinalBoundary(at);
  }
  function stopQuantized() {
    markVoicesStop(); // repère de capture : tout ce qui sonnait pour ce morceau s'arrête (sauf fondu déjà annoncé)
    finalGenerationMarkerSrc = null;
    if (schedulerTimer) { clearInterval(schedulerTimer); schedulerTimer = null; }
    activeGenSources.forEach(({ src }) => { try { src.stop(); } catch(e){} });
    activeGenSources = [];
    voiceGraphTimeouts.forEach(id => clearTimeout(id));
    voiceGraphTimeouts = [];
    // Les générations arrêtées ne sonnent plus : leur queue ne doit plus être montrée par la deuxième tête de lecture.
    scheduledGens.forEach(g => { g.stopped = true; });
  }
  function playQuantized(fromOffsetSec) {
    stopQuantized();
    const now = engineStartTime(); // toutes les voix sur un même instant, juste après (voir startSoon)
    scheduleGeneration(now, fromOffsetSec);
    let timeUntilNext;
    if (fromOffsetSec >= loopOutSec - 1e-4) {
      // Posé sur le repère de sortie (déplacement borné, voir clampSeekToLoopExit) : la queue sonne, et la boucle repart aussitôt.
      timeUntilNext = 0;
    } else if (fromOffsetSec < loopInSec) {
      timeUntilNext = loopOutSec - fromOffsetSec;
    } else {
      const positionInLoop = (fromOffsetSec - loopInSec) % cycleLength;
      timeUntilNext = cycleLength - positionInLoop;
    }
    nextGenStartCtxTime = now + Math.max(0.02, timeUntilNext / trackPitchRatio);
    nextGenBufferOffset = loopInSec;
    schedulerTimer = setInterval(schedulerTick, 200);
  }

