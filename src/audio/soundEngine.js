// Pure Web Audio API procedural sound engine:
// - Physically modeled tactile mechanical switch clicks, heavy breaker relay,
//   mechanical keycaps, analog knob detents, and gravitational shockwave bass boom.
// - Per-world generative harmonic stereo ambient drone + live AnalyserNode for oscilloscope.

const WORLD_CHORDS = [
  // 0: SINGULARITY — Deep Interstellar D-minor / suspended cosmic fifths
  [55.0, 82.41, 110.0, 164.81, 220.0],
  // 1: PRISMA — Crystalline Lydian glass harmonics (C - G - D - F# - B)
  [65.41, 98.0, 146.83, 185.0, 246.94],
  // 2: FERROFLUID — Resonant dark metallic industrial drone (Eb - Bb - F - Gb)
  [51.91, 77.78, 116.54, 155.56, 174.61],
  // 3: AETHER — Ethereal aurora major 9th choir pad (F - C - G - A - E)
  [58.27, 87.31, 130.81, 174.61, 261.63],
];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.droneGain = null;
    this.droneFilter = null;
    this.analyser = null;
    this.noiseBuffer = null;

    this.ambientEnabled = false;
    this.powerOn = true;
    this.currentWorld = 0;
    this.droneVoices = [];
    this.lfo = null;
    this.timeData = new Uint8Array(256);
  }

  _ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.82;
      this.timeData = new Uint8Array(this.analyser.fftSize);

      // Gentle master limiter/compressor
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.005;
      comp.release.value = 0.16;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.9;

      this.droneGain = this.ctx.createGain();
      this.droneGain.gain.value = 0.0001;

      this.droneFilter = this.ctx.createBiquadFilter();
      this.droneFilter.type = 'lowpass';
      this.droneFilter.frequency.value = 520;
      this.droneFilter.Q.value = 2.2;

      this.sfxGain.connect(comp);
      this.droneGain.connect(this.droneFilter);
      this.droneFilter.connect(comp);
      comp.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // Generate reusable filtered noise buffer for crisp mechanical transients
      const len = Math.floor(this.ctx.sampleRate * 0.45);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this._initDroneVoices();
      return true;
    } catch {
      return false;
    }
  }

  _initDroneVoices() {
    const ctx = this.ctx;
    const chord = WORLD_CHORDS[this.currentWorld];

    // Subtle slow breathing LFO modulating filter cutoff
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'sine';
    this.lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    this.lfo.connect(lfoGain);
    lfoGain.connect(this.droneFilter.frequency);
    this.lfo.start();

    this.droneVoices = chord.map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : idx % 2 === 0 ? 'triangle' : 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = (idx - 2) * 4.5;

      const vGain = ctx.createGain();
      vGain.gain.value = idx === 0 ? 0.28 : idx < 3 ? 0.12 : 0.055;

      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = ((idx % 2 === 0 ? -1 : 1) * (idx * 0.18));
        osc.connect(vGain);
        vGain.connect(panner);
        panner.connect(this.droneGain);
      } else {
        osc.connect(vGain);
        vGain.connect(this.droneGain);
      }
      osc.start();
      return { osc, vGain };
    });
  }

  setAmbient(enabled) {
    this.ambientEnabled = enabled;
    if (!this._ensureContext()) return;
    const now = this.ctx.currentTime;
    const target = enabled && this.powerOn ? 0.42 : 0.0001;
    this.droneGain.gain.cancelScheduledValues(now);
    this.droneGain.gain.setTargetAtTime(target, now, enabled ? 0.35 : 0.14);
  }

  setWorld(worldIdx) {
    this.currentWorld = worldIdx;
    if (!this.ctx || !this.droneVoices.length) return;
    const now = this.ctx.currentTime;
    const chord = WORLD_CHORDS[worldIdx] || WORLD_CHORDS[0];
    this.droneVoices.forEach((voice, i) => {
      voice.osc.frequency.cancelScheduledValues(now);
      voice.osc.frequency.exponentialRampToValueAtTime(chord[i], now + 0.65);
    });
  }

  modulateDrone(energy, timeScale, spectral) {
    if (!this.ctx || !this.droneFilter || !this.ambientEnabled || !this.powerOn) return;
    const now = this.ctx.currentTime;
    const baseFreq = 320 + energy * 920 + spectral * 650 + Math.abs(timeScale) * 140;
    this.droneFilter.frequency.setTargetAtTime(Math.min(baseFreq, 3400), now, 0.12);
    this.droneFilter.Q.setTargetAtTime(1.8 + spectral * 4.5, now, 0.15);
  }

  // Crisp metallic toggle switch snap (2-stage click + spring body)
  playToggle(isOn) {
    if (!this._ensureContext()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Metallic contact snap (bandpassed noise burst)
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isOn ? 2900 : 2100;
    bp.Q.value = 3.2;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.32, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(now);
    noise.stop(now + 0.03);

    // 2. Tactile spring body resonance
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isOn ? 520 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(isOn ? 165 : 115, now + 0.035);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.24, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    osc.connect(oGain);
    oGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.048);

    // 3. Subtle electronic confirmation chirp
    const ping = ctx.createOscillator();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(isOn ? 1180 : 740, now + 0.01);
    ping.frequency.exponentialRampToValueAtTime(isOn ? 1480 : 520, now + 0.065);
    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.045, now + 0.01);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    ping.connect(pGain);
    pGain.connect(this.sfxGain);
    ping.start(now + 0.01);
    ping.stop(now + 0.08);
  }

  // Heavy guarded master power breaker switch + CRT power surge / discharge
  playBreaker(isOn) {
    this.powerOn = isOn;
    if (!this._ensureContext()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Mechanical heavy steel clunk
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(isOn ? 145 : 120, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.095);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.55, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    thud.connect(thudGain);
    thudGain.connect(this.sfxGain);
    thud.start(now);
    thud.stop(now + 0.12);

    // Metal latch clack
    const clack = ctx.createBufferSource();
    clack.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = isOn ? 1850 : 1400;
    hp.Q.value = 2.0;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.45, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    clack.connect(hp);
    hp.connect(cGain);
    cGain.connect(this.sfxGain);
    clack.start(now);
    clack.stop(now + 0.05);

    // Power-up capacitor whine OR CRT power-down pitch collapse
    const sweep = ctx.createOscillator();
    sweep.type = isOn ? 'sawtooth' : 'sine';
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = isOn ? 1400 : 1900;

    const sGain = ctx.createGain();
    if (isOn) {
      sweep.frequency.setValueAtTime(65, now + 0.03);
      sweep.frequency.exponentialRampToValueAtTime(330, now + 0.42);
      sGain.gain.setValueAtTime(0.001, now + 0.02);
      sGain.gain.linearRampToValueAtTime(0.14, now + 0.18);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    } else {
      sweep.frequency.setValueAtTime(1450, now);
      sweep.frequency.exponentialRampToValueAtTime(48, now + 0.38);
      sGain.gain.setValueAtTime(0.16, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    }

    sweep.connect(filt);
    filt.connect(sGain);
    sGain.connect(this.sfxGain);
    sweep.start(now);
    sweep.stop(now + 0.62);

    // Fade ambient drone in/out with master power
    if (this.droneGain) {
      const target = isOn && this.ambientEnabled ? 0.42 : 0.0001;
      this.droneGain.gain.cancelScheduledValues(now);
      this.droneGain.gain.setTargetAtTime(target, now, isOn ? 0.35 : 0.09);
    }
  }

  // Tactile mechanical keycap switch for switching 3D worlds
  playKeycap(worldIdx = 0) {
    if (!this._ensureContext()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Deep PBT keycap thock
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(280 + worldIdx * 35, now);
    body.frequency.exponentialRampToValueAtTime(82, now + 0.048);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.32, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    body.connect(bGain);
    bGain.connect(this.sfxGain);
    body.start(now);
    body.stop(now + 0.06);

    // Switch stem click
    const click = ctx.createBufferSource();
    click.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3400;
    bp.Q.value = 3.8;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.26, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
    click.connect(bp);
    bp.connect(cGain);
    cGain.connect(this.sfxGain);
    click.start(now);
    click.stop(now + 0.025);

    // Subtle harmonic relay chime tailored to selected world
    const chord = WORLD_CHORDS[worldIdx] || WORLD_CHORDS[0];
    const chime = ctx.createOscillator();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(chord[3] * 2.0, now + 0.015);
    const chGain = ctx.createGain();
    chGain.gain.setValueAtTime(0.06, now + 0.015);
    chGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    chime.connect(chGain);
    chGain.connect(this.sfxGain);
    chime.start(now + 0.015);
    chime.stop(now + 0.26);
  }

  // Soft rotary encoder detent micro-tick
  playDetent() {
    if (!this._ensureContext()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.012);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.015);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.018);
  }

  // Deep gravitational shockwave sub-bass pulse
  playShockwave() {
    if (!this._ensureContext()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Cinematic sub drop
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.65);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.55, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.82);

    // Filtered gravitational air burst
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(1600, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + 0.45);
    lp.Q.value = 1.6;
    const aGain = ctx.createGain();
    aGain.gain.setValueAtTime(0.28, now);
    aGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    air.connect(lp);
    lp.connect(aGain);
    aGain.connect(this.sfxGain);
    air.start(now);
    air.stop(now + 0.48);

    // Shimmering harmonic ping
    const chord = WORLD_CHORDS[this.currentWorld] || WORLD_CHORDS[0];
    const ping = ctx.createOscillator();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(chord[4] * 2.0, now);
    ping.frequency.exponentialRampToValueAtTime(chord[2] * 2.0, now + 0.48);
    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.09, now);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    ping.connect(pGain);
    pGain.connect(this.sfxGain);
    ping.start(now);
    ping.stop(now + 0.55);
  }

  // Returns normalized waveform array [-1..1] for the live oscilloscope display
  getWaveformSamples() {
    if (!this.analyser || !this.ctx || this.ctx.state !== 'running') {
      return null;
    }
    this.analyser.getByteTimeDomainData(this.timeData);
    return this.timeData;
  }
}
