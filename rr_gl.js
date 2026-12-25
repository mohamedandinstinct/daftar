(function () {
"use strict";
/* Road Beast: the Road Rash 1996 look as a WebGL renderer for the live game.
   Drop-in: RRGL.init(canvas, bridge) builds a GL context; RRGL.frame(state) draws one
   frame from the game's own road space; RRGL.active is false when no GL exists, and
   the game keeps drawing on its 2D canvas. Simulation is never touched here. */

const ERR = [];
window.__rrErr = ERR;

let cv = null, W = 1, H = 1, gl = null, IS_GL2 = false;
const GLOPTS = { antialias: false, alpha: true, premultipliedAlpha: false };
let FR = { dist: 0, playerX: 0, speed: 0, objects: [], state: 'playing', lean: 0, punchT: 0, kickT: 0, punchDir: 1, gas: 0, fogNear: 90, fogFar: 330 };
const BRIDGE = { curveAt: function () { return 0; }, hillAt: function () { return 0; }, CAM_BACK: 2.6, CURVE_K: 0.0072, ROAD_HALF: 4.6 };

function initGL(canvas, bridge) {
  cv = canvas;
  if (bridge) { BRIDGE.curveAt = bridge.curveAt; BRIDGE.hillAt = bridge.hillAt;
    if (bridge.CAM_BACK) BRIDGE.CAM_BACK = bridge.CAM_BACK;
    if (bridge.CURVE_K) BRIDGE.CURVE_K = bridge.CURVE_K;
    if (bridge.ROAD_HALF) BRIDGE.ROAD_HALF = bridge.ROAD_HALF; }
  try { gl = cv.getContext('webgl2', GLOPTS); IS_GL2 = !!gl; } catch (e) { gl = null; IS_GL2 = false; }
  if (!gl) { try { gl = cv.getContext('webgl', GLOPTS) || cv.getContext('experimental-webgl', GLOPTS); } catch (e) { gl = null; } IS_GL2 = false; }
  if (!gl) { ERR.push('no webgl'); return false; }
  return true;
}

/* كل المشهد بيترسم في بافر ثابت بعرض الأرت الأصلي، وبعدين بيتكبّر مرة واحدة
   بـNEAREST على الكانفس. كده كل سطح في الفريم ليه نفس حجم البكسل، قريب أو بعيد. */
let FBO = null, NW = 480, NH = 260;
const NATIVE_W = +(new URLSearchParams(location.search).get('nw') || 480);
function buildFBO() {
  if (!gl) return;
  if (FBO) { gl.deleteFramebuffer(FBO.fb); gl.deleteTexture(FBO.tex); }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NW, NH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, NW, NH);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  FBO = { fb: fb, tex: tex, depth: depth };
}

function resizeGL(w, h, dpr) {
  if (!cv) return;
  /* the scene is drawn at the art's native width and the canvas is upscaled by CSS
     with NEAREST, so every surface has one pixel size instead of each texture
     magnifying by its own factor. */
  const cssW = Math.max(240, Math.round(w));
  const cssH = Math.max(200, Math.round(h));
  W = Math.min(NATIVE_W, Math.round(cssW * Math.min(dpr || 1, 2)));
  H = Math.max(64, Math.round(W * (cssH / cssW)));
  cv.width = W; cv.height = H;
  cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
  cv.style.imageRendering = 'pixelated';
  FBO = null;
}

const CFG = {
  // false perspective: screen scale ~ 1 / (d * (d/D0)^K). K=0 is true perspective.
  warpK: 0.34,
  warpD: 58,
  focal: 1.42,      // ~ 2*atan(1/1.42) vertical fov: the game sits a little lower than the 4:3 reference
  segLen: 6.5,      // metres per road segment
  nodes: 33,        // projected nodes per frame -> 32 quad strips
  roadW: 9.2,          // matches the game's ROAD_HALF (4.6 m) so a lane edge is a lane edge
  camH: 1.6,           // matches the game's CAM_H
  horizon: 0.42,    // road vanishing point, measured from the reference
  fps: 30,          // original targets 25; see report
};

/* ---------------------------------------------------------------- math */
function mat4() { return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); }
function mul(a, b) {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
    o[i * 4 + j] = s;
  }
  return o;
}
function lookAt(eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1,
  ]);
}
function translate(x, y, z) { const m = mat4(); m[12] = x; m[13] = y; m[14] = z; return m; }
function scaleM(x, y, z) { const m = mat4(); m[0] = x; m[5] = y; m[10] = z; return m; }
function rotY(a) { const m = mat4(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; }

/* --------------------------------------------------- textures + palette */
// The 1996 look is 8-bit palettized, hard downsampled, dithered. Every
// texture below is drawn, then quantized to a fixed palette with an
// ordered dither, then sampled with NEAREST filtering.
const PALETTE = [
  [0, 0, 0], [24, 22, 20], [46, 44, 42], [72, 70, 66], [96, 94, 88], [120, 118, 112],
  [150, 148, 140], [178, 176, 168], [205, 203, 196], [232, 230, 222], [252, 252, 248],
  [58, 40, 30], [92, 66, 46], [126, 96, 64], [160, 128, 88], [196, 168, 124],
  [40, 56, 34], [62, 84, 48], [88, 112, 60], [116, 144, 74], [148, 172, 96],
  [26, 44, 70], [40, 70, 108], [60, 100, 148], [92, 136, 180], [132, 172, 208],
  [180, 206, 230], [120, 30, 26], [168, 48, 40], [206, 76, 58], [232, 120, 92],
  [150, 128, 30], [196, 168, 42], [226, 200, 70], [248, 228, 120],
  [70, 40, 80], [110, 60, 120], [150, 92, 160], [196, 140, 200],
  [90, 90, 100], [130, 130, 140], [170, 170, 180], [210, 210, 216],
];
const BAYER = [
  [0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5],
].map((r) => r.map((v) => (v / 16 - 0.5) * 26));

function nearestPal(r, g, b) {
  let best = 0, bd = 1e9;
  for (let i = 0; i < PALETTE.length; i++) {
    const p = PALETTE[i];
    const d = (p[0] - r) * (p[0] - r) + (p[1] - g) * (p[1] - g) + (p[2] - b) * (p[2] - b);
    if (d < bd) { bd = d; best = i; }
  }
  return PALETTE[best];
}
function quantize(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] < 8) { d[i + 3] = 0; continue; }
      const o = BAYER[y & 3][x & 3];
      const c = nearestPal(d[i] + o, d[i + 1] + o, d[i + 2] + o);
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
    }
  }
  ctx.putImageData(img, 0, 0);
}
function uploadCanvas(c, opts) {
  opts = opts || {};
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  if (opts.mip !== false) gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, opts.clamp ? gl.CLAMP_TO_EDGE : gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, opts.clamp ? gl.CLAMP_TO_EDGE : gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, opts.mip === false ? gl.NEAREST : gl.NEAREST_MIPMAP_NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return t;
}
function tex2d(w, h, draw, opts) {
  opts = opts || {};
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  if (opts.quant !== false) quantize(ctx, w, h);
  return uploadCanvas(c, opts);
}
function noise(ctx, w, h, n, cols, alpha) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = cols[(Math.random() * cols.length) | 0];
    ctx.globalAlpha = alpha * (0.4 + Math.random() * 0.6);
    const s = 1 + Math.random() * 2;
    ctx.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
  ctx.globalAlpha = 1;
}

/* --------------------------------------------------------------- shader */
function toGLSL1(src, isVert) {
  let t = src.replace('#version 300 es', '');
  if (isVert) t = t.replace(/\bin (?=vec|float|sampler)/g, 'attribute ').replace(/\bout (?=vec|float)/g, 'varying ');
  else t = t.replace(/\bin (?=vec|float|sampler)/g, 'varying ')
          .replace(/out vec4 outCol;/, '')
          .replace(/\boutCol\b/g, 'gl_FragColor');
  return t.replace(/\btexture\(/g, 'texture2D(');
}
const VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec2 aUV; in vec3 aCol;
uniform mat4 uView; uniform mat4 uModel; uniform mat3 uNrm;
uniform float uFocal, uWarpK, uWarpD, uNear, uFar, uAspect, uShiftY, uScreen;
out vec3 vNor; out vec2 vUV; out vec3 vCol; out vec3 vWorld; out float vDist;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  if (uScreen > 0.5) {
    gl_Position = wp;
    vNor = vec3(0.0, 0.0, 1.0); vUV = aUV; vCol = aCol; vWorld = wp.xyz; vDist = 0.0;
    return;
  }
  vec4 vp = uView * wp;
  float d = max(0.08, -vp.z);
  // false perspective: EA's non-linear 1/z. Distant things crawl, near things whip.
  // the warp compresses distance; applied below uWarpD it magnified everything near
  // the camera, which is why a rival a few metres ahead drew larger than the player.
  // It now only bends the frame beyond the warp distance, where the reference wants it.
  float w = d * pow(max(d, uWarpD) / uWarpD, uWarpK);
  vec2 ndc = vec2(vp.x / uAspect, vp.y) * uFocal / w + vec2(0.0, uShiftY);
  float zndc = (uFar + uNear) / (uFar - uNear) - (2.0 * uFar * uNear) / ((uFar - uNear) * d);
  gl_Position = vec4(ndc * d, zndc * d, d);
  vNor = normalize(uNrm * aNor); vUV = aUV; vCol = aCol; vWorld = wp.xyz; vDist = d;
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vNor; in vec2 vUV; in vec3 vCol; in vec3 vWorld; in float vDist;
uniform sampler2D uTex; uniform vec3 uLight; uniform vec3 uEye;
uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar;
uniform float uAlphaTest, uSpec, uUnlit; uniform float uRaw; uniform vec3 uTint;
out vec4 outCol;
void main() {
  vec4 t = texture(uTex, vUV);
  if (t.a < uAlphaTest) discard;
  vec3 base = t.rgb * vCol * uTint;
  vec3 n = normalize(vNor);
  float d = max(dot(n, normalize(uLight)), 0.0);
  vec3 col = base * (0.34 + 0.14 * n.y + 0.80 * d);
  col = clamp((col - 0.5) * 1.18 + 0.5, 0.0, 1.0);   // Road Rash contrast, strong blacks
  vec3 V = normalize(uEye - vWorld);
  vec3 Hn = normalize(normalize(uLight) + V);
  col += vec3(pow(max(dot(n, Hn), 0.0), 32.0) * uSpec);
  col = mix(col, base, uUnlit);
  // grade the whole frame, unlit sky included: the reference black point and contrast
  // have to hold in the final output, not only on lit surfaces
  col = clamp((col - 0.5) * 1.20 + 0.5, 0.0, 1.0);
  // nothing in our art is darker than the palette floor; the shader was generating
  // pure black and turning the cliff into a smear against a lit cap
  col = max(col, vec3(0.0706, 0.0627, 0.0667));
  float f = clamp((vDist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  float a = mix(1.0, t.a, step(0.5, uUnlit));
  if (uRaw > 0.5) {
    /* terrain: the render tracks the source. One gentle directional term for form,
       no ambient floor, no contrast stretch, no floor clamp (طلب محمد) */
    float dir = (dot(normalize(vNor), normalize(uLight)) - 0.5) * 0.06;
    outCol = vec4(mix(clamp(base * (1.0 + dir), 0.0, 1.0), uFogCol, f), a);
    return;
  }
  outCol = vec4(mix(col, uFogCol, f), a);
}`;
/* upscale pass: one textured quad, NEAREST, no filtering, no fog, no lighting */
const BLIT_VS = `#version 300 es
in vec2 aP; out vec2 vT;
void main() { vT = vec2(aP.x * 0.5 + 0.5, 0.5 - aP.y * 0.5); gl_Position = vec4(aP, 0.0, 1.0); }`;
const BLIT_FS = `#version 300 es
precision highp float;
in vec2 vT; uniform sampler2D uTex; out vec4 o;
void main() { o = texture(uTex, vT); }`;
let BLIT = null;
function buildBlit() {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, IS_GL2 ? BLIT_VS : toGLSL1(BLIT_VS, true)); gl.compileShader(vs);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, IS_GL2 ? BLIT_FS : toGLSL1(BLIT_FS, false)); gl.compileShader(fs);
  const pr = gl.createProgram();
  gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  BLIT = { prog: pr, buf: buf, aP: gl.getAttribLocation(pr, 'aP'), uTex: gl.getUniformLocation(pr, 'uTex') };
}
function blitFrame() {
  if (!BLIT) buildBlit();
  if (!BLIT || !FBO) return;
  gl.useProgram(BLIT.prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, BLIT.buf);
  gl.enableVertexAttribArray(BLIT.aP);
  gl.vertexAttribPointer(BLIT.aP, 2, gl.FLOAT, false, 0, 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, FBO.tex);
  gl.uniform1i(BLIT.uTex, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) ERR.push(gl.getShaderInfoLog(s));
  return s;
}
let __api = null;
function boot() {
const prog = gl.createProgram();
gl.attachShader(prog, compile(gl.VERTEX_SHADER, IS_GL2 ? VS : toGLSL1(VS, true)));
gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, IS_GL2 ? FS : toGLSL1(FS, false)));
gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) ERR.push(gl.getProgramInfoLog(prog));
gl.useProgram(prog);
const A = {};
['aPos', 'aNor', 'aUV', 'aCol'].forEach((k) => (A[k] = gl.getAttribLocation(prog, k)));
const U = {};
['uView', 'uModel', 'uNrm', 'uFocal', 'uWarpK', 'uWarpD', 'uNear', 'uFar', 'uAspect', 'uShiftY', 'uScreen', 'uTex',
 'uLight', 'uEye', 'uFogCol', 'uFogNear', 'uFogFar', 'uAlphaTest', 'uSpec', 'uTint', 'uUnlit', 'uRaw']
  .forEach((k) => (U[k] = gl.getUniformLocation(prog, k)));

/* ---------------------------------------------------------- mesh builder */
function Mesh() { this.v = []; }
Mesh.prototype.quad = function (p0, p1, p2, p3, n, uv, col) {
  const tri = (a, b, c, ua, ub, uc) => {
    [a, b, c].forEach((p, i) => {
      this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], [ua, ub, uc][i][0], [ua, ub, uc][i][1], col[0], col[1], col[2]);
    });
  };
  tri(p0, p1, p2, uv[0], uv[1], uv[2]);
  tri(p0, p2, p3, uv[0], uv[2], uv[3]);
  return this;
};
Mesh.prototype.box = function (cx, cy, cz, sx, sy, sz, col) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  this.quad([x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1], [0, 0, 1], uv, col);
  this.quad([x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0], [0, 0, -1], uv, col);
  this.quad([x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0], [-1, 0, 0], uv, col);
  this.quad([x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [1, 0, 0], uv, col);
  this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], uv, col);
  this.quad([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], [0, -1, 0], uv, col);
  return this;
};
Mesh.prototype.upload = function (dynamic) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
  return { buf: buf, count: this.v.length / 11, tris: this.v.length / 33 };
};
function bindMesh(mesh) {
  const stride = 44;
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
  gl.enableVertexAttribArray(A.aPos); gl.vertexAttribPointer(A.aPos, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(A.aNor); gl.vertexAttribPointer(A.aNor, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(A.aUV); gl.vertexAttribPointer(A.aUV, 2, gl.FLOAT, false, stride, 24);
  gl.enableVertexAttribArray(A.aCol); gl.vertexAttribPointer(A.aCol, 3, gl.FLOAT, false, stride, 32);
}
function normalMat(m) { return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]); }
const stat = { calls: 0, tris: 0 };
function draw(mesh, tex, model, opts) {
  opts = opts || {};
  bindMesh(mesh);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(U.uTex, 0);
  gl.uniformMatrix4fv(U.uModel, false, model);
  gl.uniformMatrix3fv(U.uNrm, false, normalMat(model));
  gl.uniform1f(U.uAlphaTest, opts.alphaTest || 0);
  gl.uniform1f(U.uRaw, opts.raw ? 1 : 0);
  gl.uniform1f(U.uSpec, opts.spec || 0);
  gl.uniform1f(U.uUnlit, opts.unlit || 0);
  gl.uniform3fv(U.uTint, opts.tint || [1, 1, 1]);
  if (opts.blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  if (opts.blend) gl.disable(gl.BLEND);
  stat.calls++; stat.tris += mesh.tris;
}

/* ------------------------------------------------------------- textures */
let roadTex = tex2d(256, 256, (c, w, h) => {
  // seamless asphalt: every mark is drawn with wrap offsets so the tile has no edge
  c.fillStyle = '#4b4a46'; c.fillRect(0, 0, w, h);
  const put = (x, y, f) => {
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const px = x + ox * w, py = y + oy * h;
      if (px > -8 && px < w + 8 && py > -8 && py < h + 8) f(px, py);
    }
  };
  // broad tonal blotches first, then fine grain
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = 12 + Math.random() * 34;
    const dark = Math.random() < 0.5;
    put(x, y, (px, py) => {
      const g = c.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, dark ? 'rgba(0,0,0,0.055)' : 'rgba(190,188,180,0.045)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(px, py, r, 0, 7); c.fill();
    });
  }
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    const col = ['rgba(255,255,255,0.055)', 'rgba(0,0,0,0.075)', 'rgba(150,148,142,0.05)'][(Math.random() * 3) | 0];
    const sz = 1 + Math.random() * 2;
    put(x, y, (px, py) => { c.fillStyle = col; c.fillRect(px, py, sz, sz); });
  }
  // worn wheel tracks: fixed across the lane, so they run continuously and never tile
  const sh = c.createLinearGradient(0, 0, w, 0);
  sh.addColorStop(0.14, 'rgba(190,188,180,0)');
  sh.addColorStop(0.24, 'rgba(190,188,180,0.085)');
  sh.addColorStop(0.34, 'rgba(190,188,180,0)');
  sh.addColorStop(0.60, 'rgba(190,188,180,0)');
  sh.addColorStop(0.72, 'rgba(190,188,180,0.085)');
  sh.addColorStop(0.84, 'rgba(190,188,180,0)');
  c.fillStyle = sh; c.fillRect(0, 0, w, h);
}, { quant: false });

let grassTex = tex2d(64, 64, (c, w, h) => {
  c.fillStyle = '#6c7a3c'; c.fillRect(0, 0, w, h);
  noise(c, w, h, 1800, ['#7e8c48', '#586630', '#8e9a58', '#4a5628'], 0.95);
});
let rockTex = tex2d(128, 128, (c, w, h) => {
  // warm tan rock. u maps up the cliff face, v runs along the road, so the
  // strata that read as vertical striations on screen are horizontal bands here.
  let y = 0;
  const shades = ['#c8b189', '#b9a077', '#a8905f', '#d2bd96', '#9c8556', '#c2a87c', '#8f7a4e'];
  while (y < h) {
    const bh = 2 + Math.random() * 9;
    c.fillStyle = shades[(Math.random() * shades.length) | 0];
    c.fillRect(0, y, w, bh + 1);
    if (Math.random() < 0.6) {
      c.fillStyle = 'rgba(56,44,28,0.55)';
      c.fillRect(0, y, w, 1 + Math.random() * 1.4);
    }
    y += bh;
  }
  for (let i = 0; i < 260; i++) {
    c.fillStyle = ['rgba(70,56,36,0.32)', 'rgba(226,210,180,0.28)', 'rgba(120,98,64,0.28)'][(Math.random() * 3) | 0];
    c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 5);
  }
  for (let i = 0; i < 9; i++) {
    const cy0 = Math.random() * h;
    c.fillStyle = 'rgba(40,30,18,0.6)';
    c.fillRect(0, cy0, w, 1.5);
    c.fillStyle = 'rgba(235,222,196,0.35)';
    c.fillRect(0, cy0 + 2, w, 1);
  }
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, 'rgba(255,242,210,0.30)');
  g.addColorStop(0.45, 'rgba(255,242,210,0.06)');
  g.addColorStop(0.78, 'rgba(30,22,12,0.30)');
  g.addColorStop(1.0, 'rgba(18,12,6,0.50)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  noise(c, w, h, 700, ['#8f7a4e', '#c8b189', '#6e5c3a'], 0.45);
});
let brickTex = tex2d(64, 64, (c, w, h) => {
  c.fillStyle = '#8a5240'; c.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 8) {
    for (let x = 0; x < w; x += 16) {
      const off = (y / 8) % 2 ? 8 : 0;
      c.fillStyle = ['#9a5c46', '#8a5240', '#a2664e', '#7a4636'][(Math.random() * 4) | 0];
      c.fillRect(x + off + 1, y + 1, 14, 6);
    }
  }
  for (let y = 10; y < h - 8; y += 14) {
    for (let x = 6; x < w - 8; x += 12) {
      c.fillStyle = '#2c3a4a'; c.fillRect(x, y, 6, 8);
      c.fillStyle = '#5a7a96'; c.fillRect(x, y, 6, 2);
    }
  }
  noise(c, w, h, 900, ['#6e3c2c', '#b06e52'], 0.5);
});
let brickTex2 = tex2d(64, 64, (c, w, h) => {
  c.fillStyle = '#8a5a44'; c.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 8) {
    for (let x = 0; x < w; x += 8) {
      c.fillStyle = ['#7a4a36', '#96634a', '#82503c'][(Math.random() * 3) | 0];
      c.fillRect(x, y, 7, 6);
    }
  }
  for (let y = 6; y < h - 10; y += 13) {
    for (let x = 4; x < w - 6; x += 9) {
      c.fillStyle = '#243040'; c.fillRect(x, y, 5, 9);
      if (Math.random() < 0.3) { c.fillStyle = '#d8c070'; c.fillRect(x, y, 5, 4); }
    }
  }
});
let brickTex3 = tex2d(64, 64, (c, w, h) => {
  c.fillStyle = '#b0a898'; c.fillRect(0, 0, w, h);
  noise(c, w, h, 700, ['#a49c8c', '#bcb4a4'], 0.6);
  for (let y = 4; y < h - 6; y += 11) {
    c.fillStyle = 'rgba(70,64,56,0.35)'; c.fillRect(0, y + 8, w, 1);
    for (let x = 3; x < w - 4; x += 7) {
      c.fillStyle = Math.random() < 0.5 ? '#3a4a5a' : '#2a3644';
      c.fillRect(x, y, 4, 7);
    }
  }
});
let waterTex = tex2d(64, 64, (c, w, h) => {
  c.fillStyle = '#3f93b8'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    c.fillStyle = ['#4fa6c6', '#3a8cae', '#63b8d4', '#2f7c9c'][(Math.random() * 4) | 0];
    c.fillRect(Math.random() * w, Math.random() * h, 3 + Math.random() * 12, 1);
  }
});
let groundTex = tex2d(64, 64, (c, w, h) => {
  c.fillStyle = '#6b6a45'; c.fillRect(0, 0, w, h);
  noise(c, w, h, 1400, ['#5e6040', '#757450', '#84805a', '#4e5236'], 0.7);
  for (let i = 0; i < 90; i++) {
    c.fillStyle = ['#8e8a5e', '#767a4e'][(Math.random() * 2) | 0];
    c.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 5, 1);
  }
});
let concreteTex = tex2d(64, 64, (c, w, h) => {
  c.fillStyle = '#a8a49a'; c.fillRect(0, 0, w, h);
  noise(c, w, h, 1200, ['#b8b4a6', '#98948a', '#c4c0b4'], 0.7);
  c.fillStyle = 'rgba(80,78,70,0.4)';
  for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 1);
});
let skyTex = tex2d(256, 128, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.00, '#84b2d8');
  g.addColorStop(0.30, '#9cc2e0');
  g.addColorStop(0.58, '#b6d4e8');
  g.addColorStop(0.74, '#d3e4ee');
  g.addColorStop(0.86, '#e8ecec');
  g.addColorStop(1.00, '#f4f0e4');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  // distant hill ridge sitting on the horizon line (horizon lands at v~0.5)
  for (let layer = 0; layer < 2; layer++) {
    const base = h * (0.505 - layer * 0.018), amp = h * (0.055 - layer * 0.012);
    c.fillStyle = layer === 0 ? 'rgba(150,170,186,0.55)' : 'rgba(176,192,204,0.45)';
    c.beginPath(); c.moveTo(0, base + amp);
    for (let x = 0; x <= w; x += 4) {
      const y = base - Math.abs(Math.sin(x * 0.021 + layer * 2.1)) * amp - Math.sin(x * 0.007 + layer) * amp * 0.6;
      c.lineTo(x, y);
    }
    c.lineTo(w, h); c.lineTo(0, h); c.closePath(); c.fill();
  }
  // six large soft cumulus, flat bases
  const clouds = [[0.10, 0.16, 15], [0.34, 0.10, 12], [0.56, 0.19, 17], [0.74, 0.09, 11], [0.90, 0.22, 13], [0.46, 0.30, 9]];
  for (const [fx, fy, r] of clouds) {
    const cx = fx * w, cy = fy * h;
    for (let k = 0; k < 9; k++) {
      const ox = (Math.random() - 0.5) * r * 2.1, oy = (Math.random() - 0.5) * r * 0.55;
      const rr = r * (0.55 + Math.random() * 0.5);
      c.fillStyle = 'rgba(250,251,253,0.13)';
      c.beginPath(); c.ellipse(cx + ox, cy + oy, rr, rr * 0.62, 0, 0, 7); c.fill();
    }
    c.fillStyle = 'rgba(196,206,218,0.22)';
    c.beginPath(); c.ellipse(cx, cy + r * 0.34, r * 1.5, r * 0.24, 0, 0, 7); c.fill();
  }
}, { quant: false });
let shadowTex = tex2d(32, 32, (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.45)');
  g.addColorStop(0.65, 'rgba(0,0,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
}, { quant: false });

// rider sprite: our own digitized-style cel, rear view, drawn then dithered
function riderSprite(jacket, bikeCol, helmet, lean) {
  const cvs = document.createElement('canvas');
  cvs.width = 80; cvs.height = 112;
  const ctx = cvs.getContext('2d');
  (function (c, w, h) {
    const X = (f) => w * f, Y = (f) => h * f;
    const poly = (pts, fill) => { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
      c.closePath(); c.fillStyle = fill; c.fill(); };
    const ell = (cx, cy, rx, ry, fill) => { c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.fillStyle = fill; c.fill(); };
    c.clearRect(0, 0, w, h);
    c.save();
    if (lean) { c.translate(w / 2, h); c.rotate(lean); c.translate(-w / 2, -h); }
    // rear wheel, tyre wall, tread
    ell(X(0.50), Y(0.94), X(0.16), Y(0.062), '#101012');
    c.fillStyle = '#3c3c40'; c.fillRect(X(0.42), Y(0.885), X(0.16), Y(0.045));
    c.fillStyle = '#202024'; c.fillRect(X(0.455), Y(0.90), X(0.09), Y(0.055));
    // swingarm + exhaust cans
    c.fillStyle = '#34343a'; c.fillRect(X(0.31), Y(0.82), X(0.05), Y(0.08));
    c.fillRect(X(0.64), Y(0.82), X(0.05), Y(0.08));
    c.fillStyle = '#9a9aa2'; c.fillRect(X(0.255), Y(0.805), X(0.06), Y(0.05));
    c.fillRect(X(0.685), Y(0.805), X(0.06), Y(0.05));
    c.fillStyle = '#1c1c20'; c.fillRect(X(0.255), Y(0.85), X(0.06), Y(0.012));
    c.fillRect(X(0.685), Y(0.85), X(0.06), Y(0.012));
    // tail unit with tail light
    poly([[X(0.29), Y(0.56)], [X(0.71), Y(0.56)], [X(0.665), Y(0.82)], [X(0.335), Y(0.82)]], bikeCol);
    poly([[X(0.29), Y(0.56)], [X(0.39), Y(0.56)], [X(0.375), Y(0.82)], [X(0.335), Y(0.82)]], 'rgba(0,0,0,0.25)');
    c.fillStyle = '#e01818'; c.fillRect(X(0.435), Y(0.575), X(0.13), Y(0.03));
    // legs tucked
    poly([[X(0.30), Y(0.53)], [X(0.38), Y(0.53)], [X(0.365), Y(0.66)], [X(0.29), Y(0.66)]], '#26262c');
    poly([[X(0.62), Y(0.53)], [X(0.70), Y(0.53)], [X(0.71), Y(0.66)], [X(0.635), Y(0.66)]], '#26262c');
    // torso, shoulders wider than waist
    poly([[X(0.245), Y(0.275)], [X(0.755), Y(0.275)], [X(0.815), Y(0.345)],
          [X(0.775), Y(0.585)], [X(0.225), Y(0.585)], [X(0.185), Y(0.345)]], jacket);
    poly([[X(0.245), Y(0.275)], [X(0.34), Y(0.275)], [X(0.31), Y(0.585)], [X(0.225), Y(0.585)], [X(0.185), Y(0.345)]], 'rgba(0,0,0,0.22)');
    poly([[X(0.245), Y(0.275)], [X(0.755), Y(0.275)], [X(0.79), Y(0.318)], [X(0.21), Y(0.318)]], 'rgba(255,255,255,0.12)');
    // number plate on the back
    c.fillStyle = '#f2f0e8'; c.fillRect(X(0.415), Y(0.375), X(0.17), Y(0.13));
    c.fillStyle = '#141416'; c.fillRect(X(0.462), Y(0.398), X(0.076), Y(0.084));
    // arms out to the bars, elbows low
    poly([[X(0.235), Y(0.30)], [X(0.165), Y(0.395)], [X(0.115), Y(0.455)], [X(0.085), Y(0.445)], [X(0.15), Y(0.375)], [X(0.20), Y(0.275)]], jacket);
    poly([[X(0.765), Y(0.30)], [X(0.835), Y(0.395)], [X(0.885), Y(0.455)], [X(0.915), Y(0.445)], [X(0.85), Y(0.375)], [X(0.80), Y(0.275)]], jacket);
    c.fillStyle = '#1e1e24'; c.fillRect(X(0.075), Y(0.415), X(0.065), Y(0.055));
    c.fillRect(X(0.86), Y(0.415), X(0.065), Y(0.055));
    // neck
    c.fillStyle = '#26262c'; c.fillRect(X(0.415), Y(0.25), X(0.17), Y(0.075));
    // helmet: shell, chin bar, visor edge, stripe
    ell(X(0.50), Y(0.170), X(0.158), Y(0.106), helmet);
    c.fillStyle = 'rgba(0,0,0,0.28)';
    c.beginPath(); c.ellipse(X(0.50), Y(0.225), X(0.19), Y(0.062), 0, 0, Math.PI); c.fill();
    ell(X(0.470), Y(0.160), X(0.086), Y(0.082), helmet);
    c.fillStyle = '#20242c'; c.fillRect(X(0.545), Y(0.135), X(0.105), Y(0.032));  // visor edge
    c.fillStyle = '#3a3a44'; c.fillRect(X(0.44), Y(0.055), X(0.115), Y(0.024));   // stripe
    c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(X(0.375), Y(0.215), X(0.25), Y(0.018)); // chin bar shadow
    c.restore();
  })(ctx, 80, 112);
  quantize(ctx, 80, 112);
  return { tex: uploadCanvas(cvs, { clamp: true, mip: false }), canvas: cvs };
}
let riderA = riderSprite('#c05a86', '#8a1030', '#e8e8ea', -0.05);
let riderB = riderSprite('#5a3a9a', '#1e6a34', '#f0d040', 0.06);
let riderC = riderSprite('#d8d8dc', '#9a2018', '#202024', -0.07);

// art collections: filled from the Designer's manifests when they load,
// otherwise these procedural versions stay in use.
let RIDERS = [];                       // rider cels {tex, canvas}
const RIVAL_POSES = {};                // r1..r7 -> {neutral, wheelie, tuck} cels
let RIVAL_SETS = [];                   // the same, in rider order
let POSES = { neutral: riderA, lean_left: riderB, lean_right: riderC, punch: riderB, kick: riderC, crash: riderA };
/* punch/kick left+right come from the art pack; until they load the single-cel
   punch/kick above is the fallback, so a missing file never blanks the rider. */
let PEDS = [];                         // pedestrian cels (textures)
let CARS = [];                         // traffic cels (textures)
let BLDS = [];                         // building facades (textures)
const RIDERS_FALLBACK = [riderA, riderB, riderC];

function palmSprite() {
  return tex2d(32, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = '#6a5230'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(w * 0.5, h); c.quadraticCurveTo(w * 0.44, h * 0.5, w * 0.5, h * 0.3); c.stroke();
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI / 2 + (i - 4) * 0.34;
      c.strokeStyle = i % 2 ? '#2e6a2e' : '#1e5622';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(w * 0.5, h * 0.3);
      c.quadraticCurveTo(w * 0.5 + Math.cos(a) * 9, h * 0.3 + Math.sin(a) * 9,
        w * 0.5 + Math.cos(a) * 15, h * 0.3 + Math.sin(a) * 15 + 5);
      c.stroke();
    }
  }, { clamp: true, mip: false });
}
let palmTex = palmSprite();
let foliageTex = null;
let treeTex = null;
let wallTex = null;
let railTex = null, kerbTex = null, embankTex = null, shadowRockTex = null;   // roadside final
const ROCK_FACES = [];
const PROPS = {};

function pedSprite(jacket) {
  return tex2d(20, 40, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = jacket; c.fillRect(w * 0.25, h * 0.28, w * 0.5, h * 0.34);
    c.fillStyle = '#c8a080'; c.fillRect(w * 0.32, h * 0.12, w * 0.36, h * 0.16);
    c.fillStyle = '#2a2a30'; c.fillRect(w * 0.30, h * 0.62, w * 0.16, h * 0.36);
    c.fillRect(w * 0.54, h * 0.62, w * 0.16, h * 0.36);
    c.fillStyle = '#c8a080'; c.fillRect(w * 0.12, h * 0.32, w * 0.14, h * 0.22);
    c.fillRect(w * 0.74, h * 0.32, w * 0.14, h * 0.22);
  }, { clamp: true, mip: false });
}
let pedA = pedSprite('#3a5a9a');
let pedB = pedSprite('#a03a3a');

function carSprite(body) {
  return tex2d(48, 32, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = body; c.fillRect(w * 0.1, h * 0.34, w * 0.8, h * 0.44);
    c.fillStyle = '#20242e'; c.fillRect(w * 0.22, h * 0.18, w * 0.56, h * 0.22);
    c.fillStyle = '#1a1a1c'; c.fillRect(w * 0.14, h * 0.74, w * 0.16, h * 0.2);
    c.fillRect(w * 0.70, h * 0.74, w * 0.16, h * 0.2);
    c.fillStyle = '#e02020'; c.fillRect(w * 0.12, h * 0.46, w * 0.06, h * 0.1);
    c.fillRect(w * 0.82, h * 0.46, w * 0.06, h * 0.1);
  }, { clamp: true, mip: false });
}
let carA = carSprite('#c8c8d0');
let carB = carSprite('#4a6a9a');
PEDS = [pedA, pedB];
CARS = [carA, carB];

/* ------------------------------------------------------------ asset loading
   Textures and cels are loaded from assets/manifest.json so the art pipeline can
   drop in generated files. Every slot keeps its procedural version: if the
   manifest or a file is missing the renderer keeps running on the built-in art. */
const ASSET_STATE = { manifest: false, loaded: 0, failed: [], names: [] };
window.__assets = ASSET_STATE;
const ASSET_SLOTS = {
  road:      { kind: 'surface', set: (a) => { roadTex = a.tex; } },
  rock:      { kind: 'surface', set: (a) => { rockTex = a.tex; } },
  ground:    { kind: 'surface', set: (a) => { groundTex = a.tex; } },
  concrete:  { kind: 'surface', set: (a) => { concreteTex = a.tex; } },
  grass:     { kind: 'surface', set: (a) => { grassTex = a.tex; } },
  brick:     { kind: 'surface', set: (a) => { brickTex = a.tex; } },
  brick2:    { kind: 'surface', set: (a) => { brickTex2 = a.tex; } },
  brick3:    { kind: 'surface', set: (a) => { brickTex3 = a.tex; } },
  water:     { kind: 'surface', set: (a) => { waterTex = a.tex; } },
  sky:       { kind: 'surface', set: (a) => { skyTex = a.tex; } },
  palm:      { kind: 'cel', set: (a) => { palmTex = a.tex; } },
  foliage:   { kind: 'cel', set: (a) => { foliageTex = a.tex; } },
  tree:      { kind: 'cel', set: (a) => { treeTex = a.tex; } },
  wall:      { kind: 'surface', set: (a) => { wallTex = a.tex; } },
  guardrail: { kind: 'surface', set: (a) => { railTex = a.tex; } },
  kerbtex:   { kind: 'surface', set: (a) => { kerbTex = a.tex; } },
  embankment:{ kind: 'surface', set: (a) => { embankTex = a.tex; } },
  shadowrock:{ kind: 'surface', set: (a) => { shadowRockTex = a.tex; } },
  rider_a:   { kind: 'cel', set: (a) => { riderA = a; } },
  rider_b:   { kind: 'cel', set: (a) => { riderB = a; } },
  rider_c:   { kind: 'cel', set: (a) => { riderC = a; } },
  ped_a:     { kind: 'cel', set: (a) => { pedA = a.tex; } },
  ped_b:     { kind: 'cel', set: (a) => { pedB = a.tex; } },
  car_a:     { kind: 'cel', set: (a) => { carA = a.tex; } },
  car_b:     { kind: 'cel', set: (a) => { carB = a.tex; } },
};
function assetFromImage(img, w, h, cel, reQuant) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  if (reQuant) quantize(ctx, w, h);
  return { tex: uploadCanvas(c, { clamp: cel, mip: !cel }), canvas: c };
}
// mirror-tile a non-seamless tile so the road and walls do not show a grid
function mirrorTile(img, reps) {
  const w = img.width, h = img.height;
  const c = document.createElement('canvas');
  c.width = w * reps; c.height = h * reps;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  for (let y = 0; y < reps; y++) {
    for (let x = 0; x < reps; x++) {
      ctx.save();
      ctx.translate(x * w + (x % 2 ? w : 0), y * h + (y % 2 ? h : 0));
      ctx.scale(x % 2 ? -1 : 1, y % 2 ? -1 : 1);
      ctx.drawImage(img, 0, 0, w, h);
      ctx.restore();
    }
  }
  return c;
}

function AU(p) { return (window.__INLINE && window.__INLINE[p]) || p; }
let SKY = null;            // { tex, bandFrac, clouds:[{tex, w, h, fx, fy}], bottom:[r,g,b] }
async function loadSky() {
  let man;
  try {
    const r = await fetch(AU('assets/art/sky5/manifest_sky_v5.json'));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const raw = await r.json();
    man = Array.isArray(raw) ? { band_file: 'sky_band_640x150.png', clouds: raw } : raw;
  } catch (e) { ASSET_STATE.failed.push('sky manifest: ' + e.message); return; }
  const load = (src) => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('image failed: ' + src));
    im.src = src;
  });
  try {
    const band = await load(AU('assets/art/sky5/' + man.band_file));
    const bandFrac = 103 / 480;
    const bw = 640, bh = Math.round(480 * bandFrac);
    const c = document.createElement('canvas');
    c.width = bw; c.height = bh;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(band, 0, 0, bw, bh);
    const px = ctx.getImageData(bw >> 1, bh - 1, 1, 1).data;
    const clouds = [];
    for (const cl of (man.clouds || [])) {
      const im = await load(AU('assets/art/sky5/' + cl.file));
      const cc = document.createElement('canvas');
      cc.width = cl.art_px[0]; cc.height = cl.art_px[1];
      const cx2 = cc.getContext('2d');
      cx2.imageSmoothingEnabled = false;
      cx2.drawImage(im, 0, 0, cc.width, cc.height);
      clouds.push({
        tex: uploadCanvas(cc, { clamp: true, mip: false }),
        w: cl.art_px[0] / 640, h: cl.art_px[1] / 480,
        fx: cl.placement_frac[0], fy: cl.placement_frac[1],
      });
    }
    SKY = { tex: uploadCanvas(c, { clamp: true, mip: false }), bandFrac, clouds, bottom: [px[0] / 255, px[1] / 255, px[2] / 255] };
    fogCol = SKY.bottom.slice();               // distance haze ends where the sky does
    ASSET_STATE.names.push('sky_band');
  } catch (e) { ASSET_STATE.failed.push('sky: ' + e.message); }
}
loadSky();

const ART_MANIFESTS = [
  { dir: 'art/riders_v4/', file: 'manifest_riders_v4.json' },
  { dir: 'art/poses2/',    file: 'manifest_poses2.json' },
  { dir: 'art/poses_v5/',  file: 'manifest_poses_v5.json' },
  { dir: 'art/surfaces/',  file: 'manifest_surfaces_v4.json' },
  { dir: 'art/b4/',        file: 'manifest_b4.json' },
  { dir: 'art/surf14/',    file: 'manifest_surfaces_v14.json' },
  { dir: 'art/sky4/',      file: 'manifest_sky_v4.json' },
  { dir: 'art/palm_v9/',   file: 'manifest_palm_v9.json' },
  { dir: 'art/tree_v9/',   file: 'manifest_tree_v9.json' },
  { dir: 'art/rock_v4/',   file: 'manifest_rock_v4.json' },
  { dir: 'art/roadside_v2/', file: 'manifest_roadside_v2.json' },
  { dir: 'art/seawall3/',  file: 'manifest_seawall_v3.json' },
  { dir: 'art/props_v9/',  file: 'manifest_props_v9.json' },
];
const SURFACE_SLOT = { asphalt: 'road', rock: 'rock', brick: 'brick', sidewalk: 'ground', seawall: 'wall',
  sea_wall: 'wall', guardrail: 'guardrail', kerb: 'kerbtex', embankment: 'embankment', shadow_rock: 'shadowrock', grass: 'grass' };

function slotFor(entry) {
  const kind = entry.kind || '';
  if (kind === 'surface') return SURFACE_SLOT[entry.name] || null;
  if (kind === 'object' && entry.name === 'palm') return 'palm';
  if (kind === 'object' && entry.name === 'tree_broadleaf') return 'tree';
  return null;
}

function applyEntry(entry, base, img) {
  const kind = entry.kind || '';
  const w = entry.w || img.width, h = entry.h || img.height;
  const isCel = kind !== 'surface' && kind !== 'building';
  const art = assetFromImage(img, w, h, isCel, entry.quantize === true);
  if (kind === 'surface' && entry.tile === false) {
    // single face (rock): used once across the cliff, not tiled
    art.tex = uploadCanvas(img, { mip: false });
  }
  if (kind === 'surface' && entry.name === 'cliff_face') {
    /* a solo face replaces the set instead of joining it: v16 is one seamless tile and
       the three tan faces it supersedes must not alternate with it */
    if (entry.solo) ROCK_FACES.length = 0;
    ROCK_FACES.push({ file: entry.file, art });
    ASSET_STATE.names.push('cliff_' + ((entry.file.match(/_([abc])_/) || [0, '?'])[1]));
    return;
  }
  if (kind === 'prop') { PROPS[entry.name] = art; ASSET_STATE.names.push('prop_' + entry.name); return; }
  const slot = slotFor(entry);
  if (slot && ASSET_SLOTS[slot]) { ASSET_SLOTS[slot].set(art); ASSET_STATE.names.push(slot); return; }
  if (kind === 'rider_own') {
    if (entry.rider) {
      const set = RIVAL_POSES[entry.rider] || (RIVAL_POSES[entry.rider] = {});
      set[entry.pose || 'neutral'] = art;
      RIVAL_SETS = Object.keys(RIVAL_POSES).sort().map((k) => RIVAL_POSES[k]);
      ASSET_STATE.names.push('rider_' + entry.rider + '_' + (entry.pose || 'neutral'));
      return;
    }
    RIDERS.push(art); ASSET_STATE.names.push('rider_' + RIDERS.length); return;
  }
  if (kind === 'rider_pose') { POSES[entry.pose] = art; ASSET_STATE.names.push('pose_' + entry.pose); return; }
  if (kind === 'building') { BLDS.push(art.tex); ASSET_STATE.names.push('bld_' + (entry.name || BLDS.length)); return; }
  if (kind === 'traffic') { CARS.push(art.tex); ASSET_STATE.names.push('car_' + (entry.name || CARS.length)); return; }
  if (kind === 'pedestrian') { PEDS.push(art.tex); ASSET_STATE.names.push('ped_' + (entry.name || PEDS.length)); return; }
  ASSET_STATE.failed.push((entry.file || '?') + ': unknown kind ' + kind);
}

async function loadAssets() {
  for (const m of ART_MANIFESTS) {
    const seen = {};
    let list;
    try {
      const r = await fetch(AU('assets/' + m.dir + m.file));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      list = await r.json();
    } catch (e) {
      ASSET_STATE.failed.push(m.file + ': ' + (e && e.message ? e.message : e));
      continue;
    }
    ASSET_STATE.manifest = true;
    if (!Array.isArray(list)) list = list.assets || [];
    await Promise.all(list.map((entry) => new Promise((res) => {
      // prefer the larger of a duplicated surface pair
      const key = (entry.kind || '') + ':' + (entry.name || entry.pose || entry.file);
      if (entry.kind === 'surface' && entry.name !== 'cliff_face' && seen[entry.name]) return res();
      seen[entry.name] = true;
      const img = new Image();
      img.onload = () => {
        try { applyEntry(entry, m.dir, img); ASSET_STATE.loaded++; }
        catch (e) { ASSET_STATE.failed.push((entry.file || key) + ': ' + (e && e.message ? e.message : e)); }
        res();
      };
      img.onerror = () => { ASSET_STATE.failed.push((entry.file || key) + ': image failed'); res(); };
      img.src = AU('assets/' + m.dir + entry.file);
    })));
  }
  ROCK_FACES.sort((x, y) => x.file.localeCompare(y.file));
}
loadAssets();

const quadMesh = (() => {
  const m = new Mesh();
  m.quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0], [0, 0, 1],
    [[0, 1], [1, 1], [1, 0], [0, 0]], [1, 1, 1]);
  return m.upload();
})();
const groundQuad = (() => {
  const m = new Mesh();
  m.quad([-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5], [0, 1, 0],
    [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1]);
  return m.upload();
})();
const screenQuad = (() => {
  const m = new Mesh();
  m.quad([-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [0, 0, 1],
    [[0, 1], [1, 1], [1, 0], [0, 0]], [1, 1, 1]);
  return m.upload();
})();

/* ----------------------------------------------------------- track model */
// Chain of segments: per-segment curvature (shear) and height. Hills are real.
/* the road comes from the game: curveAt/hillAt at a distance, integrated exactly the
   way the canvas renderer integrates it, so the bend you see is the bend you steer. */
const roadMeshDyn = new Mesh().upload(true);
const vergeMeshDyn = new Mesh().upload(true);
const leftVergeMeshDyn = new Mesh().upload(true);
const paintMeshDyn = new Mesh().upload(true);
let whiteTex = tex2d(4, 4, (c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); }, { quant: false });
function buildRoad(dist, playerX) {
  const m = new Mesh();
  const N = CFG.nodes, L = CFG.segLen, half = CFG.roadW / 2;
  let X = 0, hd = 0, prevD = 0;
  /* the camera lags the rider's lane by a quarter, capped: that trailing camera is
     what makes the bike read as moving, not a bob on the sprite (retail camera) */
  const pX = Math.max(-1.15, Math.min(1.15, playerX * BRIDGE.ROAD_HALF * 0.25));
  const camH = BRIDGE.hillAt(dist - BRIDGE.CAM_BACK);
  const nodes = [];
  for (let i = 0; i < N; i++) {
    const d = i * L;
    const ds = d - prevD; prevD = d;
    const s0 = dist - BRIDGE.CAM_BACK + d;
    hd += BRIDGE.curveAt(s0) * BRIDGE.CURVE_K * ds;
    X += hd * ds;
    nodes.push({ x: X - pX, y: BRIDGE.hillAt(s0) - camH, z: -(d + 0.0001), i: i });
  }
  const vlen = 6.5; // metres per texture repeat along the road
  for (let i = 0; i < N - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const va = -(i * L) / vlen, vb = -((i + 1) * L) / vlen;
    // a strip is a horizontal quad: shear, do not rotate (Out Run style)
    m.quad([a.x - half, a.y, a.z], [a.x + half, a.y, a.z],
           [b.x + half, b.y, b.z], [b.x - half, b.y, b.z], [0, 1, 0],
      [[0, va], [1.7, va], [1.7, vb], [0, vb]], [1, 1, 1]);
  }
  // verges (separate mesh, own ground texture)
  const vm = new Mesh();
  const vml = new Mesh();
  for (let i = 0; i < N - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const va = -(i * L) / 8, vb = -((i + 1) * L) / 8;
    const lw = S.coast ? 2.5 : 5;                     // paved shoulder against the cliff (reference: ~2.5 m)
    const lt = [1, 1, 1];
    const lv = S.coast ? -(i * L) / 2.6 : va, lvb = S.coast ? -((i + 1) * L) / 2.6 : vb;
    vml.quad([a.x - half - lw, a.y - 0.06, a.z], [a.x - half, a.y - 0.06, a.z],
           [b.x - half, b.y - 0.06, b.z], [b.x - half - lw, b.y - 0.06, b.z], [0, 1, 0],
      [[0, lv], [1.6, lv], [1.6, lvb], [0, lvb]], lt);
    vm.quad([a.x + half, a.y - 0.06, a.z], [a.x + half + 5, a.y - 0.06, a.z],
           [b.x + half + 5, b.y - 0.06, b.z], [b.x + half, b.y - 0.06, b.z], [0, 1, 0],
      [[0, va], [1.6, va], [1.6, vb], [0, vb]], [1, 1, 1]);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, roadMeshDyn.buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.v), gl.DYNAMIC_DRAW);
  roadMeshDyn.count = m.v.length / 11;
  roadMeshDyn.tris = m.v.length / 33;
  // paint as real road-space quads: no texture magnification, no stair-stepping
  const pm = new Mesh();
  /* paint colours are SOURCE values: the shader grades every lit surface on the way
     out. Measured on this mesh, render = 1.583 x source - 52.8 (the road texture's
     grade is steeper at 1.70 / -57.5 because it carries spec 0.30 and paint carries
     none), so these are the retail targets 213,180,70 and 209,201,205 inverted back
     through the paint's own grade, not the targets themselves. */
  const GOLD = [168 / 255, 147 / 255, 78 / 255];      // renders 213,180,70
  const EDGE = [165 / 255, 160 / 255, 163 / 255];     // renders 209,201,205
  /* centre: two stripes, each 0.19 m (2.1% of the 9.2 m road), centres at +/-0.21 m
     so the gap between them is 0.23 m (2.5%); pair footprint 0.61 m = 3.6x the old
     single 0.16 m line. edges: 0.30 m (3.2%), outer edge kept on the road edge and the growth taken inward. */
  const bands = [[-0.21, 0.19, GOLD], [0.21, 0.19, GOLD],
    [-half + 0.635, 0.30, EDGE], [half - 0.635, 0.30, EDGE]];
  for (let i = 0; i < N - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    bands.forEach((bd) => {
      const x0 = bd[0] - bd[1] / 2, x1 = bd[0] + bd[1] / 2;
      pm.quad([a.x + x0, a.y + 0.012, a.z], [a.x + x1, a.y + 0.012, a.z],
              [b.x + x1, b.y + 0.012, b.z], [b.x + x0, b.y + 0.012, b.z], [0, 1, 0],
        [[0, 0], [1, 0], [1, 1], [0, 1]], bd[2]);
    });
  }
  // dashed lane dividers (town scenes read as a multi-lane street)
  if (S.town) {
    const dash = [[-half / 2, 0.14], [half / 2, 0.14]];
    for (let i = 0; i < N - 1; i++) {
      if (((i * L) % 9) > 4.2) continue;
      const a = nodes[i], b = nodes[i + 1];
      dash.forEach((bd) => {
        const x0 = bd[0] - bd[1] / 2, x1 = bd[0] + bd[1] / 2;
        pm.quad([a.x + x0, a.y + 0.012, a.z], [a.x + x1, a.y + 0.012, a.z],
                [b.x + x1, b.y + 0.012, b.z], [b.x + x0, b.y + 0.012, b.z], [0, 1, 0],
          [[0, 0], [1, 0], [1, 1], [0, 1]], [0.88, 0.88, 0.84]);
      });
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, paintMeshDyn.buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pm.v), gl.DYNAMIC_DRAW);
  paintMeshDyn.count = pm.v.length / 11;
  paintMeshDyn.tris = pm.v.length / 33;
  gl.bindBuffer(gl.ARRAY_BUFFER, leftVergeMeshDyn.buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vml.v), gl.DYNAMIC_DRAW);
  leftVergeMeshDyn.count = vml.v.length / 11;
  leftVergeMeshDyn.tris = vml.v.length / 33;
  gl.bindBuffer(gl.ARRAY_BUFFER, vergeMeshDyn.buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vm.v), gl.DYNAMIC_DRAW);
  vergeMeshDyn.count = vm.v.length / 11;
  vergeMeshDyn.tris = vm.v.length / 33;
  return nodes;
}

/* --------------------------------------------------------------- scenes */
let fogCol = [0.86, 0.88, 0.86];
/* the live game is one coast world: cliff on the left, sea wall and water on the right */
const S = { coast: true, town: false, fogNear: 90, fogFar: 330 };

// The reference is 4:3. Keeping the vertical FOV fixed at 2.16:1 hands the player a
// much wider horizontal field, so the road reads as a grey expanse. FOVMODE picks the
// correction: 0 = fixed vertical (old), 1 = partial compensation, 2 = hold the 4:3
// horizontal field exactly.
const FOVMODE = +(new URLSearchParams(location.search).get('fov') || 0);
const REF_ASPECT = 4 / 3;
function focalFor(aspect) {
  if (FOVMODE === 0) return CFG.focal;
  if (FOVMODE === 1) return CFG.focal * Math.sqrt((aspect * aspect + 1) / (REF_ASPECT * REF_ASPECT + 1));
  return aspect / (REF_ASPECT / CFG.focal);
}

function renderFrame() {
  stat.calls = 0; stat.tris = 0;
  const CW = W, CH = H;
  if (FBO) { gl.bindFramebuffer(gl.FRAMEBUFFER, FBO.fb); W = NW; H = NH; }
  gl.viewport(0, 0, W, H);
  gl.enable(gl.DEPTH_TEST);
  if (SKY && SKY.bottom) gl.clearColor(SKY.bottom[0], SKY.bottom[1], SKY.bottom[2], 1);
  else gl.clearColor(fogCol[0], fogCol[1], fogCol[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const eye = [0, CFG.camH, 0];
  const view = lookAt(eye, [0, CFG.camH, -60], [0, 1, 0]);
  gl.uniformMatrix4fv(U.uView, false, view);
  gl.uniform1f(U.uFocal, focalFor(W / H));
  gl.uniform1f(U.uWarpK, CFG.warpK);
  gl.uniform1f(U.uWarpD, CFG.warpD);
  gl.uniform1f(U.uNear, 0.1);
  gl.uniform1f(U.uFar, 500);
  gl.uniform1f(U.uAspect, W / H);
  gl.uniform1f(U.uShiftY, 1 - 2 * CFG.horizon);
  gl.uniform1f(U.uScreen, 0);
  gl.uniform3fv(U.uEye, eye);
  gl.uniform3fv(U.uLight, [0.52, 0.86, 0.36]);
  gl.uniform3fv(U.uFogCol, fogCol);
  gl.uniform1f(U.uFogNear, S.fogNear);
  gl.uniform1f(U.uFogFar, S.fogFar);

  gl.disable(gl.DEPTH_TEST);
  gl.depthMask(false);
  gl.uniformMatrix4fv(U.uView, false, mat4());      // screen space: no view transform
  gl.uniform1f(U.uShiftY, 0);
  gl.uniform1f(U.uScreen, 1);
  gl.uniformMatrix4fv(U.uModel, false, mat4());
  gl.uniformMatrix3fv(U.uNrm, false, normalMat(mat4()));
  gl.uniform1f(U.uFogNear, 1e8); gl.uniform1f(U.uFogFar, 1e9);
  if (SKY) {
    const bf = CFG.horizon;                 // the band runs from the top edge to the horizon row
    const bandMesh = (() => {
      const m2 = new Mesh();
      m2.quad([-1, 1 - 2 * (bf + 1 / H), 0], [1, 1 - 2 * (bf + 1 / H), 0], [1, 1, 0], [-1, 1, 0], [0, 0, 1],
        [[0, 1], [1, 1], [1, 0], [0, 0]], [1, 1, 1]);
      return m2.upload();
    })();
    draw(bandMesh, SKY.tex, mat4(), { unlit: 1, alphaTest: 0, screen: 1 });
    SKY.clouds.forEach((cl) => {
      const cx3 = cl.fx * 2 - 1;
      const cy = Math.max(cl.h * 1.15, Math.min(bf - cl.h * 1.15, cl.fy * bf));
      const cy3 = 1 - 2 * cy;
      const hw = cl.w, hh = cl.h * (H / 480) * (480 / H);
      const m2 = new Mesh();
      m2.quad([cx3 - hw, cy3 - hh, 0], [cx3 + hw, cy3 - hh, 0], [cx3 + hw, cy3 + hh, 0], [cx3 - hw, cy3 + hh, 0],
        [0, 0, 1], [[0, 1], [1, 1], [1, 0], [0, 0]], [1, 1, 1]);
      draw(m2.upload(), cl.tex, mat4(), { unlit: 1, alphaTest: 0.5, screen: 1 });
    });
  } else {
    draw(screenQuad, skyTex, mat4(), { unlit: 1, alphaTest: 0 });
  }
  gl.uniform1f(U.uFogNear, S.fogNear); gl.uniform1f(U.uFogFar, S.fogFar);
  gl.uniformMatrix4fv(U.uView, false, view);
  gl.uniform1f(U.uShiftY, 1 - 2 * CFG.horizon);
  gl.uniform1f(U.uScreen, 0);
  gl.depthMask(true);
  gl.enable(gl.DEPTH_TEST);

  // sprite batcher: one mesh (one draw call) per texture instead of one per sprite
  const SB = (() => {
    const map = new Map();
    function get(tex, opts) {
      let e = map.get(tex);
      if (!e) { e = { mesh: new Mesh(), opts: opts }; map.set(tex, e); }
      return e.mesh;
    }
    return {
      cel(tex, nodeIdx, lat, widthM, heightM, opts) {
        opts = opts || {};
        /* THE SPRITE GOES WHERE THE THING IS. The road nodes are laid out from the
           CAMERA (node i sits at view z -i*segLen, and the bike is CAM_BACK in front of
           the lens at view z -CAM_BACK), but this used to be called with the object's
           distance from the BIKE and then drawn at the node's z - two different origins
           2.6 m apart, rounded to the nearest 6.5 m segment. So a car level with the
           player landed on the camera plane and was never drawn, and every sprite sat
           2.6 m too far away. opts.dz is the object's true distance from the bike. */
        const dzTrue = (opts.dz === undefined) ? -nodes[Math.min(Math.round(nodeIdx), nodes.length - 1)].z : opts.dz;
        const ni = Math.max(0, Math.min(nodes.length - 1, Math.round((dzTrue + BRIDGE.CAM_BACK) / CFG.segLen)));
        const n = nodes[ni];
        if (!n) return;
        /* MINIMUM APPARENT SIZE. At 480 wide a real car is 4 px at 60 m and 8 px at 29 m,
           which at 180 km/h is 0.57 s of warning - you cannot avoid what you cannot see.
           Sprite-era games drew distant objects oversized for exactly this reason; this is
           the same trick, capped so nothing looks wrong up close. */
        const dz = Math.max(1, dzTrue);
        /* capped at 2.6 m: a car can be drawn a little wider than life so it reads sooner,
           but never wider than a lane, which is what an uncapped clamp did - at 200 m it
           drew a car wider than the road itself. */
        const minW = Math.min(dz * 0.045, 2.6), minH = Math.min(dz * 0.035, 2.0);
        const wM = Math.max(widthM, minW), hM = Math.max(heightM, minH);
        const x = n.x + lat, y = n.y + (opts.yOff || 0), z = -(dzTrue + BRIDGE.CAM_BACK), w = wM, h = hM;
        /* A knocked-out rider tumbles: the sprite is a billboard, so a rotation in the
           x/y plane is a rotation on screen. Rotate the four corners about the tyre
           contact (bottom centre) so the bike pivots where it touches the road. */
        const ra = opts.rot || 0;
        let p0 = [x - w / 2, y], p1 = [x + w / 2, y], p2 = [x + w / 2, y + h], p3 = [x - w / 2, y + h];
        if (ra) {
          const ca = Math.cos(ra), sa = Math.sin(ra);
          const rotp = (px, py) => { const dx = px - x, dy = py - y;
            return [x + dx * ca - dy * sa, y + dx * sa + dy * ca]; };
          p0 = rotp(p0[0], p0[1]); p1 = rotp(p1[0], p1[1]); p2 = rotp(p2[0], p2[1]); p3 = rotp(p3[0], p3[1]);
        }
        get(tex, { alphaTest: opts.alphaTest === undefined ? 0.4 : opts.alphaTest }).quad(
          [p0[0], p0[1], z], [p1[0], p1[1], z], [p2[0], p2[1], z], [p3[0], p3[1], z],
          [0, 0, 1], [[0, 1], [1, 1], [1, 0], [0, 0]], [1, 1, 1]);
      },
      celAt(tex, x, y, z, w, h, opts) {
        opts = opts || {};
        get(tex, { alphaTest: opts.alphaTest === undefined ? 0.4 : opts.alphaTest }).quad(
          [x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z],
          [0, 0, 1], [[0, 1], [1, 1], [1, 0], [0, 0]], [1, 1, 1]);
      },
      blob(nodeIdx, lat, w, d) {
        const n = nodes[Math.min(Math.round(nodeIdx), nodes.length - 1)];
        if (!n) return;
        const x = n.x + lat, y = n.y + 0.02, z = n.z;
        get(shadowTex, { alphaTest: 0.01, unlit: 1, blend: 1 }).quad(
          [x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2],
          [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2],
          [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1]);
      },
      flush() {
        map.forEach((e, tex) => {
          if (!e.mesh.v.length) return;
          const mesh = e.mesh.upload();
          gl.uniformMatrix4fv(U.uModel, false, I);
          gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
          draw(mesh, tex, I, e.opts);
        });
      },
    };
  })();
  function cel(tex, nodeIdx, lat, widthM, heightM, opts) { SB.cel(tex, nodeIdx, lat, widthM, heightM, opts); }
  const nodes = buildRoad(FR.dist, FR.playerX);
  const I = mat4();
  gl.uniformMatrix4fv(U.uModel, false, I);
  gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
  /* GUARD: BOTH verges draw from this one tile. They diverged once - the sea side was bound
     to concreteTex while the cliff side drew the tan - and the cream sea-side verge came
     back on v138 when this file was rebuilt from a stale copy. Never bind these two
     separately again: change vergeTile and both sides move together. */
  const vergeTile = S.coast ? (embankTex || groundTex) : concreteTex;
  /* ONE tint to put the shoulder at 78.7 so the wall-to-shoulder step is retail's 3.3.
     The whole terrain then sits a uniform ~3.6 under retail, which is one exposure decision
     rather than two surfaces pulling apart (طلب محمد) */
  const VERGE_TINT = [1.0756, 1.0756, 1.0756];
  const CLIFF_TINT = [1.1241, 1.1241, 1.1241];
  /* shoulder tracks its texture the way the terrain does: unlit path, one gentle
     directional term, no ambient floor, no contrast stretch, no floor clamp. A 81.4
     texture lands near 81.4 instead of being graded up to 86 (طلب محمد) */
  draw(leftVergeMeshDyn, vergeTile, I, { spec: 0.0, raw: 1, tint: VERGE_TINT });
  draw(vergeMeshDyn, vergeTile, I, { spec: 0.0, raw: 1, tint: VERGE_TINT });
  draw(roadMeshDyn, roadTex, I, { spec: 0.30 });
  /* the finish line: a checkered band across the road at the course end, drawn only when
     it is close enough to be seen. Value only - white and near-black, no new art. */
  if (FR.finishZ !== undefined) {
    const fdz = FR.finishZ - FR.dist;
    if (fdz > 1 && fdz < 260) {
      const fi = Math.max(0, Math.min(nodes.length - 2, Math.round(fdz / CFG.segLen)));
      const na = nodes[fi], nb = nodes[fi + 1];
      const fm = new Mesh();
      const RW = CFG.roadW / 2;
      const cols = 12, cw = (2 * RW) / cols;
      for (let c = 0; c < cols; c++) {
        const xa = na.x - RW + c * cw, xb = xa + cw;
        const col = (c % 2) ? [0.10, 0.10, 0.11] : [0.96, 0.96, 0.96];
        fm.quad([xa, na.y + 0.12, na.z], [xb, na.y + 0.12, na.z],
                [xb, nb.y + 0.12, nb.z], [xa, nb.y + 0.12, nb.z], [0, 1, 0],
          [[0, 0], [1, 0], [1, 1], [0, 1]], col);
      }
      draw(fm.upload(), whiteTex, I, { unlit: 1, spec: 0.0 });
    }
  }
  draw(paintMeshDyn, whiteTex, I, { spec: 0.0 });

  const half = CFG.roadW / 2;
  if (S.coast) {
    const wm = new Mesh();
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const va = -i * 0.4, vb = -(i + 1) * 0.4;
      wm.quad([a.x + half + 2.4, -1.1, a.z], [a.x + half + 420, -1.1, a.z],
              [b.x + half + 420, -1.1, b.z], [b.x + half + 2.4, -1.1, b.z], [0, 1, 0],
        [[0, va], [38, va], [38, vb], [0, vb]], [1, 1, 1]);
      wm.quad([a.x + half + 2.4, -0.2, a.z], [a.x + half + 2.4, 1.0, a.z],
              [b.x + half + 2.4, 1.0, b.z], [b.x + half + 2.4, -0.2, b.z], [-1, 0.1, 0],
        [[0, va], [0.4, va], [0.4, vb], [0, vb]], [1, 1, 1]);
    }
    const wmesh = wm.upload();
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    draw(wmesh, waterTex, I, { spec: 0.18, tint: [0.56, 0.62, 0.70] });
    // sea wall: a wall, not a fence. 0.45 m thick, cap overhanging 5 cm each side,
    // banded tile (cap / recess / ashlar / plinth) mapped V 0-1 over the full height,
    // tiling along U only, contact shadow at the base.
    const wallM = new Mesh();
    const capM = new Mesh();
    const wx0 = half + 2.4, wx1 = wx0 + 0.45, wyTop = 0.95, wyBase = -0.05;
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const ua = -(i * CFG.segLen) / 2.0, ub = -((i + 1) * CFG.segLen) / 2.0;
      wallM.quad([a.x + wx0, wyBase, a.z], [a.x + wx0, wyTop, a.z],
                 [b.x + wx0, wyTop, b.z], [b.x + wx0, wyBase, b.z], [-1, 0.1, 0],
        [[ua, 0], [ua, 1], [ub, 1], [ub, 0]], [1, 1, 1]);
      wallM.quad([a.x + wx1, wyBase, a.z], [a.x + wx1, wyTop, a.z],
                 [b.x + wx1, wyTop, b.z], [b.x + wx1, wyBase, b.z], [1, 0.1, 0],
        [[ua, 0], [ua, 1], [ub, 1], [ub, 0]], [0.55, 0.55, 0.60]);
      capM.quad([a.x + wx0 - 0.05, wyTop, a.z], [a.x + wx1 + 0.05, wyTop, a.z],
                [b.x + wx1 + 0.05, wyTop, b.z], [b.x + wx0 - 0.05, wyTop, b.z], [0, 1, 0],
        [[ua, 0.0], [ua, 0.09], [ub, 0.09], [ub, 0.0]], [1.0, 1.0, 1.0]);
      capM.quad([a.x + wx0 - 0.42, 0.012, a.z], [a.x + wx0, 0.012, a.z],
                [b.x + wx0, 0.012, b.z], [b.x + wx0 - 0.42, 0.012, b.z], [0, 1, 0],
        [[0, 0], [1, 0], [1, 1], [0, 1]], [1.0, 1.0, 1.0]);
    }
    // irregular cliff: three bands stepping back as they rise, uneven crest,
    // lit cap along the top edge so the skyline reads.
    const NF = Math.max(1, ROCK_FACES.length);
    const cliffMeshes = [];
    for (let k = 0; k < NF; k++) cliffMeshes.push(new Mesh());
    const blockLen = (k) => 5 + (k * 2) % 3;                 // 5, 7, 6, ...
    const faceOf = (i) => {                                   // walk blocks, cycle faces
      let n = 0, k = 0;
      while (true) { const L = blockLen(k); if (i < n + L) return k % NF; n += L; k++; }
    };
    let uAcc = 0;
    const crest = new Mesh();
    const ch = (i) => 15.0 + 4.2 * Math.sin(i * 0.33) + 3.0 * Math.sin(i * 0.11) + 2.2 * Math.sin(i * 0.047 + 1.3);
    const wob = (i) => -1.1 * Math.sin(i * 0.31) - 0.9 * Math.sin(i * 0.13) - 0.5 * Math.sin(i * 0.041 + 2.0);
    /* crest ridge: applied ONLY to the top band's upper edge and to the lip that sits on it,
       so the lower 80% of the wall is untouched and the surface really does not move (طلب محمد) */
    const ridge = (i) => 4.6 * Math.sin(i * 0.83 + 0.4) + 2.7 * Math.sin(i * 0.37 + 2.2);
    const bands = [[0.0, 0.52, 0.0, 0.0], [0.52, 0.80, 0.0, 2.4], [0.80, 1.0, 2.4, 5.4]];
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      if (i === 0) uAcc = 0;
      const fi = faceOf(i);
      /* one use across the whole wall, DERIVED not halved: the varying step sums to
       0.86..1.14 x base per segment, so base = 1 / sum(0.86 + 0.28|sin cos|) over the
       32 segments = 0.032129. At the old 0.135 the sum was 4.06, i.e. FOUR uses, not two. */
      const uStep = 0.064258 * (0.86 + 0.28 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.53)));
      const va = -uAcc, vb = -(uAcc + uStep);
      uAcc += uStep;                                 // varying step: the 12 m period stops reading
      const ha = ch(i), hb = ch(i + 1);
      const xa = a.x - half - 2.7 + wob(i), xb = b.x - half - 2.7 + wob(i + 1);
      bands.forEach((bd, bi) => {
        const t0 = bd[0], t1 = bd[1], o0 = bd[2], o1 = bd[3];
        const jit = bi * 0.55 * Math.sin(i * 0.9 + bi);   // each band breaks its own way
        const rgA = bi === 2 ? ridge(i) : 0, rgB = bi === 2 ? ridge(i + 1) : 0;
        const v0 = ha * t0 / 14.8, v1 = (ha * t1 + rgA) / 14.8, v1b = (hb * t1 + rgB) / 14.8;
        const mrr = i % 2 === 1;                      // mirror alternate segments
        const uL = mrr ? vb : va, uR = mrr ? va : vb;
        cliffMeshes[fi].quad(
          [xa - o0 + jit, a.y - 0.4 + ha * t0, a.z], [xa - o1 + jit, a.y - 0.4 + ha * t1 + rgA, a.z],
          [xb - o1 + jit, b.y - 0.4 + hb * t1 + rgB, b.z], [xb - o0 + jit, b.y - 0.4 + hb * t0, b.z], [1, 0.1, 0],
          [[uL, v0], [uL, v1], [uR, v1b], [uR, v0]],
          bi === 0 ? [1.0, 1.0, 1.0] : bi === 1 ? [1.0, 1.0, 1.0] : [1.0, 1.0, 1.0]);
      });
      cliffMeshes[fi].quad(
        [xa, a.y - 0.42, a.z], [xa, a.y - 0.42 + ha * 0.16, a.z],
        [xb, b.y - 0.42 + hb * 0.16, b.z], [xb, b.y - 0.42, b.z], [1, 0.1, 0],
        [[va, 0], [va, 0.2], [vb, 0.2], [vb, 0]], [1.0, 1.0, 1.0]);
      // broken rock lip along the top edge so the skyline is not a clean ramp
      const ex1 = 1.4 + 2.6 * Math.abs(Math.sin(i * 0.7)) + 1.1 * Math.abs(Math.sin(i * 2.3));
      const ex2 = 1.4 + 2.6 * Math.abs(Math.sin((i + 1) * 0.7)) + 1.1 * Math.abs(Math.sin((i + 1) * 2.3));
      const rg1 = ridge(i), rg2 = ridge(i + 1);
      crest.quad(
        [xa - 5.4, a.y - 0.4 + ha + rg1, a.z], [xa - 5.9, a.y - 0.4 + ha + rg1 + ex1, a.z],
        [xb - 5.9, b.y - 0.4 + hb + rg2 + ex2, b.z], [xb - 5.4, b.y - 0.4 + hb + rg2, b.z], [1, 0.2, 0],
        [[va, 0], [va, ex1 / 12], [vb, ex2 / 12], [vb, 0]], [1.0, 1.0, 1.0]);
      crest.quad(
        [xa - 5.4, a.y - 0.4 + ha + rg1, a.z], [xa - 8.0, a.y - 0.1 + ha + rg1 + 0.9, a.z],
        [xb - 8.0, b.y - 0.1 + hb + rg2 + 0.9, b.z], [xb - 5.4, b.y - 0.4 + hb + rg2, b.z], [0, 1, 0.4],
        [[va, 0], [va, 0.6], [vb, 0.6], [vb, 0]], [1.0, 1.0, 1.0]);
    }
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    cliffMeshes.forEach((m, k) => {
      if (!m.v.length) return;
      draw(m.upload(), ROCK_FACES[k] ? ROCK_FACES[k].art.tex : rockTex, I, { raw: 1, tint: CLIFF_TINT });
    });
    // scrub along the crest so the skyline is broken, not a straight edge
    for (let i = 3; i < nodes.length - 2; i += 5) {
      const n = nodes[i];
      const cx2 = n.x - half - 2.0 + wob(i) - 5.0 - ((i * 7) % 3);
      if (false && foliageTex) SB.celAt(foliageTex, cx2 - 2.0, n.y - 0.4 + ch(i) - 0.3, n.z, 5.0 + (i % 3) * 1.4, 1.5);
    }
    const cliff2 = new Mesh();
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const va = -i * 0.42, vb = -(i + 1) * 0.42;
      const ha2 = ch(i) * 1.45 + 3.0, hb2 = ch(i + 1) * 1.45 + 3.0;
      cliff2.quad(
        [a.x - half - 12.0 + wob(i) * 2, a.y - 0.4, a.z], [a.x - half - 15.0 + wob(i) * 2, a.y - 0.4 + ha2, a.z],
        [b.x - half - 15.0 + wob(i + 1) * 2, b.y - 0.4 + hb2, b.z], [b.x - half - 12.0 + wob(i + 1) * 2, b.y - 0.4, b.z],
        [1, 0.1, 0], [[va, 0], [va, ha2 / 12], [vb, hb2 / 12], [vb, 0]], [0.70, 0.70, 0.72]);
    }
    const cliff2Mesh = cliff2.upload();
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    draw(cliff2Mesh, rockTex, I, {});
    const crestMesh = crest.upload();
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    draw(crestMesh, rockTex, I, {});
    const wallMesh = wallM.upload();
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    draw(wallMesh, wallTex || concreteTex, I, { tint: [1.9, 1.9, 1.95] });
    const capMesh = capM.upload();
    draw(capMesh, concreteTex, I, {});
    /* the strip between the shoulder and the cliff foot rendered nothing at all, which is
       why it read as a black hole. Ground it with the shadow-rock tile. */
    const shelfM = new Mesh();
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const va = -(i * CFG.segLen) / 2.4, vb = -((i + 1) * CFG.segLen) / 2.4;
      shelfM.quad([a.x - half - 1.38, a.y - 0.07, a.z], [a.x - half - 7.2, a.y - 0.34, a.z],
                  [b.x - half - 7.2, b.y - 0.34, b.z], [b.x - half - 1.38, b.y - 0.07, b.z], [0, 1, 0],
        [[0, va], [2.4, va], [2.4, vb], [0, vb]], [1, 1, 1]);
    }
    draw(shelfM.upload(), shadowRockTex || rockTex, I, { unlit: 1, spec: 0.0 });
    /* contact shadow where the tan meets the rock: the retail frame has 2-3 px of it at
       drawn scale and it is the cue that makes the strip read as ground, not as beach.
       Value only - no new structure, no new colour. */
    const csM = new Mesh();
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const va = -(i * CFG.segLen) / 2.4, vb = -((i + 1) * CFG.segLen) / 2.4;
      csM.quad([a.x - half - 2.52, a.y + 0.012, a.z], [a.x - half - 2.70, a.y + 0.012, a.z],
               [b.x - half - 2.70, b.y + 0.012, b.z], [b.x - half - 2.52, b.y + 0.012, b.z], [0, 1, 0],
        [[0, va], [1, va], [1, vb], [0, vb]], [1, 1, 1]);
    }
    draw(csM.upload(), whiteTex, I, { unlit: 1, tint: [0.30, 0.27, 0.24] });
    /* guardrail on the sea wall: beam plus a post every four segments */
    if (railTex) {
      const railM = new Mesh();
      for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i], b = nodes[i + 1];
        const ua = -(i * CFG.segLen) / 1.2, ub = -((i + 1) * CFG.segLen) / 1.2;
        railM.quad([a.x + half + 2.30, 0.98, a.z], [a.x + half + 2.30, 1.38, a.z],
                   [b.x + half + 2.30, 1.38, b.z], [b.x + half + 2.30, 0.98, b.z], [-1, 0.1, 0],
          [[ua, 0], [ua, 1], [ub, 1], [ub, 0]], [1, 1, 1]);
        if (i % 4 === 0) {
          /* a post, not a wall: 0.3 m along the road, not the whole segment */
          const pz = a.z, pz2 = a.z + 0.3;
          railM.quad([a.x + half + 2.26, 0.10, pz], [a.x + half + 2.26, 0.98, pz],
                     [a.x + half + 2.26, 0.98, pz2], [a.x + half + 2.26, 0.10, pz2], [-1, 0, 0],
            [[ua, 0], [ua, 0.5], [ua + 0.09, 0.5], [ua + 0.09, 0]], [1, 1, 1]);
        }
      }
      draw(railM.upload(), railTex, I, { unlit: 1 });
    }
  }

  function celDirect(tex, nodeIdx, lat, widthM, heightM, opts) {
    opts = opts || {};
    const n = nodes[Math.min(Math.round(nodeIdx), nodes.length - 1)];
    if (!n) return;
    const m = mul(translate(n.x + lat, n.y + (opts.yOff || 0), n.z), scaleM(widthM, heightM, 1));
    gl.uniformMatrix4fv(U.uModel, false, m);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(m));
    draw(quadMesh, tex, m, { alphaTest: opts.alphaTest === undefined ? 0.4 : opts.alphaTest });
  }
  function blob(nodeIdx, lat, w, d) { SB.blob(nodeIdx, lat, w, d); }

  if (S.town) {
    // one street tree on the sidewalk every other block
    for (let i = 5; i < nodes.length - 1; i += 5) {
      const th = 6.6 + ((i * 7) % 3) * 0.7;
      cel(treeTex, i, (i % 16 < 8 ? 1 : -1) * (half + 1.5), th * (97 / 96), th);
      blob(i, (i % 16 < 8 ? 1 : -1) * (half + 1.5), 3.4, 3.4);
    }
  } else if (S.coast) {
    // coast has rock on one side and sea on the other: nothing to stand a palm on
  } else {
    for (let i = 3; i < nodes.length - 1; i += 4) {
      const h = 6.4 + ((i * 11) % 3) * 0.7;
      cel(palmTex, i, -(half + 3.4), h * 0.542, h);
    }
  }
  if (S.coast) {
    // the old guard posts had no rail between them and read as a row of sticks;
    // the parapet carries the edge now, so they are gone.
  }
  /* rivals and traffic, placed in the same road space the simulation uses:
     o.x is lateral in road halves, o.z is world distance. */
  const R = RIDERS.length ? RIDERS : RIDERS_FALLBACK;
  const REACH = CFG.nodes * CFG.segLen - 8;
  /* nearest depth a sprite is drawn at, measured from the bike. The lens is CAM_BACK
     behind the bike and nothing closer than 2 m to the lens projects sanely, so the
     drawable floor is -(CAM_BACK - 2). */
  const NEAR_DZ = (function () {
    const v = new URLSearchParams(location.search).get('near');
    return v === null ? -(BRIDGE.CAM_BACK - 2.0) : Number(v);
  })();
  (FR.objects || []).forEach((o) => {
    const dz = o.z - FR.dist;
    if (!(dz > NEAR_DZ && dz < REACH)) return;
    const idx = dz / CFG.segLen;
    const lat = o.x * BRIDGE.ROAD_HALF;
    if (o.kind === 'car') {
      const tex = CARS.length ? CARS[Math.abs((o.color || '').length) % CARS.length] : carA;
      /* DRAWN AT THE SIZE IT HITS AT. The collision box is motocore DIMS
         (sedan 1.92, van 2.15, truck 2.70) but every kind used to be drawn 1.88 wide,
         so 41 cm of a truck was never on screen and a player who steered by the
         picture was hit by paint he could not see. Take the width from the same
         dims the hitbox uses, so the two cannot drift apart again. */
      /* the ART width. Retail's box is narrower than its cars (a 1.18 m box against up
         to 2.70 m of truck), so the drawn width comes from `art`, never from the box. */
      const cdims = (window.iaMotoCore && window.iaMotoCore.dimsOf)
        ? window.iaMotoCore.dimsOf(o.ctype || 'sedan') : null;
      const cw = (cdims && (cdims.art || cdims.w)) || 1.92;
      cel(tex, idx, lat, cw, 1.45, { dz: dz });
      blob(idx, lat, Math.max(2.4, cw + 0.5), 3.6);
    } else {
      const li = Math.max(0, Math.min(4, 2 + Math.round(Math.max(-0.6, Math.min(0.6, o.lean || 0)) * 2.5)));
      const k = (Math.abs((o.color || 'x').length) * 5 + li) % R.length;
      /* rivals get the same three cels, picked by their own speed, hard cut */
      const rkmh = (o.kmh === undefined ? (FR.speed || 0) : o.kmh);
      const rp = rkmh < 18 ? 'wheelie' : (rkmh > 95 ? 'tuck' : 'neutral');
      const set = RIVAL_SETS.length ? RIVAL_SETS[k % RIVAL_SETS.length] : null;
      const rcel = set ? (set[rp] || set.neutral) : R[k];
      /* the knockback the 2D path always had and the GL path dropped: a hit rider
         leans off the hit, a knocked-out one tumbles away and lifts off the road */
      let rrot = (o.hitDir || 1) * (o.wob || 0) * 0.5;
      let rlift = 0;
      if (o.state === 'ko') {
        const kk = Math.min(1, (o.hitT || 0) / 1.15);
        rrot = (o.hitDir || 1) * kk * kk * 2.1;
        rlift = Math.sin(Math.min(1, kk * 1.15) * Math.PI) * 2.30 * 0.30;
      }
      if (rcel) cel(rcel.tex, idx, lat, 1.45, 2.30, { dz: dz, rot: rrot, yOff: rlift });
      blob(idx, lat, 1.5, 2.5);
    }
  });

  if (S.town) {
    // kerb line + street furniture: the pavement was bare and the street read empty
    const kerb = new Mesh();
    const lamps = new Mesh();
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      [-1, 1].forEach((side) => {
        const kx = side * (half + 0.02), kw = side * 0.34;
        kerb.quad([a.x + kx, a.y + 0.14, a.z], [a.x + kx + kw, a.y + 0.14, a.z],
                  [b.x + kx + kw, b.y + 0.14, b.z], [b.x + kx, b.y + 0.14, b.z], [0, 1, 0],
          [[0, 0], [1, 0], [1, 1], [0, 1]], [0.56, 0.55, 0.53]);
        kerb.quad([a.x + kx, a.y, a.z], [a.x + kx, a.y + 0.14, a.z],
                  [b.x + kx, b.y + 0.14, b.z], [b.x + kx, b.y, b.z], [-side, 0, 0],
          [[0, 0], [1, 0], [1, 1], [0, 1]], [0.40, 0.39, 0.38]);
      });
      if (i % 5 === 0) {
        [-1, 1].forEach((side) => {
          const n = nodes[i], lx = n.x + side * (half + 0.45);
          lamps.quad([lx - 0.09, n.y, n.z], [lx + 0.09, n.y, n.z],
                     [lx + 0.09, n.y + 5.2, n.z], [lx - 0.09, n.y + 5.2, n.z], [0, 0, 1],
            [[0, 0], [1, 0], [1, 1], [0, 1]], [0.24, 0.25, 0.27]);
          lamps.quad([lx - side * 0.7, n.y + 5.0, n.z], [lx, n.y + 5.0, n.z],
                     [lx, n.y + 5.35, n.z], [lx - side * 0.7, n.y + 5.35, n.z], [0, 0, 1],
            [[0, 0], [1, 0], [1, 1], [0, 1]], [0.24, 0.25, 0.27]);
        });
      }
      if (i % 7 === 3) {
        [-1, 1].forEach((side) => {
          const n = nodes[i], bx = n.x + side * (half + 1.0);
          lamps.quad([bx - 0.25, n.y, n.z], [bx + 0.25, n.y, n.z],
                     [bx + 0.25, n.y + 0.95, n.z], [bx - 0.25, n.y + 0.95, n.z], [0, 0, 1],
            [[0, 0], [1, 0], [1, 1], [0, 1]], [0.34, 0.36, 0.34]);
        });
      }
    }
    // street props: one every 6.5 m along each pavement, alternating type, never two the same
    const ORDER = ['lamp', 'bin', 'bollard', 'bench', 'sign', 'bollard', 'bin'];
    const PH = { lamp: 4.6, bin: 0.95, bollard: 0.95, bench: 0.9, sign: 2.5 };
    const PA = { lamp: 8 / 64, bin: 11 / 18, bollard: 6 / 18, bench: 24 / 14, sign: 12 / 40 };
    for (let i = 2; i < nodes.length - 2; i++) {
      const n = nodes[i], t = ORDER[i % ORDER.length];
      if (!PROPS[t]) continue;
      const side = (i % 2 === 0) ? -1 : 1;
      const h = PH[t], w = h * PA[t];
      SB.celAt(PROPS[t].tex, n.x + side * (half + 1.05), n.y, n.z, w, h, { alphaTest: 0.45 });
    }
    const kerbMesh = kerb.upload();
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    draw(kerbMesh, kerbTex || whiteTex, I, { spec: 0.0 });
    const lampMesh = lamps.upload();
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    draw(lampMesh, whiteTex, I, { spec: 0.0 });

    // pavement from the road edge back under the buildings: no gap, no white seam
    const pave = new Mesh();
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const va = -(i * CFG.segLen) / 8, vb = -((i + 1) * CFG.segLen) / 8;
      [-1, 1].forEach((side) => {
        const GW = 420;                                    // ground reaches the horizon, no void under the rows
        pave.quad([a.x + side * half, a.y - 0.07, a.z], [a.x + side * (half + GW), a.y - 0.07, a.z],
                  [b.x + side * (half + GW), b.y - 0.07, b.z], [b.x + side * half, b.y - 0.07, b.z],
                  [0, 1, 0], [[0, va], [GW / 4, va], [GW / 4, vb], [0, vb]], [0.70, 0.69, 0.66]);
      });
    }
    const paveMesh = pave.upload();
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    draw(paveMesh, groundTex, I, { spec: 0.0 });
  }
  if (S.town && BLDS.length) {
    // two staggered rows per block so the street reads as a continuous wall
    for (let i = 1; i < nodes.length - 2; i += 3) {
      const n = nodes[i];
      [-1, 1].forEach((side) => {
        for (let row = 0; row < 2; row++) {
          const seed = i * 7 + (side > 0 ? 3 : 11) + row * 5;
          const w = 5.6 + (seed * 13) % 3;
          const x = n.x + side * (half + 0.6 + w / 2 + row * 3.2);
          const z = n.z - 1.5 - row * 5.5;
          const bIdx = (seed * 5 + row * 2) % BLDS.length;   // variety, not one facade everywhere
          SB.celAt(BLDS[bIdx], x, n.y - 0.07, z, w, w, { alphaTest: 0.5 });
        }
      });
    }
  } else if (S.town) {
    const bm = new Mesh();
    const tints = [[1, 1, 1], [0.82, 0.88, 0.96], [1.0, 0.92, 0.80], [0.90, 0.98, 0.90], [1.0, 1.0, 0.94]];
    const bms = [new Mesh(), new Mesh(), new Mesh()];
    const awn = new Mesh();
    for (let i = 2; i < nodes.length - 1; i += 3) {
      const n = nodes[i];
      [-1, 1].forEach((side) => {
        const seed = i * 7 + (side > 0 ? 3 : 11);
        const h = 5.5 + (seed * 37) % 6;
        const w = 16 + (seed * 13) % 8;
        const d = 9 + (seed * 17) % 7;
        const tint = tints[seed % tints.length];
        const cx = n.x + side * (half + 3.0 + w / 2);
        const bm = bms[seed % 3];
        bm.box(cx, n.y + h / 2, n.z - 4, w, h, d, tint);
        bm.box(cx, n.y + h + 0.5, n.z - 4, w + 0.7, 1.0, d + 0.7, [tint[0] * 0.86, tint[1] * 0.86, tint[2] * 0.86]);
        if (seed % 3 === 0) bm.box(cx + side * -1.5, n.y + h + 2.2, n.z - 4, w * 0.42, 2.4, d * 0.5,
          [tint[0] * 0.78, tint[1] * 0.78, tint[2] * 0.78]);
        if (seed % 5 === 0) bm.box(cx - side * (w / 2 + 0.15), n.y + h * 0.55, n.z - 4, 0.3, 2.2, w * 0.5,
          [0.95, 0.86, 0.55]);
        // short shop awning over the sidewalk, on every other frontage
        if (seed % 2 === 0) {
          awn.box(cx - side * (w / 2 + 0.9), n.y + 2.85, n.z - 4, 1.7, 0.26, 3.6,
            [[0.82, 0.28, 0.24], [0.24, 0.52, 0.34], [0.30, 0.34, 0.62], [0.86, 0.72, 0.26]][seed % 4]);
        }
      });
    }
    // pedestrians on the sidewalks
    [3, 4, 6, 7, 9, 10, 12, 13, 15, 16, 18, 20].forEach((i, k) => {
      const side = k % 2 ? 1 : -1;
      const lat = side * (half + 1.1);
      cel(PEDS[(k + 1) % PEDS.length], i, lat, 0.82, 1.8);
      blob(i, lat, 1.0, 1.4);
    });
    // parked cars against the kerb
    [3, 5, 8, 11, 14].forEach((i, k) => {
      const n = nodes[i];
      if (!n) return;
      const side = k % 2 ? 1 : -1;
      const lat = side * (half - 1.3);
      cel(CARS[k % CARS.length], i, lat, 1.88, 1.45);
      blob(i, lat, 2.4, 3.6);
    });
    bms.forEach((bm, k) => {
      if (!bm.v.length) return;
      const bmesh = bm.upload();
      gl.uniformMatrix4fv(U.uModel, false, I);
      gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
      draw(bmesh, [brickTex, brickTex2, brickTex3][k], I, {});
    });
    const amesh = awn.upload();
    gl.uniformMatrix4fv(U.uModel, false, I);
    gl.uniformMatrix3fv(U.uNrm, false, normalMat(I));
    draw(amesh, brickTex3, I, { spec: 0.1 });
  }

  SB.flush();
  if (FBO) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    W = CW; H = CH;
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    blitFrame();
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }
}

/* ------------------------------------------------------------ your rider */
/* the player sits at the bottom of the frame, drawn in screen space, exactly where the
   canvas path puts it, so the pose change on a punch or a kick lands in the same place */
function drawPlayerSprite() {
  if (FR.state === 'over') return;
  const crashed = FR.state === 'crash';
  const lean = FR.lean || 0;
  const pdir = (FR.punchDir || 1) < 0 ? 'left' : 'right';
  let pose = POSES.neutral;
  if (crashed) pose = POSES.crash;
  else if (FR.punchT > 0) pose = POSES['punch_' + pdir] || POSES.punch;
  else if (FR.kickT > 0) pose = POSES['kick_' + pdir] || POSES.kick;
  else if (lean < -0.22) pose = POSES.lean_left;
  else if (lean > 0.22) pose = POSES.lean_right;
  /* the original swaps cels, it does not cross-fade: wheelie under 18 km/h on the
     throttle, tuck above 95, neutral in between (retail thresholds from the spec) */
  else if ((FR.speed || 0) < 18 && FR.gas > 0) pose = POSES.wheelie || pose;
  else if ((FR.speed || 0) > 95) pose = POSES.tuck || pose;
  if (!pose) return;
  const h = Math.min(Math.max(H * 0.21, 78), 168) * 1.08;
  const w = h * 0.78;
  /* the punch carries the rider toward the target for as long as the arm is out:
     6 px at the widest, following the same sine the arm swings on */
  const swing = FR.punchT > 0 ? Math.sin((1 - Math.min(1, FR.punchT / 0.3)) * Math.PI)
    : (FR.kickT > 0 ? Math.sin((1 - Math.min(1, FR.kickT / 0.26)) * Math.PI) : 0);
  const lunge = (FR.punchT > 0 || FR.kickT > 0) ? (FR.punchDir || 1) * 6 * swing : 0;
  const cxPx = W / 2 + lunge;
  const yBot = H - 8;
  /* lean is a rotation, not a different drawing: +/-12 degrees, halved under 40 km/h
     and +12.5% above 80 (retail lean = atan2(steer/74), clamped by the steering limit) */
  let deg = (FR.lean || 0) * 12;
  const spd = FR.speed || 0;
  if (spd < 40) deg *= 0.5;
  else if (spd > 80) deg *= 1.125;
  const a = deg * Math.PI / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  const rot = (px, py) => {
    const dx = px - cxPx, dy = py - yBot;
    return [cxPx + dx * ca - dy * sa, yBot + dx * sa + dy * ca];
  };
  const p1 = rot(cxPx - w / 2, yBot), p2 = rot(cxPx + w / 2, yBot);
  const p3 = rot(cxPx + w / 2, yBot - h), p4 = rot(cxPx - w / 2, yBot - h);
  const clipX = (px) => (px / W) * 2 - 1;
  const clipY = (py) => 1 - (py / H) * 2;
  const m = new Mesh();
  m.quad([clipX(p1[0]), clipY(p1[1]), 0], [clipX(p2[0]), clipY(p2[1]), 0],
         [clipX(p3[0]), clipY(p3[1]), 0], [clipX(p4[0]), clipY(p4[1]), 0], [0, 0, 1],
    [[0, 1], [1, 1], [1, 0], [0, 0]], [1, 1, 1]);
  const mesh = m.upload();
  const I2 = mat4();
  gl.disable(gl.DEPTH_TEST);
  gl.uniformMatrix4fv(U.uModel, false, I2);
  gl.uniformMatrix3fv(U.uNrm, false, normalMat(I2));
  gl.uniformMatrix4fv(U.uView, false, I2);
  gl.uniform1f(U.uShiftY, 0);
  gl.uniform1f(U.uFogNear, 1e8); gl.uniform1f(U.uFogFar, 1e9);
  gl.uniform1f(U.uScreen, 1);
  draw(mesh, pose.tex, I2, { unlit: 1, alphaTest: 0.4, screen: 1 });
  gl.uniform1f(U.uScreen, 0);
  gl.uniform1f(U.uShiftY, 1 - 2 * CFG.horizon);
  gl.enable(gl.DEPTH_TEST);
}

/* ------------------------------------------------------------------- API */
/* the renderer needs a live GL context to build its programs and textures, so all of
   that lives in boot() and runs on the first init. The public object below is stable
   from load: call init(canvas, bridge, w, h), then frame(state) once per frame. */
__api = {
  resize: function (w, h, dpr) { resizeGL(w, h, dpr); },
  frame: function (st) {
    if (st) {
      FR.dist = st.dist; FR.playerX = st.playerX; FR.speed = st.speed;
      FR.objects = st.objects || FR.objects; FR.state = st.state || FR.state;
      FR.lean = st.lean || 0; FR.punchT = st.punchT || 0; FR.kickT = st.kickT || 0;
      if (st.punchDir !== undefined) FR.punchDir = st.punchDir;
      FR.gas = st.gas || 0;
      if (st.finishZ !== undefined) FR.finishZ = st.finishZ;
      if (st.fogNear) S.fogNear = st.fogNear;
      if (st.fogFar) S.fogFar = st.fogFar;
    }
    renderFrame();
    drawPlayerSprite();
  },
  stats: function () { return { calls: stat.calls, tris: stat.tris, gl2: IS_GL2, err: ERR, assets: ASSET_STATE, nw: NW, nh: NH, fbo: !!FBO, fbs: (function(){ if(!FBO) return -1; gl.bindFramebuffer(gl.FRAMEBUFFER, FBO.fb); var st = gl.checkFramebufferStatus(gl.FRAMEBUFFER); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return st; })() }; },
};
}

window.RRGL = {
  active: false,
  err: ERR,
  init: function (canvas, bridge, w, h, dpr) {
    if (!initGL(canvas, bridge)) return false;
    resizeGL(w, h, dpr);
    if (!__api) boot();
    window.RRGL.active = true;
    return true;
  },
  resize: function (w, h, dpr) { if (__api) __api.resize(w, h, dpr); },
  frame: function (st) { if (window.RRGL.active && __api) __api.frame(st); },
  stats: function () { return __api ? __api.stats() : { err: ERR }; },
  isGL2: function () { return IS_GL2; },
};
})();
