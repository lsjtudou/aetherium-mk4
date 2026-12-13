export const RAYMARCH_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform int uWorld;
uniform int uWorldPrev;
uniform float uWorldBlend;
uniform float uCamYaw;
uniform float uCamPitch;
uniform float uCamDist;
uniform vec2 uCursor;
uniform float uFieldEnabled;
uniform float uEnergy;
uniform float uChromatic;
uniform float uSpectral;
uniform float uPulseWave;
uniform float uQuality;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

// ============================================================
// Math, Hashing & Noise Primitives
// ============================================================

mat2 rot2(float a) {
  float s = sin(a), c = cos(a);
  return mat2(c, -s, s, c);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p = p * 2.03 + vec3(17.1, 31.7, 11.3);
    a *= 0.5;
  }
  return v;
}

float gyroid(vec3 p) {
  return dot(sin(p), cos(p.yzx));
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / max(k, 1e-5);
  return min(a, b) - h * h * k * 0.25;
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

// Scientific plasma/inferno false-color ramp for Spectral Diagnostic Mode
vec3 spectralPalette(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.015, 0.025, 0.09);
  vec3 c1 = vec3(0.18, 0.05, 0.52);
  vec3 c2 = vec3(0.82, 0.14, 0.44);
  vec3 c3 = vec3(1.00, 0.56, 0.08);
  vec3 c4 = vec3(0.84, 1.00, 0.96);
  if (t < 0.25) return mix(c0, c1, t * 4.0);
  if (t < 0.52) return mix(c1, c2, (t - 0.25) / 0.27);
  if (t < 0.78) return mix(c2, c3, (t - 0.52) / 0.26);
  return mix(c3, c4, (t - 0.78) / 0.22);
}

// Physical thin-film interference approximation
vec3 thinFilmIridescence(float cosTheta, float filmThickness) {
  float opd = filmThickness * sqrt(max(1.0 - 0.38 * (1.0 - cosTheta * cosTheta), 0.1));
  vec3 phase = TAU * opd * vec3(1.0, 1.19, 1.41) + vec3(0.2, 1.1, 2.3);
  return 0.5 + 0.5 * cos(phase);
}

// ============================================================
// Procedural Deep Space & Architectural Studio Environments
// ============================================================

vec3 sampleStarfield(vec3 dir) {
  vec3 d = normalize(dir);
  vec3 col = vec3(0.004, 0.006, 0.012);

  // Subtle galactic dust band
  float galLat = abs(dot(d, normalize(vec3(0.28, 0.88, -0.38))));
  float band = exp(-galLat * 4.4);
  float dust = fbm3(d * 3.8 + vec3(1.3, 0.7, 2.1));
  float dust2 = fbm3(d * 7.2 - vec3(2.4, 1.2, 0.9));
  col += band * vec3(0.048, 0.072, 0.145) * smoothstep(0.32, 0.85, dust);
  col += band * vec3(0.11, 0.045, 0.025) * smoothstep(0.48, 0.92, dust2) * 0.48;

  // Dual-layer procedural pinpoint stars (cube-cell projected, zero polar seam)
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 92.0 : 170.0;
    vec3 p = d * scale;
    vec3 cell = floor(p);
    vec3 f = fract(p) - 0.5;
    float h = hash13(cell + float(layer) * 97.3);
    if (h > 0.968) {
      vec3 jitter = vec3(
        hash13(cell + 13.1),
        hash13(cell + 47.7),
        hash13(cell + 89.2)
      ) - 0.5;
      float dist = length(f - jitter * 0.52);
      float size = mix(0.085, 0.18, hash13(cell + 5.4));
      float star = smoothstep(size, 0.0, dist);
      star = star * star * (layer == 0 ? 2.2 : 1.0);
      float temp = hash13(cell + 21.9);
      vec3 starCol = mix(
        vec3(0.66, 0.84, 1.0),
        mix(vec3(1.0, 0.96, 0.90), vec3(1.0, 0.68, 0.42), smoothstep(0.5, 1.0, temp)),
        smoothstep(0.0, 0.6, temp)
      );
      float twinkle = 0.86 + 0.14 * sin(uTime * 2.4 + h * 120.0);
      col += starCol * star * twinkle;
    }
  }
  return col;
}

// High-contrast studio & cyber-observatory HDR environment
vec3 sampleStudioEnv(vec3 dir, vec3 accentPos) {
  vec3 d = normalize(dir);
  float up = d.y * 0.5 + 0.5;
  vec3 col = mix(vec3(0.008, 0.012, 0.022), vec3(0.028, 0.046, 0.092), smoothstep(0.15, 0.95, up));

  // Crisp overhead architectural light strip (cool cyan-white)
  float strip1 = smoothstep(0.86, 0.994, dot(d, normalize(vec3(0.45, 0.80, 0.38))));
  col += vec3(1.35, 1.72, 2.15) * pow(strip1, 2.2);

  // Sculpted side softbox bar (warm amber-gold)
  float strip2 = smoothstep(0.84, 0.99, dot(d, normalize(vec3(-0.82, 0.25, -0.52))));
  col += vec3(1.95, 0.92, 0.34) * pow(strip2, 2.4);

  // Electric cobalt-violet horizon rim slit
  float slit = exp(-pow(abs(d.y - 0.06) * 16.0, 2.0)) * smoothstep(0.25, 0.95, -d.z);
  col += vec3(0.26, 0.52, 1.35) * slit * 0.85;

  // Dynamic cursor-attracted key orb light
  vec3 keyDir = normalize(accentPos);
  float keyGlow = smoothstep(0.88, 0.998, dot(d, keyDir));
  col += vec3(0.45, 1.55, 2.15) * pow(keyGlow, 2.6) * (0.35 + 0.7 * uFieldEnabled);

  // Subtle architectural floor reflection grid
  if (d.y < -0.06) {
    vec2 floorP = d.xz / max(-d.y, 0.08);
    float fade = exp(-length(floorP) * 0.32);
    vec2 g = abs(fract(floorP * 0.85 - 0.5) - 0.5) / 0.032;
    float grid = 1.0 - min(min(g.x, g.y), 1.0);
    col += vec3(0.05, 0.14, 0.24) * grid * fade * 0.38;
  }

  return col;
}

// ============================================================
// WORLD 0: SINGULARITY — Relativistic Geodesic Black Hole
// ============================================================

vec3 blackbodyColor(float temp) {
  // Physically inspired high-contrast blackbody accretion palette
  vec3 c0 = vec3(0.24, 0.018, 0.004);
  vec3 c1 = vec3(0.95, 0.16, 0.018);
  vec3 c2 = vec3(1.55, 0.62, 0.12);
  vec3 c3 = vec3(1.85, 1.48, 1.05);
  vec3 c4 = vec3(1.15, 1.65, 2.45);

  if (temp < 0.35) return mix(c0, c1, temp / 0.35);
  if (temp < 0.82) return mix(c1, c2, (temp - 0.35) / 0.47);
  if (temp < 1.38) return mix(c2, c3, (temp - 0.82) / 0.56);
  return mix(c3, c4, clamp((temp - 1.38) / 0.85, 0.0, 1.0));
}

vec3 renderSingularity(vec3 ro, vec3 rd, vec3 cursorWorld) {
  vec3 p = ro;
  vec3 v = normalize(rd);

  // Exact Schwarzschild null geodesic curvature: d2p/dl2 = -1.5 * rs * h^2 * p / r^5
  float rs = 1.0;
  vec3 hVec = cross(p, v);
  float h2 = dot(hVec, hVec);

  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  bool captured = false;
  float minR = 100.0;
  float photonAccum = 0.0;

  float jitter = ign(gl_FragCoord.xy);
  p += v * jitter * 0.05;

  int maxSteps = uQuality > 0.8 ? 148 : 104;
  float spinRate = 1.15 + uEnergy * 0.85;
  float diskInner = 1.56;
  float diskOuter = 5.65 + uEnergy * 0.75;

  float waveR = 1.35 + uPulseWave * 6.5;
  float waveActive = smoothstep(0.0, 0.05, uPulseWave) * (1.0 - smoothstep(0.85, 1.0, uPulseWave));

  for (int i = 0; i < 152; i++) {
    if (i >= maxSteps) break;

    float r = length(p);
    minR = min(minR, r);

    // Event Horizon capture -> pure void black shadow
    if (r < rs * 1.01) {
      captured = true;
      break;
    }

    if (r > 24.0 && dot(p, v) > 0.0) {
      break;
    }

    // Tighter adaptive step near photon sphere and equatorial accretion plane
    float diskProximity = clamp(abs(p.y) / 0.55, 0.16, 1.0);
    float dt = clamp(0.062 * r * diskProximity, 0.028, 0.44);

    // Exact Schwarzschild geodesic acceleration
    float r5 = max(r * r * r * r * r, 0.001);
    vec3 acc = -1.5 * rs * h2 * p / r5;

    // Interactive cursor microlensing dipole (smooth spacetime shimmer toward cursor)
    if (uFieldEnabled > 0.01) {
      vec3 toAttr = cursorWorld - p;
      float dAttr = length(toAttr) + 2.6;
      acc += (toAttr / (dAttr * dAttr * dAttr)) * 0.09 * uFieldEnabled * uEnergy;
    }

    v = normalize(v + acc * dt);
    p += v * dt;

    // --- Volumetric Swirling Accretion Disk (Zero polar seam!) ---
    float cylR = length(p.xz);
    float diskThick = 0.036 + 0.026 * smoothstep(diskInner, diskOuter, cylR) * (0.75 + 0.5 * uEnergy);
    if (cylR > diskInner * 0.9 && cylR < diskOuter && abs(p.y) < diskThick * 3.6) {
      float verticalProfile = exp(-pow(p.y / max(diskThick, 0.008), 2.0));
      float innerEdge = smoothstep(diskInner * 0.94, diskInner + 0.34, cylR);
      float outerEdge = 1.0 - smoothstep(diskOuter * 0.45, diskOuter, cylR);
      float radialEnv = innerEdge * outerEdge;

      if (radialEnv * verticalProfile > 0.004) {
        // Continuous 2D rotation swirl in XZ -> ZERO atan seam anywhere!
        float omega = spinRate / pow(max(cylR, 0.85), 1.22);
        float swirlAng = uTime * omega + 4.2 / sqrt(cylR);
        vec2 rotXZ = rot2(swirlAng) * p.xz;

        // Multi-scale fibrous Keplerian plasma streaks + dark dust lanes
        vec3 sampleP = vec3(rotXZ.x * 1.15, p.y * 7.5, rotXZ.y * 1.15);
        float n1 = fbm3(sampleP * 1.35 + vec3(0.0, uTime * 0.2, 0.0));
        float n2 = fbm3(sampleP * 2.95 - vec3(n1 * 1.45, 0.0, n1 * 1.15));
        // Concentric sheared orbital streaks
        float ringBands = 0.52 + 0.48 * sin(cylR * 11.5 - uTime * 1.8 + n1 * 5.2);
        float streaks = pow(clamp(smoothstep(0.16, 0.88, n1 * 0.52 + n2 * 0.48) * ringBands, 0.0, 1.0), 1.45);

        float density = radialEnv * verticalProfile * (0.12 + 1.65 * streaks) * (0.75 + 0.55 * uEnergy);

        // Relativistic Doppler Beaming (approaching left limb hotter/brighter, receding warmer/darker)
        vec3 orbitDir = normalize(vec3(-p.z, 0.0, p.x));
        float beta = clamp(sqrt(0.46 / max(cylR - 0.65, 0.25)), 0.0, 0.65);
        float doppler = dot(orbitDir, -v) * beta;
        float beaming = pow(max(1.0 + doppler * 1.22, 0.22), 2.55);

        // High-contrast temperature gradient (blazing inner rim -> smoky crimson outer tail)
        float baseTemp = mix(1.32, 0.14, smoothstep(diskInner, diskOuter * 0.82, cylR));
        float temp = baseTemp * (0.65 + 0.58 * beaming) + streaks * 0.42;

        // Gravitational shockwave ring flare across disk
        float waveHit = exp(-pow((cylR - waveR) * 3.8, 2.0)) * waveActive;
        temp += waveHit * 1.35;

        vec3 emitCol = blackbodyColor(temp);
        emitCol += vec3(0.45, 1.25, 2.35) * waveHit * 1.8;

        float stepAlpha = density * dt * 1.95;
        accum += transmittance * emitCol * stepAlpha * (0.55 + 0.82 * beaming);
        transmittance *= exp(-density * dt * 1.35);

        if (transmittance < 0.012) break;
      }
    }

    // Authentic GRAZING Photon Sphere Ring:
    // Only fires when ray is nearly tangent to r = 1.5*rs (NEVER clouds the dark event horizon center!)
    float tangentFactor = pow(max(0.0, 1.0 - abs(dot(p / max(r, 1e-4), v))), 4.5);
    float ringBand = exp(-pow((r - 1.52) * 14.5, 2.0));
    photonAccum += transmittance * tangentFactor * ringBand * dt;

    // Expanding 3D spherical shockwave halo
    if (waveActive > 0.01) {
      float shell = exp(-pow((r - waveR) * 5.8, 2.0)) * waveActive;
      accum += transmittance * vec3(0.32, 0.85, 1.55) * shell * dt * 0.55;
    }
  }

  // Razor-sharp golden-white Einstein photon ring hugging the pitch-black shadow rim
  accum += mix(vec3(1.9, 1.05, 0.42), vec3(1.1, 1.55, 2.4), uEnergy * 0.35) * min(photonAccum * 0.82, 2.2);

  // Deflected background starfield (Einstein rings around black hole!)
  vec3 bg = vec3(0.0);
  if (!captured) {
    bg = sampleStarfield(v);
    float einsteinAura = exp(-max(minR - 1.52, 0.0) * 5.2) * 0.16;
    bg += vec3(0.42, 0.65, 1.05) * einsteinAura;
  }

  vec3 col = accum + transmittance * bg;

  // Spectral Diagnostic Mode: Exact geodesic ray deflection + Schwarzschild metric contours
  if (uSpectral > 0.001) {
    float deflect = acos(clamp(dot(normalize(rd), normalize(v)), -1.0, 1.0)) / PI;
    float contour = smoothstep(0.92, 0.985, abs(sin(minR * 10.5)));
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 spec = spectralPalette(clamp(deflect * 1.45 + lum * 0.34, 0.0, 1.0));
    spec += vec3(0.42, 0.95, 1.0) * contour * (captured ? 0.08 : 0.68);
    if (captured) {
      spec = vec3(0.012, 0.025, 0.055) + vec3(0.12, 0.45, 0.65) * smoothstep(0.97, 1.0, cos(vUv.x * 96.0)) * 0.25;
    }
    col = mix(col, spec * 1.1, uSpectral);
  }

  return col;
}

// ============================================================
// WORLD 1: PRISMA — Chromatic Dispersion Jewel Crystal & Astrolabe
// ============================================================

vec2 mapPrisma(vec3 p) {
  float t = uTime;

  // --- Sculpted Solid Jewel-Cut Polyhedral Crystal Core ---
  vec3 cp = p;
  cp.xz *= rot2(t * 0.26);
  cp.xy *= rot2(sin(t * 0.2) * 0.28 + 0.34);

  // Crisp faceted icosahedral / dodecahedral diamond cuts
  vec3 a = abs(cp);
  float oct = (a.x + a.y + a.z - 2.08) * 0.57735;
  float dodec1 = max(max(a.x * 0.8507 + a.y * 0.5257, a.y * 0.8507 + a.z * 0.5257), a.z * 0.8507 + a.x * 0.5257) - 1.42;
  float dodec2 = max(max(a.x * 0.5257 + a.y * 0.8507, a.y * 0.5257 + a.z * 0.8507), a.z * 0.5257 + a.x * 0.8507) - 1.46;
  float jewel = smax(smax(oct, dodec1, 0.05), dodec2, 0.05);

  // Subtle sculpted kinetic star-ridges modulated by Energy dial (solid jewel, no hollow holes)
  vec3 q = cp;
  q.xz *= rot2(0.7854 + t * 0.15);
  q.yz *= rot2(0.6155);
  vec3 aq = abs(q);
  float starCore = (aq.x + aq.y + aq.z - (1.88 + 0.28 * uEnergy)) * 0.57735;
  float ribs = smax(jewel, starCore - 0.18, 0.08);

  float shockRipple = 0.0;
  if (uPulseWave > 0.001 && uPulseWave < 0.999) {
    float waveD = length(cp) - (uPulseWave * 4.5);
    shockRipple = sin(waveD * 14.0) * exp(-waveD * waveD * 4.5) * 0.06 * (1.0 - uPulseWave);
  }
  float dCrystal = smin(jewel, ribs, 0.09) + shockRipple;

  // --- Precision Brushed-Titanium Observatory Astrolabe Gimbal Rings ---
  vec3 gp1 = p;
  gp1.xy *= rot2(0.55 + t * 0.32);
  gp1.yz *= rot2(0.42);
  vec2 t1 = vec2(length(gp1.xz) - 2.18, gp1.y);
  vec2 q1 = abs(t1) - vec2(0.055, 0.026);
  float ring1 = length(max(q1, 0.0)) + min(max(q1.x, q1.y), 0.0) - 0.01;

  vec3 gp2 = p;
  gp2.yz *= rot2(-0.58 - t * 0.22);
  gp2.xz *= rot2(t * 0.16);
  vec2 t2 = vec2(length(gp2.xy) - 2.62, gp2.z);
  vec2 q2 = abs(t2) - vec2(0.038, 0.020);
  float ring2 = length(max(q2, 0.0)) + min(max(q2.x, q2.y), 0.0) - 0.008;

  // 6 orbiting calibration nodes along outer gimbal ring
  float a2 = atan(gp2.y, gp2.x);
  float sector = round(a2 / (TAU / 6.0)) * (TAU / 6.0);
  vec3 nodeP = gp2;
  nodeP.xy *= rot2(-sector);
  nodeP.x -= 2.62;
  float nodes = length(nodeP) - 0.085;

  float dGimbal = min(ring1, min(ring2, nodes));
  return dCrystal < dGimbal ? vec2(dCrystal, 1.0) : vec2(dGimbal, 2.0);
}

vec3 calcPrismaNormal(vec3 p) {
  const vec2 e = vec2(0.0016, -0.0016);
  return normalize(
    e.xyy * mapPrisma(p + e.xyy).x +
    e.yyx * mapPrisma(p + e.yyx).x +
    e.yxy * mapPrisma(p + e.yxy).x +
    e.xxx * mapPrisma(p + e.xxx).x
  );
}

vec3 renderPrisma(vec3 ro, vec3 rd, vec3 cursorWorld) {
  vec3 envBg = sampleStudioEnv(rd, cursorWorld) * 0.36 + sampleStarfield(rd) * 0.65;

  float t = 0.0;
  float hitMat = 0.0;
  float minGlowDist = 100.0;
  int stepsUsed = 0;
  int maxSteps = uQuality > 0.8 ? 96 : 68;

  for (int i = 0; i < 100; i++) {
    if (i >= maxSteps) break;
    stepsUsed = i;
    vec3 p = ro + rd * t;
    vec2 res = mapPrisma(p);
    minGlowDist = min(minGlowDist, max(res.x, 0.0));
    if (res.x < 0.0014) {
      hitMat = res.y;
      break;
    }
    t += res.x * 0.85;
    if (t > 24.0) break;
  }

  vec3 col = envBg;
  col += vec3(0.12, 0.38, 0.76) * exp(-minGlowDist * 5.2) * 0.18 * (0.65 + 0.5 * uEnergy);

  if (hitMat > 0.5) {
    vec3 p = ro + rd * t;
    vec3 n = calcPrismaNormal(p);
    vec3 viewDir = -rd;
    float ndotv = clamp(dot(n, viewDir), 0.0, 1.0);

    if (hitMat < 1.5) {
      // --- MATERIAL 1: Refractive Chromatic Dispersion Crystal ---
      float fresnel = 0.08 + 0.92 * pow(1.0 - ndotv, 4.2);
      vec3 reflDir = reflect(rd, n);
      vec3 reflCol = sampleStudioEnv(reflDir, cursorWorld) * 0.95;

      // True 3-wavelength Snell chromatic dispersion (with Total Internal Reflection fallback!)
      float disp = 0.07 + uChromatic * 0.12;
      float iorG = 1.48;
      vec3 refrR = refract(rd, n, 1.0 / (iorG - disp));
      vec3 refrG = refract(rd, n, 1.0 / iorG);
      vec3 refrB = refract(rd, n, 1.0 / (iorG + disp));
      if (dot(refrR, refrR) < 0.01) refrR = reflDir;
      if (dot(refrG, refrG) < 0.01) refrG = reflDir;
      if (dot(refrB, refrB) < 0.01) refrB = reflDir;

      vec3 pIn = p - n * 0.05;
      vec3 envR = sampleStudioEnv(normalize(refrR + 0.38 * sin((pIn + refrR * 1.65) * 2.4)), cursorWorld);
      vec3 envG = sampleStudioEnv(normalize(refrG + 0.38 * sin((pIn + refrG * 1.65) * 2.4)), cursorWorld);
      vec3 envB = sampleStudioEnv(normalize(refrB + 0.38 * sin((pIn + refrB * 1.65) * 2.4)), cursorWorld);
      vec3 refrCol = vec3(envR.r, envG.g, envB.b) * 1.05;

      // Richly saturated crystal heart & internal optical caustics (clamp gyroid [-1.5,1.5] so pow never produces NaN!)
      float coreDist = length(cross(p, refrG));
      float coreGlow = exp(-coreDist * 3.1) * (0.85 + 0.65 * uEnergy);
      float caustics = pow(clamp(0.5 + 0.33 * gyroid(p * 4.2 + uTime * 0.65), 0.0, 1.0), 3.0);
      vec3 innerHeart = mix(vec3(0.08, 0.72, 1.25), vec3(1.18, 0.25, 1.05), 0.5 + 0.5 * sin(uTime * 0.6 + length(p) * 2.8));
      refrCol += innerHeart * coreGlow * 0.72;
      refrCol += thinFilmIridescence(ndotv, 1.65 + caustics * 0.95) * caustics * 0.62;

      // Deep sapphire crystal absorption tint
      refrCol *= mix(vec3(0.58, 0.82, 1.08), vec3(1.0), 0.35 + 0.45 * coreGlow);

      // Sharp diamond specular sparkles
      vec3 l1 = normalize(vec3(0.55, 0.82, 0.45));
      vec3 l2 = normalize(cursorWorld - p);
      float spec1 = pow(max(dot(reflect(-l1, n), viewDir), 0.0), 110.0);
      float spec2 = pow(max(dot(reflect(-l2, n), viewDir), 0.0), 72.0) * (0.35 + 0.75 * uFieldEnabled);

      col = mix(refrCol, reflCol, fresnel);
      col += vec3(1.35, 1.65, 2.0) * spec1 * 1.1;
      col += vec3(0.45, 1.35, 2.0) * spec2 * 0.85;
      col += thinFilmIridescence(ndotv, 2.35) * pow(1.0 - ndotv, 2.8) * 0.48;
    } else {
      // --- MATERIAL 2: Brushed Dark Titanium & Gold-Filigree Astrolabe Gimbal ---
      vec3 reflDir = reflect(rd, n);
      vec3 envRefl = sampleStudioEnv(reflDir, cursorWorld);
      float fresnel = 0.22 + 0.78 * pow(1.0 - ndotv, 3.8);
      vec3 baseMetal = vec3(0.045, 0.058, 0.08);
      col = mix(baseMetal, envRefl * 0.88, fresnel);

      float band = smoothstep(0.76, 0.96, sin(atan(p.z, p.x) * 12.0 - uTime * 2.6));
      float pulseBoost = 1.0 + sin(uPulseWave * PI) * 2.4;
      col += mix(vec3(1.65, 0.78, 0.24), vec3(0.28, 1.32, 2.0), step(2.4, length(p))) * band * 0.45 * pulseBoost;
    }

    if (uSpectral > 0.001) {
      float contours = smoothstep(0.88, 0.98, abs(sin((p.x + p.y + p.z) * 14.0)))
                     + smoothstep(0.91, 0.99, abs(sin(length(p) * 18.0)));
      float stepHeat = float(stepsUsed) / float(maxSteps);
      vec3 spec = spectralPalette(clamp(stepHeat * 1.35 + (1.0 - ndotv) * 0.38, 0.0, 1.0));
      spec += vec3(0.65, 1.0, 0.95) * clamp(contours, 0.0, 1.0) * 0.72;
      col = mix(col, spec, uSpectral);
    }
  } else if (uSpectral > 0.001) {
    float stepHeat = float(stepsUsed) / float(maxSteps);
    col = mix(col, spectralPalette(stepHeat * 0.55) * 0.65, uSpectral);
  }

  if (uPulseWave > 0.001 && uPulseWave < 0.999) {
    float waveDist = abs(length(cross(ro, rd)) - uPulseWave * 4.2);
    col += vec3(0.45, 0.95, 1.65) * exp(-waveDist * 10.0) * (1.0 - uPulseWave) * 0.42;
  }

  return col;
}

// ============================================================
// WORLD 2: FERROFLUID — Interactive Iridescent Magnetic Liquid
// ============================================================

float mapFerrofluid(vec3 p, vec3 attractorDir) {
  float t = uTime;
  float r = length(p);
  vec3 dir = p / max(r, 1e-4);

  float alignCursor = dot(dir, attractorDir);
  float cursorInfluence = smoothstep(-0.15, 1.0, alignCursor) * uFieldEnabled;

  // Sculpted Rosensweig magnetic spike harmonics
  vec3 spikeP = dir * (5.2 + 2.5 * uEnergy);
  spikeP.xz *= rot2(t * 0.30);
  spikeP.xy *= rot2(t * 0.16);

  float g1 = gyroid(spikeP + attractorDir * (uFieldEnabled * 1.45));
  float g2 = gyroid(spikeP * 1.8 - vec3(t * 0.62, -t * 0.38, t * 0.48));
  float spikes = pow(max(0.0, g1 * 0.55 + g2 * 0.28 + 0.52), 2.2) * (0.24 + 0.22 * uEnergy);

  // Magnetic pull toward 3D cursor attractor
  float cursorSpike = pow(max(0.0, sin(alignCursor * 18.0 - t * 4.2) * 0.5 + 0.5), 2.0) * cursorInfluence * 0.32;
  float cursorBulge = pow(max(0.0, alignCursor), 3.0) * cursorInfluence * 0.36;

  float waveDisp = 0.0;
  if (uPulseWave > 0.001 && uPulseWave < 0.999) {
    float wPhase = (1.0 - dir.y * 0.5) * 4.0 - uPulseWave * 14.0;
    waveDisp = sin(wPhase * 3.0) * exp(-pow(uPulseWave * 2.2, 2.0)) * 0.22;
  }

  float coreRadius = 1.38 + spikes + cursorSpike + cursorBulge + waveDisp;
  // Tight Lipschitz step scale (0.40) for razor-smooth liquid-chrome magnetic cones
  float dCore = (r - coreRadius) * 0.40;

  // 5 Orbiting Liquid-Metal Satellite Droplets smoothly merging & splitting
  float d = dCore;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float ang = t * (0.52 + fi * 0.16) + fi * 1.2566;
    float tilt = sin(t * 0.4 + fi * 1.9) * 1.05;
    float orbitR = 1.92 + 0.52 * sin(t * 0.8 + fi * 2.3) + sin(uPulseWave * PI) * 0.68;
    vec3 dropPos = vec3(cos(ang) * orbitR, tilt, sin(ang) * orbitR);
    dropPos = mix(dropPos, attractorDir * 2.1 + dropPos * 0.34, uFieldEnabled * 0.22);
    float dropR = 0.21 + 0.08 * sin(fi * 3.1 + t);
    float dDrop = length(p - dropPos) - dropR;
    d = smin(d, dDrop, 0.52);
  }

  return d;
}

vec3 calcFerroNormal(vec3 p, vec3 attractorDir) {
  const vec2 e = vec2(0.002, -0.002);
  return normalize(
    e.xyy * mapFerrofluid(p + e.xyy, attractorDir) +
    e.yyx * mapFerrofluid(p + e.yyx, attractorDir) +
    e.yxy * mapFerrofluid(p + e.yxy, attractorDir) +
    e.xxx * mapFerrofluid(p + e.xxx, attractorDir)
  );
}

float calcFerroAO(vec3 p, vec3 n, vec3 attractorDir) {
  float ao = 0.0;
  float scale = 1.0;
  for (int i = 1; i <= 4; i++) {
    float dist = 0.10 * float(i);
    float d = mapFerrofluid(p + n * dist, attractorDir);
    ao += (dist - d) * scale;
    scale *= 0.55;
  }
  return clamp(1.0 - ao * 1.5, 0.08, 1.0);
}

vec3 renderFerrofluid(vec3 ro, vec3 rd, vec3 cursorWorld) {
  vec3 attractorDir = normalize(cursorWorld);
  vec3 bg = sampleStudioEnv(rd, cursorWorld) * 0.30 + sampleStarfield(rd) * 0.28;

  // Subtle glowing magnetic containment ring
  float bgRing = exp(-abs(length(cross(ro, rd)) - 2.45) * 4.5) * 0.065;
  bg += vec3(0.22, 0.65, 1.05) * bgRing;

  float t = 0.0;
  bool hit = false;
  int stepsUsed = 0;
  int maxSteps = uQuality > 0.8 ? 128 : 88;

  for (int i = 0; i < 132; i++) {
    if (i >= maxSteps) break;
    stepsUsed = i;
    vec3 p = ro + rd * t;
    float d = mapFerrofluid(p, attractorDir);
    if (d < 0.0015) {
      hit = true;
      break;
    }
    t += d;
    if (t > 22.0) break;
  }

  vec3 col = bg;

  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcFerroNormal(p, attractorDir);
    vec3 v = -rd;
    float ndotv = clamp(dot(n, v), 0.0, 1.0);
    float ao = calcFerroAO(p, n, attractorDir);

    vec3 reflDir = reflect(rd, n);
    vec3 envRefl = sampleStudioEnv(reflDir, cursorWorld);

    float filmThick = 1.28 + length(p) * 0.48 + 0.32 * sin(uTime * 0.4 + p.y * 2.5);
    vec3 irid = thinFilmIridescence(ndotv, filmThick);
    vec3 tint = mix(vec3(0.88, 0.92, 0.98), irid * 1.48 + 0.12, 0.48 + uChromatic * 0.45);

    float fresnel = 0.08 + 0.92 * pow(1.0 - ndotv, 3.6);
    vec3 obsidianCore = vec3(0.012, 0.016, 0.026) * ao;

    col = mix(obsidianCore, envRefl * tint * (0.62 + 0.65 * ao), fresnel);

    vec3 l1 = normalize(vec3(0.5, 0.85, 0.4));
    vec3 l2 = normalize(vec3(-0.75, 0.25, -0.55));
    vec3 lCursor = normalize(cursorWorld - p);

    float s1 = pow(max(dot(reflect(-l1, n), v), 0.0), 84.0);
    float s2 = pow(max(dot(reflect(-l2, n), v), 0.0), 56.0);
    float sC = pow(max(dot(reflect(-lCursor, n), v), 0.0), 42.0) * (0.32 + 0.9 * uFieldEnabled);

    col += vec3(1.5, 1.8, 2.1) * s1 * ao;
    col += vec3(2.0, 0.98, 0.38) * s2 * ao * 0.82;
    col += vec3(0.32, 1.55, 2.25) * sC * ao;

    float creviceGlow = pow(1.0 - ao, 2.5) * (0.32 + 0.72 * uEnergy + sin(uPulseWave * PI) * 2.1);
    col += mix(vec3(0.14, 0.78, 1.4), vec3(1.45, 0.38, 0.16), 0.5 + 0.5 * sin(p.y * 3.0 + uTime)) * creviceGlow * 0.68;

    if (uSpectral > 0.001) {
      float contours = smoothstep(0.88, 0.98, abs(sin(length(p) * 22.0)));
      vec3 spec = spectralPalette(clamp((length(p) - 1.25) * 0.95 + (1.0 - ao) * 0.45, 0.0, 1.0));
      spec += vec3(0.6, 1.0, 0.95) * contours * 0.65;
      col = mix(col, spec, uSpectral);
    }
  } else if (uSpectral > 0.001) {
    float heat = float(stepsUsed) / float(maxSteps);
    col = mix(col, spectralPalette(heat * 0.65) * 0.65, uSpectral);
  }

  return col;
}

// ============================================================
// WORLD 3: AETHER — Volumetric Quantum Aurora Nebula
// ============================================================

vec3 renderAether(vec3 ro, vec3 rd, vec3 cursorWorld) {
  vec3 bg = sampleStarfield(rd) * 1.05;

  // Compact bounding sphere (radius 3.9) so entire nebula floats in deep starry space
  float b = dot(ro, rd);
  float c = dot(ro, ro) - 3.9 * 3.9;
  float disc = b * b - c;
  if (disc < 0.0) {
    return uSpectral > 0.001 ? mix(bg, vec3(0.015, 0.025, 0.075), uSpectral) : bg;
  }

  float sqrtDisc = sqrt(disc);
  float tNear = max(0.0, -b - sqrtDisc);
  float tFar = -b + sqrtDisc;

  int steps = uQuality > 0.8 ? 72 : 52;
  float dt = (tFar - tNear) / float(steps);
  float t = tNear + ign(gl_FragCoord.xy) * dt;

  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  float time = uTime * 0.52;
  float waveR = uPulseWave * 4.5;
  float waveActive = smoothstep(0.0, 0.06, uPulseWave) * (1.0 - smoothstep(0.85, 1.0, uPulseWave));
  float totalDensityVis = 0.0;

  for (int i = 0; i < 76; i++) {
    if (i >= steps) break;
    vec3 p = ro + rd * t;
    float r = length(p);

    vec3 q = p;
    if (uFieldEnabled > 0.01) {
      vec3 toCursor = cursorWorld * 0.45 - q;
      float cDist = length(toCursor) + 1.1;
      q += toCursor * (0.42 * uFieldEnabled / (cDist * cDist));
    }

    float twist = time * 0.75 + r * 0.72;
    q.xz *= rot2(twist * 0.42);
    q.xy *= rot2(sin(time * 0.45 + r * 0.55) * 0.35);

    // Sculpted toroidal cosmic reactor + radiant singularity heart
    float torusDist = length(vec2(length(q.xz) - 1.65, q.y * 1.35));
    float envTorus = exp(-torusDist * torusDist * 1.15);
    float envCore = exp(-r * r * 1.25);
    float envelope = max(envTorus, envCore * 0.85) * smoothstep(3.85, 2.2, r);

    if (envelope > 0.015) {
      float g1 = gyroid(q * 1.85 + vec3(time * 0.85, -time * 0.55, time * 0.45));
      float g2 = gyroid(q * 3.65 + vec3(g1 * 1.35) - vec3(0.0, time * 1.05, 0.0));
      float g3 = gyroid(q * 6.8 + vec3(g2 * 0.8));

      // Razor-delicate bioluminescent curtains with deep dark spaces between them
      float ribbon = exp(-abs(g1 + g2 * 0.42) * (4.4 - 0.8 * uEnergy));
      float filament = exp(-abs(g2 + g3 * 0.28) * 8.2);

      float density = envelope * (ribbon * 0.52 + filament * 0.95) * (0.72 + 0.68 * uEnergy);
      totalDensityVis += density * dt;

      // Vivid saturated cosmic palette (deep sapphire -> emerald -> electric magenta -> warm gold core)
      float phase = g1 * 0.55 + r * 0.42 - time * 0.38;
      vec3 cSapphire = vec3(0.05, 0.48, 1.35);
      vec3 cEmerald = vec3(0.08, 1.28, 0.72);
      vec3 cMagenta = vec3(1.18, 0.16, 1.32);
      vec3 cGold = vec3(1.95, 1.12, 0.28);

      vec3 ribbonCol = mix(cSapphire, cMagenta, 0.5 + 0.5 * sin(phase * 2.4));
      ribbonCol = mix(ribbonCol, cEmerald, 0.52 * (0.5 + 0.5 * cos(phase * 3.2 + q.y * 1.5)));
      vec3 emit = ribbonCol * ribbon * 0.78 + mix(cGold, cEmerald, 0.32) * filament * (0.92 + envCore * 1.55);

      if (uFieldEnabled > 0.01) {
        float cExcite = exp(-length(p - cursorWorld * 0.42) * 1.65) * uFieldEnabled;
        emit += vec3(0.32, 1.45, 2.15) * cExcite * 0.65;
      }

      if (waveActive > 0.01) {
        float wHit = exp(-pow((r - waveR) * 3.8, 2.0)) * waveActive;
        emit += vec3(1.75, 1.35, 0.48) * wHit * (1.2 + filament * 3.5);
        density += wHit * 0.28;
      }

      emit *= mix(vec3(1.0), vec3(1.15, 0.92, 1.22), uChromatic * 0.6);

      float alpha = density * dt * 0.92;
      accum += transmittance * emit * alpha;
      transmittance *= exp(-density * dt * 0.88);
      if (transmittance < 0.025) break;
    }
    t += dt;
  }

  vec3 col = accum + transmittance * bg;

  if (uSpectral > 0.001) {
    float contour = smoothstep(0.88, 0.985, abs(sin(totalDensityVis * 18.0)));
    vec3 spec = spectralPalette(clamp(totalDensityVis * 0.75, 0.0, 1.0));
    spec += vec3(0.55, 1.0, 0.95) * contour * 0.6;
    col = mix(col, spec * 1.1, uSpectral);
  }

  return col;
}

// ============================================================
// Main Camera & Dispatch
// ============================================================

void main() {
  // Centered aspect-corrected UV with gentle vertical lift so hero floats cleanly above dock
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / max(uResolution.y, 1.0);
  p.y -= 0.042;

  float cp = cos(uCamPitch);
  float sp = sin(uCamPitch);
  float cy = cos(uCamYaw);
  float sy = sin(uCamYaw);

  vec3 ro = vec3(sy * cp, sp, cy * cp) * uCamDist;
  vec3 target = vec3(0.0, 0.0, 0.0);
  vec3 forward = normalize(target - ro);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);

  // Cinematic 35mm-equivalent wide-normal focal length (full-frame composition)
  float fov = 1.18;
  vec3 rd = normalize(forward * fov + right * p.x + up * p.y);

  // Project normalized cursor [0..1] onto 3D attractor plane facing camera
  vec2 cNdc = (uCursor - 0.5) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  cNdc.y -= 0.042;
  vec3 cursorRd = normalize(forward * fov + right * cNdc.x + up * cNdc.y);
  vec3 cursorWorld = ro + cursorRd * (uCamDist * 0.65);

  vec3 color;
  if (uWorld == 0) {
    color = renderSingularity(ro, rd, cursorWorld);
  } else if (uWorld == 1) {
    color = renderPrisma(ro, rd, cursorWorld);
  } else if (uWorld == 2) {
    color = renderFerrofluid(ro, rd, cursorWorld);
  } else {
    color = renderAether(ro, rd, cursorWorld);
  }

  color = min(max(color, vec3(0.0)), vec3(10.0));
  fragColor = vec4(color, 1.0);
}
`;
