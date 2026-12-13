# AETHERIUM // MK-IV

**Zero-dependency WebGL2 multi-pass GPU raymarching observatory & tactile hardware switchboard console.**

## Highlights

- **Pure WebGL2 Multi-Pass HDR16F Pipeline** — Custom GLSL ES 3.00 raymarching engine, dual-scale separable Gaussian HDR bloom, radial chromatic aberration, gravitational shockwave distortion, CRT power-collapse animation, and ACES Filmic tone mapping.
- **4 Interactive Real-Time GPU Worlds**:
  1. **01 · KERR SINGULARITY** — Schwarzschild null-geodesic ray bending, Keplerian differential swirling accretion disk, relativistic Doppler beaming, grazing photon sphere rings, and Einstein-lensed starfield.
  2. **02 · HYPER-PRISMA** — Three-wavelength RGB Snell chromatic dispersion crystal with internal caustics and brushed titanium astrolabe gimbal rings.
  3. **03 · FERROFLUID CORE** — Interactive liquid-metal Rosensweig magnetic spikes and fusing chrome droplets with physical thin-film iridescence responding to 3D cursor attraction.
  4. **04 · QUANTUM AETHER** — Volumetric emission-absorption 3D gyroid aurora nebula with Beer-Lambert scattering and shockwave ionization waves.
- **Tactile Hardware Control Deck**:
  - Guarded metallic Master Power Breaker (`P`) with CRT cathode-ray power-off collapse & ignition
  - 4-key mechanical specimen selector (`1`–`4`)
  - 6 physical toggle switches (`BLOOM`, `FIELD`, `SPECTR` SDF/thermal diagnostic view `S`, `FREEZE` bullet-time `F`, `ORBIT`, `AUDIO` `M`)
  - Illuminated `PULSE` shockwave trigger (`Space`), 3 interactive rotary potentiometers (`TIME`, `ENERGY`, `OPTICS`), and a live high-DPI Canvas 2D phosphor oscilloscope
- **100% Procedural Web Audio Engine** — Synthesized mechanical toggle clicks, heavy relay breaker clunk, shockwave sub-bass boom, and per-world generative harmonic stereo ambient drones (zero audio assets required).

## Controls

| Action | Shortcut / Gesture |
| --- | --- |
| Orbit 3D Camera | Drag viewport |
| Zoom Camera | Scroll wheel |
| 3D Gravity / Magnetic Field | Move cursor |
| Switch Specimen (1–4) | `1` `2` `3` `4` |
| Fire Shockwave Pulse | `Space` |
| Master Power Breaker | `P` |
| Bullet-Time Freeze | `F` |
| Spectral Diagnostic View | `S` |
| Toggle Ambient Synth | `M` |
| Hide / Show Console (Cinema Mode) | `H` |
| Reset Camera | `R` |

## Local Development

Any static HTTP server works directly with zero build step:

```bash
python3 -m http.server 8765
```
