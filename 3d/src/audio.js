// audio.js: Prosedürel Web Audio API yılbaşı müzik kutusu / celesta arpeji ve geçiş çanları.
// Harici ses dosyası kullanmaz; kullanıcı "🎵 Ses" düğmesine tıklayana kadar tamamen sessizdir.

const NOTE_HZ = {
  Bb2: 116.54,
  C3: 130.81,
  D3: 146.83,
  F3: 174.61,
  Bb4: 466.16,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
  Bb5: 932.33,
  C6: 1046.5,
  D6: 1174.66,
  E6: 1318.51,
  F6: 1396.91,
  G6: 1567.98,
  A6: 1760.0,
};

// Sıcak, nostaljik kış müzik kutusu arpej döngüsü (32 sekizlik adım, ~96 BPM)
const ARPEGGIO_STEPS = [
  // Fmaj7
  { note: 'F5', bass: 'F3', vel: 0.92 },
  { note: 'A5', vel: 0.72 },
  { note: 'C6', vel: 0.86 },
  { note: 'E6', vel: 0.68 },
  { note: 'C6', vel: 0.64 },
  { note: 'A5', vel: 0.58 },
  { note: 'G5', vel: 0.74 },
  { note: null, vel: 0 },
  // Dm9
  { note: 'D5', bass: 'D3', vel: 0.88 },
  { note: 'F5', vel: 0.70 },
  { note: 'A5', vel: 0.84 },
  { note: 'E6', vel: 0.72 },
  { note: 'D6', vel: 0.76 },
  { note: 'A5', vel: 0.62 },
  { note: 'F5', vel: 0.58 },
  { note: null, vel: 0 },
  // Bbmaj7
  { note: 'Bb4', bass: 'Bb2', vel: 0.88 },
  { note: 'D5', vel: 0.68 },
  { note: 'F5', vel: 0.82 },
  { note: 'A5', vel: 0.78 },
  { note: 'G5', vel: 0.70 },
  { note: 'F5', vel: 0.62 },
  { note: 'D5', vel: 0.56 },
  { note: null, vel: 0 },
  // C9sus4 -> C7
  { note: 'C5', bass: 'C3', vel: 0.86 },
  { note: 'G5', vel: 0.74 },
  { note: 'Bb5', vel: 0.80 },
  { note: 'D6', vel: 0.72 },
  { note: 'C6', vel: 0.78 },
  { note: 'G5', vel: 0.62 },
  { note: 'E5', vel: 0.58 },
  { note: null, vel: 0 },
];

const STEP_DURATION = 0.3125; // ~96 BPM 8th-note

function seededNoise(seed = 20261225) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

function createHallImpulse(ctx, seconds = 2.1, decay = 2.8) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = seededNoise(90421);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      const raw = rand();
      // Yumuşak alçak geçiren yankı kuyruğu
      lp = lp * 0.74 + raw * 0.26;
      data[i] = lp * env * 0.65;
    }
  }
  return buffer;
}

export function createHolidayAudio() {
  let ctx = null;
  let dryBus = null;
  let wetBus = null;
  let masterGain = null;
  let enabled = false;
  let timerId = null;
  let nextStepTime = 0;
  let stepIndex = 0;

  function ensureContext() {
    if (ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      ctx = new AudioCtx();

      dryBus = ctx.createGain();
      dryBus.gain.value = 0.78;

      wetBus = ctx.createGain();
      wetBus.gain.value = 0.42;

      const convolver = ctx.createConvolver();
      convolver.buffer = createHallImpulse(ctx);

      const reverbFilter = ctx.createBiquadFilter();
      reverbFilter.type = 'lowpass';
      reverbFilter.frequency.value = 2600;
      reverbFilter.Q.value = 0.7;

      const masterFilter = ctx.createBiquadFilter();
      masterFilter.type = 'lowpass';
      masterFilter.frequency.value = 5800;
      masterFilter.Q.value = 0.65;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.18;

      masterGain = ctx.createGain();
      masterGain.gain.value = 0.0001;

      dryBus.connect(masterFilter);
      wetBus.connect(convolver);
      convolver.connect(reverbFilter);
      reverbFilter.connect(masterFilter);

      masterFilter.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function triggerCelestaNote(freq, startTime, velocity = 0.8, duration = 1.45) {
    if (!ctx || !dryBus || !wetBus) return;
    const endTime = startTime + duration;
    const voiceGain = ctx.createGain();
    const peak = 0.13 * velocity;

    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peak, startTime + 0.005);
    voiceGain.gain.exponentialRampToValueAtTime(peak * 0.26, startTime + 0.24);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    voiceGain.connect(dryBus);
    voiceGain.connect(wetBus);

    // Temel sıcak sinüs tonu
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);
    osc1.connect(voiceGain);

    // Kristal 2. harmonik (celesta / müzik kutusu parlaklığı)
    const osc2 = ctx.createOscillator();
    const overGain = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, startTime);
    overGain.gain.setValueAtTime(0.24, startTime);
    overGain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.45);
    osc2.connect(overGain);
    overGain.connect(voiceGain);

    // İnce müzik kutusu tırnak darbesi
    const osc3 = ctx.createOscillator();
    const tineGain = ctx.createGain();
    osc3.type = 'triangle';
    osc3.frequency.setValueAtTime(freq * 3, startTime);
    tineGain.gain.setValueAtTime(0.075, startTime);
    tineGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.07);
    osc3.connect(tineGain);
    tineGain.connect(voiceGain);

    osc1.start(startTime);
    osc2.start(startTime);
    osc3.start(startTime);
    osc1.stop(endTime + 0.02);
    osc2.stop(endTime + 0.02);
    osc3.stop(startTime + 0.09);
  }

  function triggerWarmBass(freq, startTime, duration = 2.3) {
    if (!ctx || !dryBus || !wetBus) return;
    const endTime = startTime + duration;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(360, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.045, startTime + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dryBus);
    gain.connect(wetBus);

    osc.start(startTime);
    osc.stop(endTime + 0.02);
  }

  function triggerBellTone(freq, startTime, velocity = 0.85, duration = 1.2) {
    if (!ctx || !dryBus || !wetBus) return;
    const endTime = startTime + duration;
    const gain = ctx.createGain();
    const peak = 0.14 * velocity;

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    gain.connect(dryBus);
    gain.connect(wetBus);

    const fundamental = ctx.createOscillator();
    fundamental.type = 'sine';
    fundamental.frequency.setValueAtTime(freq, startTime);
    fundamental.connect(gain);

    // Çan karakterli kısmi armonik (2.756x)
    const partial = ctx.createOscillator();
    const pGain = ctx.createGain();
    partial.type = 'sine';
    partial.frequency.setValueAtTime(freq * 2.756, startTime);
    pGain.gain.setValueAtTime(0.16, startTime);
    pGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.34);
    partial.connect(pGain);
    pGain.connect(gain);

    fundamental.start(startTime);
    partial.start(startTime);
    fundamental.stop(endTime + 0.02);
    partial.stop(startTime + 0.38);
  }

  function scheduleLoop() {
    if (!enabled || !ctx || ctx.state !== 'running') return;
    const lookahead = 0.28;
    while (nextStepTime < ctx.currentTime + lookahead) {
      const step = ARPEGGIO_STEPS[stepIndex % ARPEGGIO_STEPS.length];
      if (step.bass && NOTE_HZ[step.bass]) {
        triggerWarmBass(NOTE_HZ[step.bass], nextStepTime);
      }
      if (step.note && NOTE_HZ[step.note]) {
        triggerCelestaNote(NOTE_HZ[step.note], nextStepTime, step.vel);
      }
      nextStepTime += STEP_DURATION;
      stepIndex = (stepIndex + 1) % ARPEGGIO_STEPS.length;
    }
  }

  function startScheduler() {
    if (!ctx) return;
    if (timerId !== null) clearInterval(timerId);
    nextStepTime = ctx.currentTime + 0.06;
    scheduleLoop();
    timerId = setInterval(scheduleLoop, 110);
  }

  function stopScheduler() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function playChime(kind = 'tree') {
    if (!enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime + 0.01;
    if (kind === 'qr') {
      triggerBellTone(NOTE_HZ.C6, now, 0.85, 0.95);
      triggerBellTone(NOTE_HZ.G6, now + 0.085, 0.78, 1.25);
    } else if (kind === 'tree') {
      triggerCelestaNote(NOTE_HZ.F5, now, 0.82, 1.0);
      triggerCelestaNote(NOTE_HZ.A5, now + 0.075, 0.80, 1.1);
      triggerBellTone(NOTE_HZ.C6, now + 0.15, 0.78, 1.35);
    } else {
      triggerBellTone(NOTE_HZ.E6, now, 0.65, 0.85);
    }
  }

  function toggle() {
    if (!enabled) {
      if (!ensureContext()) return false;
      enabled = true;
      const now = ctx.currentTime;
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
          if (!enabled || !ctx) return;
          const t = ctx.currentTime;
          masterGain.gain.cancelScheduledValues(t);
          masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), t);
          masterGain.gain.linearRampToValueAtTime(0.42, t + 0.25);
          startScheduler();
          playChime('tree');
        }).catch(() => {});
      } else {
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
        masterGain.gain.linearRampToValueAtTime(0.42, now + 0.25);
        startScheduler();
        playChime('tree');
      }
      return true;
    }

    enabled = false;
    stopScheduler();
    if (ctx && masterGain) {
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      setTimeout(() => {
        if (!enabled && ctx && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 260);
    }
    return false;
  }

  return {
    toggle,
    isEnabled: () => enabled,
    playChime,
  };
}
