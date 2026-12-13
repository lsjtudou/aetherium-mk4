import { AetherRenderer } from './engine/renderer.js';
import { SoundEngine } from './audio/soundEngine.js';
import { Oscilloscope } from './ui/oscilloscope.js';
import { RotaryKnob } from './ui/rotaryKnob.js';

const WORLDS = [
  {
    code: '01 · KERR SINGULARITY',
    cn: '相对论黑洞',
    accent: '#ff9442',
    defaultCam: { yaw: 0.36, pitch: 0.19, dist: 14.6 },
    exposure: 1.08,
  },
  {
    code: '02 · HYPER-PRISMA',
    cn: '折射色散晶体',
    accent: '#38e4ff',
    defaultCam: { yaw: 0.65, pitch: 0.28, dist: 7.4 },
    exposure: 1.05,
  },
  {
    code: '03 · FERROFLUID CORE',
    cn: '交互磁流体奇点',
    accent: '#b88cff',
    defaultCam: { yaw: 0.25, pitch: 0.16, dist: 7.35 },
    exposure: 1.12,
  },
  {
    code: '04 · QUANTUM AETHER',
    cn: '体积量子星云',
    accent: '#34f5a3',
    defaultCam: { yaw: 0.42, pitch: 0.22, dist: 8.8 },
    exposure: 1.06,
  },
];

// ============================================================
// Application State
// ============================================================

const state = {
  realTime: 0,
  simTime: 0,
  world: 0,
  worldPrev: 0,
  worldBlend: 1,

  // Master Power (animated smoothly for CRT beam collapse/ignition)
  powerOn: true,
  power: 1.0,

  // Switches & smooth GPU uniforms
  bloom: true,
  bloomSmooth: 1.0,
  field: true,
  fieldSmooth: 1.0,
  spectral: false,
  spectralSmooth: 0.0,
  freeze: false,
  autoOrbit: true,
  audioAmbient: false,
  highQuality: true,
  hudHidden: false,

  // Analog parameters
  timeScale: 1.0,
  energy: 0.55,
  chromatic: 0.38,
  exposure: WORLDS[0].exposure,

  // Transients
  pulseWave: 0.0,
  pulseActive: false,
  transition: 0.0,
  pendingWorld: null,

  // Orbital Camera with smooth physical inertia
  camYaw: WORLDS[0].defaultCam.yaw,
  camPitch: WORLDS[0].defaultCam.pitch,
  camDist: WORLDS[0].defaultCam.dist,
  targetYaw: WORLDS[0].defaultCam.yaw,
  targetPitch: WORLDS[0].defaultCam.pitch,
  targetDist: WORLDS[0].defaultCam.dist,

  // Smooth 3D Cursor Gravity Attractor (normalized 0..1, bottom-left origin)
  cursorX: 0.5,
  cursorY: 0.54,
  targetCursorX: 0.5,
  targetCursorY: 0.54,
  cursorActive: false,
  cursorActiveSmooth: 0.0,
};

// ============================================================
// Initialization
// ============================================================

const glCanvas = document.getElementById('gl-canvas');
const scopeCanvas = document.getElementById('scope-canvas');

let renderer;
try {
  renderer = new AetherRenderer(glCanvas);
} catch (err) {
  document.body.innerHTML = `
    <div style="display:flex;height:100vh;align-items:center;justify-content:center;background:#05070c;color:#eef2f8;font-family:monospace;padding:32px;text-align:center;">
      <div>
        <h2 style="color:#ff8c38;margin-bottom:12px;">AETHERIUM // WEBGL2 INITIALIZATION ERROR</h2>
        <pre style="color:#9aa7bd;white-space:pre-wrap;max-width:680px;text-align:left;background:#0e121a;padding:16px;border-radius:8px;">${err.message}</pre>
      </div>
    </div>`;
  throw err;
}

const sound = new SoundEngine();
const scope = new Oscilloscope(scopeCanvas);

// DOM references
const elSpecimenCode = document.getElementById('specimen-code');
const elSpecimenCn = document.getElementById('specimen-cn');
const elStatFps = document.getElementById('stat-fps');
const elStatRes = document.getElementById('stat-res');
const elStatPipeline = document.getElementById('stat-pipeline');
const elSpecGpu = document.getElementById('spec-gpu');
const elBreaker = document.getElementById('switch-power');
const elBreakerStatus = document.getElementById('breaker-status');
const elScopeTag = document.getElementById('scope-tag');
const elPulseBtn = document.getElementById('btn-pulse');
const elSpecsPopover = document.getElementById('specs-popover');
const elGestureHint = document.getElementById('gesture-hint');

elStatPipeline.textContent = renderer.hdrSupported ? 'HDR16F' : 'LDR8';
elSpecGpu.textContent = renderer.gpuRenderer;

function handleResize() {
  const scale = state.highQuality ? 1.0 : 0.68;
  renderer.resize(window.innerWidth, window.innerHeight, scale);
  elStatRes.textContent = `${renderer.renderWidth}×${renderer.renderHeight}`;
}
window.addEventListener('resize', handleResize);
handleResize();

// ============================================================
// Control Actions
// ============================================================

function selectWorld(idx, silent = false) {
  if (idx < 0 || idx >= WORLDS.length) return;
  if (idx === state.world && state.pendingWorld === null) return;

  if (!silent) sound.playKeycap(idx);
  sound.setWorld(idx);

  // Start electromagnetic transition pulse; swap world cleanly near peak
  state.pendingWorld = idx;
  state.transition = 0.001;

  const meta = WORLDS[idx];
  document.documentElement.style.setProperty('--accent-active', meta.accent);
  elSpecimenCode.textContent = meta.code;
  elSpecimenCn.textContent = meta.cn;

  document.querySelectorAll('.specimen-key').forEach((btn) => {
    const active = Number(btn.dataset.world) === idx;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
  });

  // Gently frame optimal viewing distance for the newly selected specimen
  state.targetDist = meta.defaultCam.dist;
  state.targetPitch = meta.defaultCam.pitch;
}

function togglePower(forceState) {
  const next = typeof forceState === 'boolean' ? forceState : !state.powerOn;
  if (next === state.powerOn) return;
  state.powerOn = next;

  sound.playBreaker(next);
  document.body.classList.toggle('is-standby', !next);
  elBreaker.setAttribute('aria-pressed', String(next));
  elBreakerStatus.textContent = next ? 'ONLINE' : 'STBY';
  elScopeTag.textContent = next ? (state.audioAmbient ? 'OSC · AUDIO' : 'OSC · LIVE') : 'OSC · OFF';
}

function triggerPulse() {
  if (!state.powerOn) return;
  state.pulseWave = 0.001;
  state.pulseActive = true;
  sound.playShockwave();
  elPulseBtn.classList.add('is-firing');
  setTimeout(() => elPulseBtn.classList.remove('is-firing'), 190);
}

function bindToggleSwitch(btnId, unitId, stateKey, onAfter) {
  const btn = document.getElementById(btnId);
  const unit = document.getElementById(unitId);

  const set = (val, silent = false) => {
    state[stateKey] = val;
    btn.setAttribute('aria-pressed', String(val));
    unit.classList.toggle('is-on', val);
    if (!silent) sound.playToggle(val);
    if (onAfter) onAfter(val);
  };

  btn.addEventListener('click', () => set(!state[stateKey]));
  return set;
}

const setBloom = bindToggleSwitch('sw-bloom', 'unit-bloom', 'bloom');
const setField = bindToggleSwitch('sw-field', 'unit-field', 'field');
const setSpectral = bindToggleSwitch('sw-spectral', 'unit-spectral', 'spectral', (val) => {
  elScopeTag.textContent = val ? 'OSC · SPEC' : state.audioAmbient ? 'OSC · AUDIO' : 'OSC · LIVE';
});
const setFreeze = bindToggleSwitch('sw-freeze', 'unit-freeze', 'freeze');
const setOrbit = bindToggleSwitch('sw-orbit', 'unit-orbit', 'autoOrbit');
const setAudio = bindToggleSwitch('sw-audio', 'unit-audio', 'audioAmbient', (val) => {
  sound.setAmbient(val);
  if (state.powerOn) {
    elScopeTag.textContent = val ? 'OSC · AUDIO' : state.spectral ? 'OSC · SPEC' : 'OSC · LIVE';
  }
});

// Master Power Breaker
elBreaker.addEventListener('click', () => togglePower());

// Specimen Key Bank
document.querySelectorAll('.specimen-key').forEach((btn) => {
  btn.addEventListener('click', () => selectWorld(Number(btn.dataset.world)));
});

// Shockwave PULSE button
elPulseBtn.addEventListener('click', () => triggerPulse());

// Precision Rotary Knobs
new RotaryKnob(document.getElementById('knob-time'), {
  min: -2.0,
  max: 3.0,
  value: 1.0,
  detents: 25,
  format: (v) => `${v >= 0 ? '' : '−'}${Math.abs(v).toFixed(2)}×`,
  onChange: (v) => {
    state.timeScale = v;
  },
  onDetent: () => sound.playDetent(),
});

new RotaryKnob(document.getElementById('knob-energy'), {
  min: 0.0,
  max: 1.0,
  value: 0.55,
  detents: 20,
  format: (v) => `${Math.round(v * 100)}%`,
  onChange: (v) => {
    state.energy = v;
  },
  onDetent: () => sound.playDetent(),
});

new RotaryKnob(document.getElementById('knob-optics'), {
  min: 0.0,
  max: 1.0,
  value: 0.38,
  detents: 20,
  format: (v) => `${Math.round(v * 100)}%`,
  onChange: (v) => {
    state.chromatic = v;
  },
  onDetent: () => sound.playDetent(),
});

// Top Telemetry Utility Buttons
const btnQuality = document.getElementById('btn-quality');
btnQuality.addEventListener('click', () => {
  state.highQuality = !state.highQuality;
  btnQuality.textContent = state.highQuality ? 'HI-RES' : 'ECO';
  btnQuality.classList.toggle('is-active', state.highQuality);
  sound.playToggle(state.highQuality);
  handleResize();
});

document.getElementById('btn-reset').addEventListener('click', () => {
  const def = WORLDS[state.world].defaultCam;
  state.targetYaw = def.yaw;
  state.targetPitch = def.pitch;
  state.targetDist = def.dist;
  sound.playToggle(true);
});

function setHudHidden(hidden) {
  state.hudHidden = hidden;
  document.body.classList.toggle('hud-hidden', hidden);
  if (hidden) elSpecsPopover.classList.remove('is-open');
}

document.getElementById('btn-hud').addEventListener('click', () => {
  sound.playToggle(!state.hudHidden);
  setHudHidden(!state.hudHidden);
});

document.getElementById('btn-hud-restore').addEventListener('click', () => {
  sound.playToggle(true);
  setHudHidden(false);
});

const btnSpecs = document.getElementById('btn-specs');
btnSpecs.addEventListener('click', (e) => {
  e.stopPropagation();
  const open = elSpecsPopover.classList.toggle('is-open');
  elSpecsPopover.setAttribute('aria-hidden', String(!open));
  btnSpecs.classList.toggle('is-active', open);
  sound.playToggle(open);
});

window.addEventListener('click', (e) => {
  if (
    elSpecsPopover.classList.contains('is-open') &&
    !elSpecsPopover.contains(e.target) &&
    e.target !== btnSpecs
  ) {
    elSpecsPopover.classList.remove('is-open');
    elSpecsPopover.setAttribute('aria-hidden', 'true');
    btnSpecs.classList.remove('is-active');
  }
});

// ============================================================
// Viewport Pointer / Touch Orbit, Zoom & 3D Cursor Field
// ============================================================

let isDragging = false;
let lastPtrX = 0;
let lastPtrY = 0;
let hasInteracted = false;

glCanvas.addEventListener('pointerdown', (e) => {
  isDragging = true;
  lastPtrX = e.clientX;
  lastPtrY = e.clientY;
  glCanvas.setPointerCapture(e.pointerId);
  if (!hasInteracted) {
    hasInteracted = true;
    elGestureHint.style.opacity = '0.28';
  }
});

let cursorIdleTimer = null;

window.addEventListener('pointermove', (e) => {
  // Update normalized cursor attractor coordinates (WebGL bottom-left Y)
  state.targetCursorX = Math.max(0, Math.min(1, e.clientX / Math.max(window.innerWidth, 1)));
  state.targetCursorY = Math.max(0, Math.min(1, 1.0 - e.clientY / Math.max(window.innerHeight, 1)));

  // Only show subtle cursor gravity halo when actively moving pointer over canvas
  state.cursorActive = e.target === glCanvas;
  clearTimeout(cursorIdleTimer);
  cursorIdleTimer = setTimeout(() => {
    state.cursorActive = false;
  }, 1100);

  if (!isDragging) return;
  const dx = e.clientX - lastPtrX;
  const dy = e.clientY - lastPtrY;
  lastPtrX = e.clientX;
  lastPtrY = e.clientY;

  state.targetYaw -= dx * 0.0065;
  state.targetPitch = Math.max(-1.25, Math.min(1.25, state.targetPitch + dy * 0.006));
});

const endCanvasDrag = (e) => {
  if (!isDragging) return;
  isDragging = false;
  if (glCanvas.hasPointerCapture(e.pointerId)) {
    glCanvas.releasePointerCapture(e.pointerId);
  }
};
glCanvas.addEventListener('pointerup', endCanvasDrag);
glCanvas.addEventListener('pointercancel', endCanvasDrag);

glCanvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const factor = 1 + Math.sign(e.deltaY) * 0.08;
    const minDist = state.world === 0 ? 5.2 : 3.6;
    const maxDist = state.world === 0 ? 22.0 : 15.0;
    state.targetDist = Math.max(minDist, Math.min(maxDist, state.targetDist * factor));
  },
  { passive: false }
);

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const key = e.key.toLowerCase();
  if (key === '1') selectWorld(0);
  else if (key === '2') selectWorld(1);
  else if (key === '3') selectWorld(2);
  else if (key === '4') selectWorld(3);
  else if (e.code === 'Space') {
    e.preventDefault();
    triggerPulse();
  } else if (key === 'p') {
    togglePower();
  } else if (key === 'f') {
    setFreeze(!state.freeze);
  } else if (key === 's') {
    setSpectral(!state.spectral);
  } else if (key === 'm') {
    setAudio(!state.audioAmbient);
  } else if (key === 'b') {
    setBloom(!state.bloom);
  } else if (key === 'g') {
    setField(!state.field);
  } else if (key === 'o') {
    setOrbit(!state.autoOrbit);
  } else if (key === 'h') {
    sound.playToggle(!state.hudHidden);
    setHudHidden(!state.hudHidden);
  } else if (key === 'r') {
    const def = WORLDS[state.world].defaultCam;
    state.targetYaw = def.yaw;
    state.targetPitch = def.pitch;
    state.targetDist = def.dist;
    sound.playToggle(true);
  }
});

// ============================================================
// Main Animation & Render Loop
// ============================================================

let lastTs = performance.now();
let fpsAccum = 0;
let fpsFrames = 0;

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function frame(now) {
  const dt = Math.min((now - lastTs) * 0.001, 0.05);
  lastTs = now;

  // FPS telemetry update every 350ms
  fpsAccum += dt;
  fpsFrames++;
  if (fpsAccum >= 0.35) {
    const fps = Math.round(fpsFrames / fpsAccum);
    elStatFps.textContent = String(fps);
    fpsAccum = 0;
    fpsFrames = 0;
  }

  state.realTime += dt;
  if (!state.freeze && state.power > 0.05) {
    state.simTime += dt * state.timeScale;
  }

  // Smooth CRT Master Power Ignition / Collapse Curve
  const targetPower = state.powerOn ? 1.0 : 0.0;
  const powerSpeed = state.powerOn ? 5.2 : 6.8;
  state.power = damp(state.power, targetPower, powerSpeed, dt);
  if (Math.abs(state.power - targetPower) < 0.0015) state.power = targetPower;

  // Smooth optical toggles
  state.bloomSmooth = damp(state.bloomSmooth, state.bloom ? 1.0 : 0.0, 9.0, dt);
  state.fieldSmooth = damp(state.fieldSmooth, state.field ? 1.0 : 0.0, 8.0, dt);
  state.spectralSmooth = damp(state.spectralSmooth, state.spectral ? 1.0 : 0.0, 8.5, dt);

  // Smooth exposure target per world + slight boost from Optics dial
  const targetExposure = WORLDS[state.world].exposure * (0.88 + state.chromatic * 0.32);
  state.exposure = damp(state.exposure, targetExposure, 5.0, dt);

  // Auto-orbit gently when enabled & not dragging
  if (state.autoOrbit && !isDragging && state.power > 0.25) {
    const orbitSpeed = state.freeze ? 0.14 : 0.14 * (0.4 + 0.6 * Math.abs(state.timeScale));
    state.targetYaw += dt * orbitSpeed;
  }

  // Inertial camera smoothing
  state.camYaw = damp(state.camYaw, state.targetYaw, 8.5, dt);
  state.camPitch = damp(state.camPitch, state.targetPitch, 8.5, dt);
  state.camDist = damp(state.camDist, state.targetDist, 7.5, dt);

  // Smooth cursor gravity attractor
  state.cursorX = damp(state.cursorX, state.targetCursorX, 10.0, dt);
  state.cursorY = damp(state.cursorY, state.targetCursorY, 10.0, dt);
  state.cursorActiveSmooth = damp(state.cursorActiveSmooth, state.cursorActive ? 1.0 : 0.0, 5.5, dt);

  // Shockwave pulse progression
  if (state.pulseActive) {
    state.pulseWave += dt * 0.92;
    if (state.pulseWave >= 1.0) {
      state.pulseWave = 0.0;
      state.pulseActive = false;
    }
  }

  // World electromagnetic relay transition
  if (state.transition > 0.0) {
    const prevT = state.transition;
    state.transition += dt * 3.8;
    if (prevT < 0.45 && state.transition >= 0.45 && state.pendingWorld !== null) {
      state.worldPrev = state.world;
      state.world = state.pendingWorld;
      state.pendingWorld = null;
    }
    if (state.transition >= 1.0) {
      state.transition = 0.0;
    }
  }

  // Modulate ambient synthesizer filter dynamically
  sound.modulateDrone(state.energy, state.timeScale, state.spectralSmooth);

  // Render Multi-Pass WebGL2 GPU Pipeline
  renderer.render(state);

  // Render Live Phosphor Oscilloscope
  scope.render(state, sound.getWaveformSamples());

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
