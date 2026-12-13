// High-DPI Phosphor Oscilloscope Display
// Renders real-time Web Audio waveform blended with live shader/gravitational telemetry.

export class Oscilloscope {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 148;
    this.height = 68;
    this._resize();
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(110, Math.floor(rect.width || 148));
    const h = Math.max(54, Math.floor(rect.height || 68));
    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
      this.width = w;
      this.height = h;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  render(state, audioSamples) {
    this._resize();
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const midY = h * 0.5;

    // Slight phosphor persistence fade
    ctx.fillStyle = 'rgba(5, 9, 13, 0.42)';
    ctx.fillRect(0, 0, w, h);

    // Subtle calibration graticule grid
    ctx.strokeStyle = 'rgba(72, 168, 210, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < 6; x++) {
      const gx = Math.round((w / 6) * x) + 0.5;
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
    }
    for (let y = 1; y < 4; y++) {
      const gy = Math.round((h / 4) * y) + 0.5;
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
    }
    ctx.stroke();

    // Center axis ticks
    ctx.strokeStyle = 'rgba(92, 198, 240, 0.2)';
    ctx.beginPath();
    ctx.moveTo(0, Math.round(midY) + 0.5);
    ctx.lineTo(w, Math.round(midY) + 0.5);
    ctx.stroke();

    const power = state.power;
    if (power < 0.03) {
      // Dormant flat standby dot
      ctx.fillStyle = 'rgba(255, 123, 41, 0.35)';
      ctx.beginPath();
      ctx.arc(w * 0.5, midY, 1.8, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // Phosphor beam color shifts cleanly with active world & spectral mode
    const worldColors = [
      [255, 152, 64],   // 0: Singularity — warm solar amber
      [64, 224, 255],   // 1: Prisma — crystalline cyan
      [172, 128, 255],  // 2: Ferrofluid — bismuth violet
      [58, 242, 168],   // 3: Aether — aurora emerald
    ];
    let rgb = worldColors[state.world] || worldColors[0];
    if (state.spectralSmooth > 0.35) {
      rgb = [255, 86, 152];
    }

    const pulseBoost = Math.sin(state.pulseWave * Math.PI);
    const freqBase = (2.4 + state.world * 0.75 + state.energy * 3.8) * (state.freeze ? 0.35 : 1.0);
    const ampBase = (h * 0.25 + state.energy * h * 0.14 + pulseBoost * h * 0.16) * power;
    const t = state.realTime * (1.8 + Math.abs(state.timeScale) * 1.4);

    // Check if audio has real live energy
    let audioEnergy = 0;
    if (audioSamples) {
      for (let i = 0; i < audioSamples.length; i += 8) {
        audioEnergy += Math.abs(audioSamples[i] - 128);
      }
      audioEnergy /= (audioSamples.length / 8) * 128;
    }

    const drawTrace = (lineWidth, alpha, glow) => {
      ctx.save();
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
      if (glow > 0) {
        ctx.shadowColor = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.85)`;
        ctx.shadowBlur = glow;
      }
      ctx.beginPath();

      const N = 84;
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const x = u * w;
        const env = Math.sin(u * Math.PI); // Smooth tapered window at edges

        // Live mathematical harmonic waveform tied to shader state
        const synthWave =
          Math.sin(u * Math.PI * 2 * freqBase + t * 2.2) * 0.56 +
          Math.sin(u * Math.PI * 2 * (freqBase * 2.13) - t * 3.4) * 0.28 +
          Math.cos(u * Math.PI * 2 * (freqBase * 0.52) + t * 1.1) * 0.16;

        let sample = synthWave;
        if (audioSamples && audioEnergy > 0.008) {
          const idx = Math.min(audioSamples.length - 1, Math.floor(u * audioSamples.length));
          const audioVal = ((audioSamples[idx] - 128) / 128) * 2.4;
          sample = synthWave * 0.38 + audioVal * 0.95;
        }

        // Shockwave spike sweep across oscilloscope
        if (pulseBoost > 0.02) {
          const dWave = u - state.pulseWave;
          sample += Math.sin(dWave * 48) * Math.exp(-dWave * dWave * 65) * 1.25;
        }

        const y = midY + sample * ampBase * (0.25 + 0.75 * env);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    // Outer phosphor bloom + razor-sharp electron beam core
    drawTrace(3.2, 0.28, 9);
    drawTrace(1.35, 0.96, 3);
  }
}
