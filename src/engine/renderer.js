import {
  FULLSCREEN_VERT,
  BLOOM_EXTRACT_FRAG,
  BLUR_FRAG,
  COMPOSITE_FRAG,
} from '../shaders/post.glsl.js';
import { RAYMARCH_FRAG } from '../shaders/raymarch.glsl.js';

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`[Shader Compile Error - ${label}]\n${log}`);
  }
  return shader;
}

function createProgram(gl, vertSrc, fragSrc, label) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc, `${label}:vert`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc, `${label}:frag`);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`[Program Link Error - ${label}]\n${log}`);
  }
  return prog;
}

function getUniformMap(gl, program, names) {
  const map = {};
  for (const name of names) {
    map[name] = gl.getUniformLocation(program, name);
  }
  return map;
}

export class AetherRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });

    if (!gl) {
      throw new Error('WebGL2 is required for AETHERIUM GPU Raymarching Engine.');
    }
    this.gl = gl;

    // Enable float/half-float render targets if available for true HDR bloom
    this.extColorFloat = gl.getExtension('EXT_color_buffer_float');
    this.extColorHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
    this.hdrSupported = Boolean(this.extColorFloat || this.extColorHalfFloat);

    // Dummy VAO required by WebGL2 core profile even for vertex-less drawArrays
    this.vao = gl.createVertexArray();

    // Compile shader pipeline
    this.programs = {
      raymarch: createProgram(gl, FULLSCREEN_VERT, RAYMARCH_FRAG, 'raymarch'),
      bloomExtract: createProgram(gl, FULLSCREEN_VERT, BLOOM_EXTRACT_FRAG, 'bloomExtract'),
      blur: createProgram(gl, FULLSCREEN_VERT, BLUR_FRAG, 'blur'),
      composite: createProgram(gl, FULLSCREEN_VERT, COMPOSITE_FRAG, 'composite'),
    };

    this.uniforms = {
      raymarch: getUniformMap(gl, this.programs.raymarch, [
        'uResolution',
        'uTime',
        'uWorld',
        'uWorldPrev',
        'uWorldBlend',
        'uCamYaw',
        'uCamPitch',
        'uCamDist',
        'uCursor',
        'uFieldEnabled',
        'uEnergy',
        'uChromatic',
        'uSpectral',
        'uPulseWave',
        'uQuality',
      ]),
      bloomExtract: getUniformMap(gl, this.programs.bloomExtract, [
        'uScene',
        'uTexelSize',
        'uThreshold',
        'uKnee',
      ]),
      blur: getUniformMap(gl, this.programs.blur, [
        'uTex',
        'uDirection',
      ]),
      composite: getUniformMap(gl, this.programs.composite, [
        'uScene',
        'uBloomTight',
        'uBloomWide',
        'uResolution',
        'uTime',
        'uBloomEnabled',
        'uChromatic',
        'uExposure',
        'uPower',
        'uPulseWave',
        'uTransition',
        'uSpectral',
        'uCursor',
        'uFieldEnabled',
      ]),
    };

    this.fbos = null;
    this.renderWidth = 1;
    this.renderHeight = 1;
    this.displayWidth = 1;
    this.displayHeight = 1;
    this.qualityScale = 1.0;

    // GPU vendor info for telemetry display
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpuRenderer = dbg
      ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
      : 'WebGL2 GPU';
  }

  _createTarget(width, height, tryHdr) {
    const gl = this.gl;
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));

    const attempt = (internalFormat, format, type) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);

      if (status === gl.FRAMEBUFFER_COMPLETE) {
        return { fbo, tex, width: w, height: h };
      }
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      return null;
    };

    if (tryHdr && this.hdrSupported) {
      const hdr = attempt(gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
      if (hdr) return hdr;
      this.hdrSupported = false;
    }
    const ldr = attempt(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    if (!ldr) {
      throw new Error('Failed to create WebGL2 framebuffer.');
    }
    return ldr;
  }

  _destroyFbos() {
    if (!this.fbos) return;
    const gl = this.gl;
    for (const key of Object.keys(this.fbos)) {
      const target = this.fbos[key];
      if (target) {
        gl.deleteFramebuffer(target.fbo);
        gl.deleteTexture(target.tex);
      }
    }
    this.fbos = null;
  }

  resize(cssWidth, cssHeight, qualityScale = 1.0) {
    this.qualityScale = qualityScale;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
    const dispW = Math.max(2, Math.floor(cssWidth * dpr));
    const dispH = Math.max(2, Math.floor(cssHeight * dpr));

    // Raymarch scene resolution scales smoothly for silky 60fps on 4K/Retina
    const sceneDpr = Math.min(dpr, 1.35) * qualityScale;
    const renW = Math.max(2, Math.floor(cssWidth * sceneDpr));
    const renH = Math.max(2, Math.floor(cssHeight * sceneDpr));

    if (
      this.fbos &&
      dispW === this.displayWidth &&
      dispH === this.displayHeight &&
      renW === this.renderWidth &&
      renH === this.renderHeight
    ) {
      return;
    }

    this.displayWidth = dispW;
    this.displayHeight = dispH;
    this.renderWidth = renW;
    this.renderHeight = renH;

    this.canvas.width = dispW;
    this.canvas.height = dispH;

    this._destroyFbos();
    const halfW = Math.max(2, renW >> 1);
    const halfH = Math.max(2, renH >> 1);
    const quarterW = Math.max(2, renW >> 2);
    const quarterH = Math.max(2, renH >> 2);

    this.fbos = {
      scene: this._createTarget(renW, renH, true),
      bloomHalfA: this._createTarget(halfW, halfH, true),
      bloomHalfB: this._createTarget(halfW, halfH, true),
      bloomQuarterA: this._createTarget(quarterW, quarterH, true),
      bloomQuarterB: this._createTarget(quarterW, quarterH, true),
    };
  }

  _drawFullscreen() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  render(state) {
    if (!this.fbos) return;
    const gl = this.gl;
    const { scene, bloomHalfA, bloomHalfB, bloomQuarterA, bloomQuarterB } = this.fbos;

    // --- PASS 1: Real-time GPU Raymarching (skip heavy raymarch when completely powered off) ---
    if (state.power > 0.015) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
      gl.viewport(0, 0, scene.width, scene.height);
      gl.useProgram(this.programs.raymarch);
      const u = this.uniforms.raymarch;
      gl.uniform2f(u.uResolution, scene.width, scene.height);
      gl.uniform1f(u.uTime, state.simTime);
      gl.uniform1i(u.uWorld, state.world);
      gl.uniform1i(u.uWorldPrev, state.worldPrev);
      gl.uniform1f(u.uWorldBlend, state.worldBlend);
      gl.uniform1f(u.uCamYaw, state.camYaw);
      gl.uniform1f(u.uCamPitch, state.camPitch);
      gl.uniform1f(u.uCamDist, state.camDist);
      gl.uniform2f(u.uCursor, state.cursorX, state.cursorY);
      gl.uniform1f(u.uFieldEnabled, state.fieldSmooth);
      gl.uniform1f(u.uEnergy, state.energy);
      gl.uniform1f(u.uChromatic, state.chromatic);
      gl.uniform1f(u.uSpectral, state.spectralSmooth);
      gl.uniform1f(u.uPulseWave, state.pulseWave);
      gl.uniform1f(u.uQuality, state.highQuality ? 1.0 : 0.65);
      this._drawFullscreen();

      // --- PASS 2 & 3: Dual-Scale HDR Bloom (only when enabled) ---
      if (state.bloomSmooth > 0.005) {
        // 2a: Extract HDR highlights to 1/2 res
        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomHalfA.fbo);
        gl.viewport(0, 0, bloomHalfA.width, bloomHalfA.height);
        gl.useProgram(this.programs.bloomExtract);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, scene.tex);
        gl.uniform1i(this.uniforms.bloomExtract.uScene, 0);
        gl.uniform2f(this.uniforms.bloomExtract.uTexelSize, 1.0 / scene.width, 1.0 / scene.height);
        gl.uniform1f(this.uniforms.bloomExtract.uThreshold, 0.98);
        gl.uniform1f(this.uniforms.bloomExtract.uKnee, 0.42);
        this._drawFullscreen();

        // 2b: Separable Gaussian Blur on Half-Res (Tight Bloom)
        gl.useProgram(this.programs.blur);
        gl.uniform1i(this.uniforms.blur.uTex, 0);

        // Horizontal Half
        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomHalfB.fbo);
        gl.viewport(0, 0, bloomHalfB.width, bloomHalfB.height);
        gl.bindTexture(gl.TEXTURE_2D, bloomHalfA.tex);
        gl.uniform2f(this.uniforms.blur.uDirection, 1.35 / bloomHalfA.width, 0.0);
        this._drawFullscreen();

        // Vertical Half
        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomHalfA.fbo);
        gl.viewport(0, 0, bloomHalfA.width, bloomHalfA.height);
        gl.bindTexture(gl.TEXTURE_2D, bloomHalfB.tex);
        gl.uniform2f(this.uniforms.blur.uDirection, 0.0, 1.35 / bloomHalfB.height);
        this._drawFullscreen();

        // 3a: Wide Halo Blur at Quarter-Res (2 iterations for dreamy anamorphic glow)
        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomQuarterA.fbo);
        gl.viewport(0, 0, bloomQuarterA.width, bloomQuarterA.height);
        gl.bindTexture(gl.TEXTURE_2D, bloomHalfA.tex);
        gl.uniform2f(this.uniforms.blur.uDirection, 1.8 / bloomQuarterA.width, 0.0);
        this._drawFullscreen();

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomQuarterB.fbo);
        gl.viewport(0, 0, bloomQuarterB.width, bloomQuarterB.height);
        gl.bindTexture(gl.TEXTURE_2D, bloomQuarterA.tex);
        gl.uniform2f(this.uniforms.blur.uDirection, 0.0, 1.8 / bloomQuarterB.height);
        this._drawFullscreen();

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomQuarterA.fbo);
        gl.viewport(0, 0, bloomQuarterA.width, bloomQuarterA.height);
        gl.bindTexture(gl.TEXTURE_2D, bloomQuarterB.tex);
        gl.uniform2f(this.uniforms.blur.uDirection, 2.8 / bloomQuarterA.width, 0.0);
        this._drawFullscreen();

        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomQuarterB.fbo);
        gl.viewport(0, 0, bloomQuarterB.width, bloomQuarterB.height);
        gl.bindTexture(gl.TEXTURE_2D, bloomQuarterA.tex);
        gl.uniform2f(this.uniforms.blur.uDirection, 0.0, 2.8 / bloomQuarterB.height);
        this._drawFullscreen();
      }
    }

    // --- PASS 4: Final Composite to Screen ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.displayWidth, this.displayHeight);
    gl.useProgram(this.programs.composite);
    const cu = this.uniforms.composite;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.uniform1i(cu.uScene, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomHalfA.tex);
    gl.uniform1i(cu.uBloomTight, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, bloomQuarterB.tex);
    gl.uniform1i(cu.uBloomWide, 2);

    gl.uniform2f(cu.uResolution, this.displayWidth, this.displayHeight);
    gl.uniform1f(cu.uTime, state.realTime);
    gl.uniform1f(cu.uBloomEnabled, state.bloomSmooth);
    gl.uniform1f(cu.uChromatic, state.chromatic);
    gl.uniform1f(cu.uExposure, state.exposure);
    gl.uniform1f(cu.uPower, state.power);
    gl.uniform1f(cu.uPulseWave, state.pulseWave);
    gl.uniform1f(cu.uTransition, state.transition);
    gl.uniform1f(cu.uSpectral, state.spectralSmooth);
    gl.uniform2f(cu.uCursor, state.cursorX, state.cursorY);
    gl.uniform1f(cu.uFieldEnabled, state.fieldSmooth * state.cursorActiveSmooth);

    this._drawFullscreen();
  }
}
