// DUSTLINE GP — all sound, synthesised.
//
// One job: every noise the game makes, from oscillators and filtered
// noise — no audio files, so the gate's "no network" rule is trivially
// met. Everything is lazy: nothing builds an AudioContext until the
// player first touches a control, and every call is a no-op before that
// (headless screenshots included).

/** A silent stand-in until the player interacts. */
export function createAudio() {
  const audio = {
    ctx: null,
    master: null,
    engineOsc: null,
    engineOsc2: null,
    engineGain: null,
    engineFilter: null,
    skidGain: null,
    muted: false,
    ready: false,

    /** Build the graph. Call from a user gesture (or the first key). */
    init() {
      if (this.ready) return;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
        // Engine: two detuned saws through a lowpass, pitch follows speed.
        this.engineOsc = this.ctx.createOscillator();
        this.engineOsc.type = 'sawtooth';
        this.engineOsc2 = this.ctx.createOscillator();
        this.engineOsc2.type = 'square';
        this.engineFilter = this.ctx.createBiquadFilter();
        this.engineFilter.type = 'lowpass';
        this.engineFilter.frequency.value = 900;
        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0;
        this.engineOsc.connect(this.engineFilter);
        this.engineOsc2.connect(this.engineFilter);
        this.engineFilter.connect(this.engineGain);
        this.engineGain.connect(this.master);
        this.engineOsc.frequency.value = 55;
        this.engineOsc2.frequency.value = 55 * 1.5;
        this.engineOsc.start();
        this.engineOsc2.start();
        // Skid: a loop of white noise through a bandpass.
        const len = this.ctx.sampleRate * 1;
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
        const noise = this.ctx.createBufferSource();
        noise.buffer = buf;
        noise.loop = true;
        const band = this.ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = 1400;
        band.Q.value = 0.8;
        this.skidGain = this.ctx.createGain();
        this.skidGain.gain.value = 0;
        noise.connect(band);
        band.connect(this.skidGain);
        this.skidGain.connect(this.master);
        noise.start();
        this.ready = true;
      } catch {
        // No audio on this machine: the game stays silent and playable.
      }
    },

    /** Engine hum follows the player's speed; skid follows the slide. */
    update(speed, topSpeed, slip, drifting) {
      if (!this.ready || this.muted) return;
      const t = this.ctx.currentTime;
      const norm = Math.min(1, Math.max(0, speed / topSpeed));
      const freq = 58 + norm * 210;
      this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
      this.engineOsc2.frequency.setTargetAtTime(freq * 1.494, t, 0.05);
      this.engineGain.gain.setTargetAtTime(0.045 + norm * 0.075, t, 0.08);
      this.engineFilter.frequency.setTargetAtTime(500 + norm * 2400, t, 0.08);
      const skid = drifting ? Math.min(0.16, slip / 2400) : 0;
      this.skidGain.gain.setTargetAtTime(skid, t, 0.06);
    },

    setMuted(muted) {
      this.muted = muted;
      if (this.ready) this.master.gain.value = muted ? 0 : 0.5;
    },

    /** One short tone: countdown ticks, the GO, the lap chime. */
    beep(freq, seconds, type = 'sine', volume = 0.22) {
      if (!this.ready || this.muted) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + seconds + 0.02);
    },

    /** A low thud for a car-to-car hit. */
    thud() {
      if (!this.ready || this.muted) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.16);
      gain.gain.setValueAtTime(0.5, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.2);
    },

    /** The finish fanfare: four rising notes, no file. */
    fanfare() {
      if (!this.ready || this.muted) return;
      [523, 659, 784, 1047].forEach((freq, i) => {
        window.setTimeout(() => this.beep(freq, 0.34, 'triangle', 0.24), i * 130);
      });
    },

    stopEngine() {
      if (!this.ready) return;
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      this.skidGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    },
  };
  return audio;
}
