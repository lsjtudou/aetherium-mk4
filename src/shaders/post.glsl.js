// Full-screen triangle vertex shader (no vertex buffer needed in WebGL2)
export const FULLSCREEN_VERT = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  // Single oversized triangle covering [-1, 1] clip space
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

// HDR bright-pass threshold + 4-tap box downsample
export const BLOOM_EXTRACT_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uKnee;

vec3 prefilter(vec3 c) {
  float br = max(c.r, max(c.g, c.b));
  float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  rq = (rq * rq) / (4.0 * uKnee + 1e-5);
  float weight = max(rq, br - uThreshold) / max(br, 1e-5);
  return c * weight;
}

void main() {
  vec2 d = uTexelSize * 0.5;
  vec3 s0 = texture(uScene, vUv + vec2(-d.x, -d.y)).rgb;
  vec3 s1 = texture(uScene, vUv + vec2( d.x, -d.y)).rgb;
  vec3 s2 = texture(uScene, vUv + vec2(-d.x,  d.y)).rgb;
  vec3 s3 = texture(uScene, vUv + vec2( d.x,  d.y)).rgb;

  vec3 col = (prefilter(s0) + prefilter(s1) + prefilter(s2) + prefilter(s3)) * 0.25;
  // Soft clamp fireflies
  col = min(col, vec3(8.0));
  fragColor = vec4(col, 1.0);
}
`;

// 9-tap separable Gaussian blur pass
export const BLUR_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uDirection; // texelSize * axis * spread

void main() {
  vec3 col = texture(uTex, vUv).rgb * 0.2270270270;
  col += texture(uTex, vUv + uDirection * 1.3846153846).rgb * 0.3162162162;
  col += texture(uTex, vUv - uDirection * 1.3846153846).rgb * 0.3162162162;
  col += texture(uTex, vUv + uDirection * 3.2307692308).rgb * 0.0702702703;
  col += texture(uTex, vUv - uDirection * 3.2307692308).rgb * 0.0702702703;
  fragColor = vec4(col, 1.0);
}
`;

// Final composite: dual-scale HDR bloom, radial chromatic aberration,
// gravitational shockwave distortion, ACES filmic tone mapping, CRT power collapse
export const COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uBloomTight;
uniform sampler2D uBloomWide;
uniform vec2 uResolution;
uniform float uTime;
uniform float uBloomEnabled;
uniform float uChromatic;
uniform float uExposure;
uniform float uPower;        // 1.0 = fully on, 0.0 = off (CRT collapse curve)
uniform float uPulseWave;    // 0..1 expanding shockwave
uniform float uTransition;   // 0..1 world switch flash/glitch pulse
uniform float uSpectral;     // 0..1 spectral diagnostic mode
uniform vec2 uCursor;        // normalized cursor 0..1
uniform float uFieldEnabled; // 0..1 cursor gravity field active

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// ACES Filmic Tone Mapping (Stephen Hill / Krzysztof Narkowicz fitted curve)
vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 centered = (uv - 0.5) * aspect;
  float distCenter = length(centered);

  // --- CRT / Oscilloscope Master Power Collapse Animation ---
  // uPower goes 1.0 -> 0.0:
  //   1.0 -> 0.42: vertical squeeze into luminous horizontal line
  //   0.42 -> 0.12: horizontal squeeze into intense phosphor dot
  //   0.12 -> 0.0: phosphor dot afterglow fade
  float pwr = clamp(uPower, 0.0, 1.0);
  float vScale = smoothstep(0.32, 0.96, pwr);
  float hScale = smoothstep(0.08, 0.48, pwr);
  float phosphorGlow = 0.0;

  if (pwr < 0.999) {
    vec2 pUv = uv - 0.5;
    float safeV = max(vScale, 0.0025);
    float safeH = max(hScale, 0.004);
    pUv.y /= safeV;
    pUv.x /= safeH;

    // Bright collapsing beam energy
    float lineMask = exp(-abs(uv.y - 0.5) * mix(220.0, 22.0, vScale)) * smoothstep(0.02, 0.35, pwr) * (1.0 - smoothstep(0.65, 0.98, pwr));
    float hMask = smoothstep(0.52 * hScale + 0.015, 0.48 * hScale, abs(uv.x - 0.5));
    float dotMask = exp(-length((uv - 0.5) * aspect) * 42.0) * smoothstep(0.0, 0.16, pwr) * (1.0 - smoothstep(0.28, 0.55, pwr));
    phosphorGlow = lineMask * hMask * 1.9 + dotMask * 2.8;

    uv = pUv + 0.5;
  }

  float inBounds = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);

  // --- Shockwave Screen-Space Gravitational Ripple ---
  vec2 waveOffset = vec2(0.0);
  float waveRingVis = 0.0;
  if (uPulseWave > 0.001 && uPulseWave < 0.999) {
    float radius = uPulseWave * 1.25;
    float diff = distCenter - radius;
    float envelope = exp(-diff * diff * 95.0) * (1.0 - uPulseWave);
    vec2 dir = distCenter > 1e-4 ? centered / distCenter : vec2(0.0);
    waveOffset = -dir * sin(diff * 46.0) * envelope * 0.024 / aspect;
    waveRingVis = envelope * 0.35;
  }

  // --- World Switch Electromagnetic Transition Shimmer ---
  float transStrength = sin(clamp(uTransition, 0.0, 1.0) * 3.14159265);
  vec2 transOffset = vec2(0.0);
  if (transStrength > 0.001) {
    float scanJitter = (hash12(vec2(floor(uv.y * 90.0), floor(uTime * 60.0))) - 0.5);
    transOffset.x = scanJitter * transStrength * 0.018;
  }

  vec2 sampleUv = clamp(uv + waveOffset + transOffset, 0.001, 0.999);

  // --- Radial Chromatic Aberration ---
  vec2 caDir = (sampleUv - 0.5);
  float caMag = (uChromatic * 0.0085 + transStrength * 0.014 + waveRingVis * 0.015) * (0.35 + dot(caDir, caDir) * 1.8);
  vec2 caVec = caDir * caMag;

  vec3 sceneCol;
  sceneCol.r = texture(uScene, clamp(sampleUv + caVec, 0.001, 0.999)).r;
  sceneCol.g = texture(uScene, sampleUv).g;
  sceneCol.b = texture(uScene, clamp(sampleUv - caVec, 0.001, 0.999)).b;

  // --- Multi-Scale Dual HDR Bloom ---
  if (uBloomEnabled > 0.001) {
    vec3 bloomTight = texture(uBloomTight, sampleUv).rgb;
    vec3 bloomWide  = texture(uBloomWide, sampleUv).rgb;
    // Crisp tight glow + controlled cinematic wide halation (keeps deep blacks rich)
    vec3 bloom = bloomTight * 0.36 + bloomWide * vec3(0.24, 0.21, 0.27);
    sceneCol += bloom * uBloomEnabled * (0.85 + waveRingVis * 1.4);
  }

  // Subtle shockwave optical glint
  sceneCol += vec3(0.42, 0.85, 1.0) * waveRingVis * 0.55;
  // Transition electromagnetic flash
  sceneCol += vec3(0.6, 0.85, 1.0) * pow(transStrength, 2.0) * 0.25;

  // Apply exposure & CRT mask
  sceneCol *= uExposure * inBounds;

  // When powering down, squeeze brightness intensifies into white-hot phosphor
  float powerSurge = 1.0 + (1.0 - smoothstep(0.42, 0.95, pwr)) * 1.4 * step(0.18, pwr);
  sceneCol *= powerSurge;

  // Add CRT collapsing beam / dot
  sceneCol += vec3(0.75, 0.92, 1.0) * phosphorGlow;

  // --- ACES Filmic Tone Mapping & Gamma ---
  vec3 color = acesFilm(sceneCol);

  // Subtle CRT / spectral scanline overlay
  float scanPhase = sin(vUv.y * uResolution.y * 1.5);
  float scanStrength = mix(0.012, 0.055, uSpectral) + (1.0 - pwr) * 0.06;
  color *= 1.0 - scanStrength * (0.5 + 0.5 * scanPhase);

  // Optical lens vignette
  float vig = 1.0 - dot(centered * 0.58, centered * 0.58);
  color *= smoothstep(0.12, 1.0, vig);

  // Ultra-subtle film grain (prevents 8-bit dark banding)
  float grain = (hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5) * 0.016;
  color += grain * smoothstep(0.02, 0.25, pwr);

  // Subtle standby glass reflection when powered OFF
  if (pwr < 0.08) {
    float glassSheen = smoothstep(0.85, 0.0, length((vUv - vec2(0.5, 0.35)) * aspect)) * 0.032;
    float gridX = smoothstep(0.985, 1.0, cos(vUv.x * 48.0 * 3.14159));
    float gridY = smoothstep(0.985, 1.0, cos(vUv.y * 28.0 * 3.14159));
    vec3 standby = vec3(0.015, 0.02, 0.028) + vec3(0.02, 0.04, 0.05) * (gridX + gridY) * 0.18 + vec3(glassSheen);
    color = mix(standby, color, smoothstep(0.0, 0.08, pwr));
  }

  // Subtle gravity attractor halo near cursor when FIELD is enabled and powered ON
  if (uFieldEnabled > 0.01 && pwr > 0.5) {
    vec2 cDiff = (vUv - uCursor) * aspect;
    float cDist = length(cDiff);
    float ring = exp(-pow((cDist - 0.022) * 180.0, 2.0)) * 0.18 * uFieldEnabled * pwr;
    color += vec3(0.35, 0.85, 1.0) * ring;
  }

  // Gamma correction (sRGB approx)
  color = pow(max(color, 0.0), vec3(1.0 / 2.2));

  fragColor = vec4(color, 1.0);
}
`;
