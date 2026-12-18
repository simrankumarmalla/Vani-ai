/**
 * Vani AI - Real-Time Syllable-Contrast Lip-Sync Engine (window.VaniLipSync)
 * - Strictly resets all viseme weights to 0 at idle (zero frozen lip smudge).
 * - Uses adaptive vocal-envelope contrast tracking (running floor/peak) + F1/F2 formants
 *   so every spoken syllable clearly opens/closes and never stays stuck open across pauses.
 * - Cross-aligns spoken text phonemes with live Audio.currentTime & AnalyserNode energy.
 */
(() => {
  const VISEME_EMPTY = { rest: 1, mid: 0, aa: 0, ee: 0, oo: 0, ff: 0, pp: 0 };

  function makeWeights(mid = 0, aa = 0, ee = 0, oo = 0, ff = 0, pp = 0) {
    const sum = mid + aa + ee + oo + ff + pp;
    if (sum <= 0.001) return { ...VISEME_EMPTY };
    const rest = Math.max(0, 1 - sum);
    const norm = rest + sum;
    return {
      rest: rest / norm,
      mid: mid / norm,
      aa: aa / norm,
      ee: ee / norm,
      oo: oo / norm,
      ff: ff / norm,
      pp: pp / norm,
    };
  }

  function tokenizeWordToVisemes(word) {
    const clean = String(word || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    if (!clean) return [{ v: makeWeights(0, 0, 0, 0, 0, 0), dur: 1.0 }];

    const seq = [];
    let i = 0;
    while (i < clean.length) {
      const two = clean.slice(i, i + 2);
      const ch = clean[i];

      if (two === "aa" || two === "ah" || two === "ha" || two === "ai" || two === "au" || two === "ya") {
        seq.push({ v: makeWeights(0.05, 0.95, 0.00, 0.00, 0.00, 0.00), dur: 1.45 });
        i += 2;
      } else if (two === "ee" || two === "ea" || two === "ie" || two === "ei") {
        seq.push({ v: makeWeights(0.08, 0.05, 0.87, 0.00, 0.00, 0.00), dur: 1.30 });
        i += 2;
      } else if (two === "oo" || two === "ou" || two === "ow" || two === "oh" || two === "uu" || two === "tu") {
        seq.push({ v: makeWeights(0.05, 0.05, 0.00, 0.90, 0.00, 0.00), dur: 1.35 });
        i += 2;
      } else if (two === "th" || two === "sh" || two === "ch" || two === "jh" || two === "kh" || two === "bh") {
        seq.push({ v: makeWeights(0.70, 0.10, 0.15, 0.05, 0.00, 0.00), dur: 0.85 });
        i += 2;
      } else if (ch === "a") {
        seq.push({ v: makeWeights(0.08, 0.88, 0.04, 0.00, 0.00, 0.00), dur: 1.20 });
        i += 1;
      } else if (ch === "e" || ch === "i" || ch === "y") {
        seq.push({ v: makeWeights(0.12, 0.08, 0.80, 0.00, 0.00, 0.00), dur: 1.10 });
        i += 1;
      } else if (ch === "o" || ch === "u" || ch === "w") {
        seq.push({ v: makeWeights(0.06, 0.06, 0.00, 0.88, 0.00, 0.00), dur: 1.15 });
        i += 1;
      } else if ("pbm".includes(ch)) {
        // Bilabial closure: upper and lower lips gently press together on m/p/b
        seq.push({ v: makeWeights(0.05, 0.00, 0.00, 0.00, 0.00, 0.95), dur: 0.72 });
        i += 1;
      } else if ("fv".includes(ch)) {
        // Labiodental tuck: lower lip tucks gently while upper lip subtly lifts on f/v
        seq.push({ v: makeWeights(0.28, 0.00, 0.14, 0.00, 0.58, 0.00), dur: 0.75 });
        i += 1;
      } else {
        seq.push({ v: makeWeights(0.78, 0.08, 0.10, 0.04, 0.00, 0.00), dur: 0.68 });
        i += 1;
      }
    }
    return seq;
  }

  function buildTimeline(text) {
    const rawTokens = String(text || "").trim().split(/\s+/).filter(Boolean);
    if (rawTokens.length === 0) return [];

    const units = [];
    for (const tok of rawTokens) {
      const frames = tokenizeWordToVisemes(tok);
      for (const f of frames) units.push(f);
      if (/[,;:]$/.test(tok)) {
        units.push({ v: makeWeights(0, 0, 0, 0), dur: 1.5 });
      } else if (/[.!?]$/.test(tok)) {
        units.push({ v: makeWeights(0, 0, 0, 0), dur: 2.2 });
      } else {
        units.push({ v: makeWeights(0.18, 0, 0, 0), dur: 0.45 });
      }
    }

    let totalDur = 0;
    for (const u of units) totalDur += u.dur;
    if (totalDur <= 0) return [];

    let acc = 0;
    return units.map((u) => {
      const start = acc / totalDur;
      acc += u.dur;
      const end = acc / totalDur;
      return { start, end, v: u.v };
    });
  }

  class LipSyncController {
    constructor() {
      this.active = false;
      this.timeline = [];
      this.startedAt = 0;
      this.estimatedDurationSec = 2.0;
      this.lastTick = performance.now();
      this.envFloor = 0.02;
      this.envPeak = 0.12;

      this.state = {
        audioLevel: 0,
        openness: 0,
        upperLip: 0,
        lowerLip: 0,
        mid: 0,
        aa: 0,
        ee: 0,
        oo: 0,
        ff: 0,
        pp: 0,
        rest: 1,
      };
    }

    _lerpChannel(key, target, dt) {
      const current = this.state[key] || 0;
      const baseRate = target > current ? 0.38 : 0.24;
      const alpha = 1 - Math.pow(1 - baseRate, Math.max(0.2, Math.min(3.0, dt * 60)));
      let next = current + (target - current) * alpha;
      if (target <= 0 && next < 0.004) next = 0;
      this.state[key] = Math.max(0, Math.min(1, next));
    }

    startUtterance(text) {
      const clean = String(text || "").trim();
      const words = clean.split(/\s+/).filter(Boolean).length;
      this.timeline = buildTimeline(clean);
      this.estimatedDurationSec = Math.max(1.2, words * 0.34);
      this.startedAt = performance.now();
      this.active = true;
      this.envFloor = 0.018;
      this.envPeak = 0.10;
      this.lastTick = performance.now();
    }

    stop() {
      this.active = false;
      this.timeline = [];
      this.state.audioLevel = 0;
      this.state.openness = 0;
      this.state.upperLip = 0;
      this.state.lowerLip = 0;
      this.state.mid = 0;
      this.state.aa = 0;
      this.state.ee = 0;
      this.state.oo = 0;
      this.state.ff = 0;
      this.state.pp = 0;
      this.state.rest = 1;
    }

    sampleTimeline(progress) {
      if (!this.timeline.length) return makeWeights(0.25, 0.55, 0.12, 0.08);
      const p = Math.max(0, Math.min(0.9999, progress));
      for (let i = 0; i < this.timeline.length; i++) {
        const seg = this.timeline[i];
        if (p >= seg.start && p <= seg.end) {
          return seg.v;
        }
      }
      return this.timeline[this.timeline.length - 1].v;
    }

    analyzeAudio(analyser, timeData, freqData) {
      if (!analyser || !timeData) {
        return { rawRms: 0, rms: 0, bandEnergy: 0, f1: 0, f2: 0 };
      }
      analyser.getByteTimeDomainData(timeData);
      let sum = 0;
      for (let i = 0; i < timeData.length; i++) {
        const v = (timeData[i] - 128) / 128;
        sum += v * v;
      }
      const rawRms = Math.sqrt(sum / timeData.length);

      let bandEnergy = 0;
      let f1 = 0;
      let f2 = 0;
      if (freqData) {
        analyser.getByteFrequencyData(freqData);
        const sampleRate = analyser.context?.sampleRate || 48000;
        const fftSize = analyser.fftSize || freqData.length * 2 || 512;
        const binHz = sampleRate / fftSize;

        // 250Hz - 3500Hz vocal formant band
        const lowBin = Math.max(1, Math.floor(250 / binHz));
        const midBin = Math.max(lowBin + 1, Math.min(freqData.length - 1, Math.floor(950 / binHz)));
        const highBin = Math.max(midBin, Math.min(freqData.length - 1, Math.ceil(3500 / binHz)));

        let bandSum = 0;
        let bandCount = 0;
        let f1Sum = 0;
        let f1Count = 0;
        let f2Sum = 0;
        let f2Count = 0;
        const binVals = [];

        for (let b = lowBin; b <= highBin; b++) {
          const val = freqData[b] / 255;
          binVals.push(val);
          bandSum += val;
          bandCount += 1;
          if (b <= midBin) {
            f1Sum += val;
            f1Count += 1;
          } else {
            f2Sum += val;
            f2Count += 1;
          }
        }
        const bandMean = bandCount > 0 ? bandSum / bandCount : 0;
        binVals.sort((a, b) => b - a);
        const topK = Math.min(6, binVals.length);
        let topSum = 0;
        for (let k = 0; k < topK; k++) topSum += binVals[k];
        const bandPeak = topK > 0 ? topSum / topK : 0;
        bandEnergy = bandMean * 0.40 + bandPeak * 0.60;
        f1 = f1Count > 0 ? f1Sum / f1Count : 0;
        f2 = f2Count > 0 ? f2Sum / f2Count : 0;
      }

      const combinedRaw = bandEnergy > 0 ? Math.max(rawRms, bandEnergy * 0.55) : rawRms;
      const rms = (rawRms < 0.010 && bandEnergy < 0.025)
        ? 0
        : Math.min(1, Math.pow(Math.max(0, combinedRaw - 0.010) * 4.8, 0.72));
      return { rawRms: combinedRaw, rms, bandEnergy, f1, f2 };
    }

    // Called every frame (60fps) by avatar.js when idle so residual openness always returns to 0.000
    tickIdle(forcedDt = null) {
      if (this.active) return this.state;
      const now = performance.now();
      const dt = forcedDt !== null
        ? Math.min(0.05, Math.max(0.004, Number(forcedDt) || 0.016))
        : Math.min(0.05, Math.max(0.004, (now - this.lastTick) / 1000));
      this.lastTick = now;
      for (const ch of ["audioLevel", "openness", "upperLip", "lowerLip", "mid", "aa", "ee", "oo", "ff", "pp"]) {
        this._lerpChannel(ch, 0, dt);
      }
      if (this.state.openness < 0.005 && this.state.upperLip < 0.005 && this.state.pp < 0.005) {
        this.state.audioLevel = 0;
        this.state.openness = 0;
        this.state.upperLip = 0;
        this.state.lowerLip = 0;
        this.state.mid = 0;
        this.state.aa = 0;
        this.state.ee = 0;
        this.state.oo = 0;
        this.state.ff = 0;
        this.state.pp = 0;
        this.state.rest = 1;
      } else {
        this.state.rest = Math.max(0, 1 - (this.state.mid + this.state.aa + this.state.ee + this.state.oo + this.state.ff + this.state.pp));
      }
      return this.state;
    }

    tick({ audio = null, analyser = null, timeData = null, freqData = null, simSpeechLevel = 0, energy = 0, dt: forcedDt = null } = {}) {
      const now = performance.now();
      const dt = forcedDt !== null
        ? Math.min(0.05, Math.max(0.004, Number(forcedDt) || 0.016))
        : Math.min(0.05, Math.max(0.004, (now - this.lastTick) / 1000));
      this.lastTick = now;

      const simLevel = Math.max(0, Number(simSpeechLevel || energy || 0));
      const audioPlaying = Boolean(audio && !audio.paused && !audio.ended);

      let targetLevel = 0;
      let targetMid = 0;
      let targetAA = 0;
      let targetEE = 0;
      let targetOO = 0;
      let targetFF = 0;
      let targetPP = 0;
      let targetOpen = 0;
      let targetLower = 0;
      let targetUpper = 0;

      if (this.active && (audioPlaying || simLevel > 0)) {
        const hasLiveAnalyser = Boolean(audioPlaying && analyser && timeData);
        const acoustic = hasLiveAnalyser
          ? this.analyzeAudio(analyser, timeData, freqData)
          : { rawRms: simLevel * 0.22, rms: Math.min(1, simLevel), bandEnergy: simLevel * 0.65, f1: simLevel * 0.7, f2: simLevel * 0.4 };

        // Adaptive syllable-contrast envelope: opens cleanly on voiced peaks, dips cleanly between syllables/pauses
        const vocalEnergy = acoustic.f1 > 0 || acoustic.f2 > 0
          ? Math.max(acoustic.rawRms, acoustic.f1 * 0.44 + acoustic.f2 * 0.24)
          : acoustic.rawRms;

        if (vocalEnergy < this.envFloor) {
          this.envFloor = Math.max(0.010, this.envFloor * 0.85 + vocalEnergy * 0.15);
        } else {
          this.envFloor = Math.min(0.06, this.envFloor * 0.992 + vocalEnergy * 0.008);
        }
        if (vocalEnergy > this.envPeak) {
          this.envPeak = vocalEnergy;
        } else {
          this.envPeak = Math.max(this.envFloor + 0.045, this.envPeak * (1 - dt * 1.1));
        }

        const normEnv = Math.max(
          0,
          Math.min(1, (vocalEnergy - this.envFloor * 1.15) / Math.max(0.04, this.envPeak - this.envFloor))
        );

        let progress = 0;
        if (audio && audio.duration > 0 && isFinite(audio.duration)) {
          const effectiveDur = Math.max(0.3, audio.duration - 0.10);
          progress = Math.min(0.998, Math.max(0, (audio.currentTime - 0.03) / effectiveDur));
        } else {
          const elapsed = (now - this.startedAt) / 1000;
          progress = Math.min(0.98, elapsed / this.estimatedDurationSec);
        }

        const tv = this.sampleTimeline(progress);

        const fSum = acoustic.f1 + acoustic.f2 + 0.001;
        const acAA = Math.min(1, (acoustic.f1 * 1.5) / fSum);
        const acEE = Math.min(1, (acoustic.f2 * 1.7) / fSum);
        const acOO = acoustic.f1 > acoustic.f2 * 1.2 ? 0.85 : 0.15;

        const silentAudio = acoustic.rawRms < 0.010 && acoustic.bandEnergy < 0.025;
        const isBilabial = (tv.pp || 0) > 0.55 && normEnv < 0.62;
        const weakClosure = isBilabial;
        const rawSyllable = (silentAudio || weakClosure) ? 0.0 : Math.pow(Math.max(normEnv * 0.70, acoustic.rms * 0.85), 0.82);

        const phonemeAperture =
          (tv.aa || 0) * 0.92 +
          (tv.ee || 0) * 0.66 +
          (tv.oo || 0) * 0.68 +
          (tv.ff || 0) * 0.36 +
          (tv.mid || 0) * 0.42;
        const syllableAmp = rawSyllable * (0.46 + 0.54 * Math.max(0.36, phonemeAperture));

        targetLevel = acoustic.rms;
        // Conversational openness cap (0.74) prevents wide jaw snaps or excessive teeth exposure
        targetOpen = Math.min(0.74, syllableAmp);
        targetLower = targetOpen;

        const txtWeight = tv.rest > 0.72 ? 0.25 : 0.72;
        const acWeight = 1.0 - txtWeight;

        const wMidRaw = (tv.mid || 0) * txtWeight + (normEnv < 0.45 ? 0.45 : 0.15) * acWeight;
        const wAARaw = (tv.aa || 0) * txtWeight + acAA * acWeight;
        const wEERaw = (tv.ee || 0) * txtWeight + acEE * acWeight;
        const wOORaw = (tv.oo || 0) * txtWeight + acOO * acWeight;
        const wFFRaw = (tv.ff || 0) * txtWeight;
        const wPPRaw = (tv.pp || 0) * txtWeight;

        const pMid = Math.pow(wMidRaw, 1.8);
        const pAA = Math.pow(wAARaw, 1.8);
        const pEE = Math.pow(wEERaw, 1.8);
        const pOO = Math.pow(wOORaw, 1.8);
        const pFF = Math.pow(wFFRaw, 1.6);
        const pPP = Math.pow(wPPRaw, 1.6);
        const pSum = Math.max(0.001, pMid + pAA + pEE + pOO + pFF + pPP);

        targetMid = (pMid / pSum) * targetOpen;
        targetAA = (pAA / pSum) * targetOpen;
        targetEE = (pEE / pSum) * targetOpen;
        targetOO = (pOO / pSum) * targetOpen;
        targetFF = (pFF / pSum) * Math.max(0.25, targetOpen);
        targetPP = isBilabial ? Math.min(1, (tv.pp || 0.85) * Math.max(0.45, acoustic.rms + 0.35)) : 0;

        // Coordinated upper-lip articulation: 22% - 28% of lower-lip excursion
        const upperRatio = Math.max(
          0.22,
          Math.min(0.28, 0.24 + (tv.aa || 0) * 0.03 + (tv.oo || 0) * 0.02 - (tv.mid || 0) * 0.02)
        );
        targetUpper = targetLower > 0.005 ? targetLower * upperRatio : 0;
      }

      // 60 FPS lerp smoothing (attack 0.38, release 0.24)
      this._lerpChannel("audioLevel", targetLevel, dt);
      this._lerpChannel("openness", targetOpen, dt);
      this._lerpChannel("lowerLip", targetLower, dt);
      this._lerpChannel("upperLip", targetUpper, dt);
      this._lerpChannel("mid", targetMid, dt);
      this._lerpChannel("aa", targetAA, dt);
      this._lerpChannel("ee", targetEE, dt);
      this._lerpChannel("oo", targetOO, dt);
      this._lerpChannel("ff", targetFF, dt);
      this._lerpChannel("pp", targetPP, dt);

      // Keep upper-lip strictly coordinated at 22%–28% of lower-lip during speech, 0 on silence
      if (this.state.lowerLip > 0.004) {
        const minUp = this.state.lowerLip * 0.22;
        const maxUp = this.state.lowerLip * 0.28;
        if (this.state.upperLip < minUp) this.state.upperLip = minUp;
        else if (this.state.upperLip > maxUp) this.state.upperLip = maxUp;
      } else {
        this.state.lowerLip = 0;
        this.state.upperLip = 0;
      }

      const visSum = this.state.mid + this.state.aa + this.state.ee + this.state.oo + this.state.ff + this.state.pp;
      if (visSum > 1.0) {
        this.state.mid /= visSum;
        this.state.aa /= visSum;
        this.state.ee /= visSum;
        this.state.oo /= visSum;
        this.state.ff /= visSum;
        this.state.pp /= visSum;
        this.state.rest = 0;
      } else {
        this.state.rest = Math.max(0, 1 - visSum);
      }

      return this.state;
    }
  }

  if (typeof window !== "undefined") {
    window.VaniLipSync = new LipSyncController();
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { LipSyncController };
  }
})();
