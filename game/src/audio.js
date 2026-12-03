// DUSTLINE GP v2 — all sound, synthesised.
//
// One job: every noise the game makes, from oscillators and filtered
// noise — no audio files, so the gate's "no network" rule is trivially
// met. Everything is lazy: nothing builds an AudioContext until the
// player presses a key. The engine is two detuned saws through a lowpass
// whose frequency follows speed; the skid is band-passed noise. Each
// track has its own music: a small step sequencer (canyon is laid-back,
// neon is synthwave, lava drives hard) that plays only while racing.

const MUSIC = {
  canyon: { bpm: 100, bass: [55, 0, 55, 0, 65.4, 0, 49, 0], arp: [220, 0, 261.6, 329.6, 0, 261.6, 220, 0], wave: 'triangle' },
  neon: { bpm: 122, bass: [55, 55, 65.4, 55, 49, 55, 58.3, 65.4], arp: [440, 523.3, 659.3, 523.3, 440, 349.2, 392, 523.3], wave: 'square' },
  lava: { bpm: 140, bass: [49, 0, 49, 49, 0, 58.3, 0, 49], arp: [196, 0, 233.1, 0, 196, 0, 261.6, 0], wave: 'sawtooth' },
};

export function createAudio() {
  let ac = null;
  let engine = null;
  let skid = null;
  let muted = false;
  let musicTheme = 'canyon';
  let musicTimer = null;
  let nextNoteTime = 0;
  let step = 0;

  function ctx() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }

  function tone(freq, dur, type, gain, when = 0) {
    const c = ctx();
    if (!c || muted) return;
    const t0 = c.currentTime + when;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  function noise(dur, filterFreq, gain, type = 'bandpass') {
    const c = ctx();
    if (!c || muted) return;
    const t0 = c.currentTime;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = filterFreq;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(c.destination);
    src.start(t0);
  }

  function startEngine() {
    const c = ctx();
    if (!c || engine) return;
    const g = c.createGain();
    g.gain.value = 0;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 400;
    const o1 = c.createOscillator();
    const o2 = c.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'sawtooth';
    o1.frequency.value = 60;
    o2.frequency.value = 63;
    o1.connect(f);
    o2.connect(f);
    f.connect(g);
    g.connect(c.destination);
    o1.start();
    o2.start();
    engine = { o1, o2, f, g };
  }

  function updateEngine(speedNorm, drifting, nitro) {
    if (!engine || muted) return;
    const c = ctx();
    if (!c) return;
    const t = c.currentTime;
    const freq = 55 + speedNorm * 165 + (nitro ? 40 : 0);
    engine.o1.frequency.setTargetAtTime(freq, t, 0.08);
    engine.o2.frequency.setTargetAtTime(freq * 1.01 + 2, t, 0.08);
    engine.f.frequency.setTargetAtTime(350 + speedNorm * 1400, t, 0.1);
    engine.g.gain.setTargetAtTime(drifting ? 0.075 : 0.05, t, 0.1);
  }

  function stopEngine() {
    if (!engine) return;
    try {
      engine.o1.stop();
      engine.o2.stop();
    } catch { /* already stopped */ }
    engine.g.disconnect();
    engine = null;
  }

  function startSkid() {
    const c = ctx();
    if (!c || skid) return;
    const len = c.sampleRate;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900;
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(f);
    f.connect(g);
    g.connect(c.destination);
    src.start();
    skid = { src, g };
  }

  function updateSkid(on) {
    if (!skid) return;
    const c = ctx();
    if (!c) return;
    skid.g.gain.setTargetAtTime(on && !muted ? 0.045 : 0, c.currentTime, 0.05);
  }

  function stopSkid() {
    if (!skid) return;
    try { skid.src.stop(); } catch { /* already stopped */ }
    skid.g.disconnect();
    skid = null;
  }

  // ---- music: a step sequencer, one 8-step pattern per track ----
  function scheduleMusic() {
    const c = ctx();
    if (!c) return;
    const pat = MUSIC[musicTheme];
    const stepDur = 60 / pat.bpm / 2;
    while (nextNoteTime < c.currentTime + 0.25) {
      const i = step % 8;
      const bass = pat.bass[i];
      const arp = pat.arp[i];
      if (bass && !muted) {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = 'triangle';
        o.frequency.value = bass;
        g.gain.setValueAtTime(0.0001, nextNoteTime);
        g.gain.linearRampToValueAtTime(0.11, nextNoteTime + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, nextNoteTime + stepDur * 1.8);
        o.connect(g);
        g.connect(c.destination);
        o.start(nextNoteTime);
        o.stop(nextNoteTime + stepDur * 2);
      }
      if (arp && !muted) {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = pat.wave;
        o.frequency.value = arp;
        g.gain.setValueAtTime(0.0001, nextNoteTime);
        g.gain.linearRampToValueAtTime(0.035, nextNoteTime + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, nextNoteTime + stepDur * 0.9);
        o.connect(g);
        g.connect(c.destination);
        o.start(nextNoteTime);
        o.stop(nextNoteTime + stepDur);
      }
      nextNoteTime += stepDur;
      step += 1;
    }
  }

  function startMusic(theme) {
    const c = ctx();
    if (!c) return;
    if (theme) musicTheme = theme;
    if (musicTimer) return;
    nextNoteTime = c.currentTime + 0.1;
    step = 0;
    musicTimer = setInterval(scheduleMusic, 90);
  }

  function stopMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  return {
    startEngine, updateEngine, stopEngine,
    startSkid, updateSkid, stopSkid,
    startMusic, stopMusic,
    setMusic(theme) { musicTheme = theme; },
    beep() { tone(880, 0.12, 'square', 0.12); },
    go() { tone(1320, 0.3, 'square', 0.14); tone(660, 0.3, 'square', 0.1, 0.02); },
    thud() { noise(0.18, 220, 0.25, 'lowpass'); tone(70, 0.15, 'sine', 0.2); },
    oil() { noise(0.4, 500, 0.15); tone(220, 0.3, 'sine', 0.1); },
    pickup() { tone(660, 0.1, 'square', 0.1); tone(880, 0.1, 'square', 0.1, 0.07); tone(1320, 0.16, 'square', 0.1, 0.14); },
    combo(level) { tone(440 + level * 110, 0.12, 'square', 0.11); tone(660 + level * 110, 0.14, 'square', 0.11, 0.08); },
    lap() { tone(1046, 0.12, 'triangle', 0.12); tone(1318, 0.2, 'triangle', 0.12, 0.1); },
    fanfare() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, 'triangle', 0.13, i * 0.13));
      tone(1318, 0.6, 'triangle', 0.13, 0.55);
    },
    setMuted(m) {
      muted = m;
      if (muted) stopMusic();
    },
    get muted() { return muted; },
  };
}
