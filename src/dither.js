const VERT = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision mediump float;
out vec4 o;
uniform vec2 u_res;
uniform float u_time;
uniform float u_amp;

float h(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  return fract((p.x + 34.23) * (p.y + 74.17));
}
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f*f*(3.0-2.0*f);
  return mix(mix(h(i), h(i+vec2(1,0)), u.x),
             mix(h(i+vec2(0,1)), h(i+vec2(1,1)), u.x), u.y);
}
float fbm(vec2 p) {
  return vn(p)*.50 + vn(p*2.1+vec2(3.7,1.3))*.30 + vn(p*4.3+vec2(1.7,6.1))*.20;
}
float bayer8(ivec2 p) {
  int b[64] = int[64](
     0,32, 8,40, 2,34,10,42,
    48,16,56,24,50,18,58,26,
    12,44, 4,36,14,46, 6,38,
    60,28,52,20,62,30,54,22,
     3,35,11,43, 1,33, 9,41,
    51,19,59,27,49,17,57,25,
    15,47, 7,39,13,45, 5,37,
    63,31,55,23,61,29,53,21
  );
  return float(b[(p.y&7)*8+(p.x&7)]) / 63.0;
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float t = u_time * .12;
  // Domain-warped fbm for organic idle movement
  vec2 q = vec2(fbm(uv*2.8 + t*.30), fbm(uv*2.8 + vec2(4.1,2.3) + t*.24));
  float f = fbm(uv*2.2 + q*.75 + t*.16);
  // Idle: subtle ~20% pixel density. Audio gently breathes up to ~45%.
  float bright = clamp(f*.40 + u_amp*.30, 0., 1.);
  float d = step(bayer8(ivec2(gl_FragCoord.xy)), bright);
  // cDark matches --surface (~#130018); cLight is a brighter purple accent
  o = vec4(mix(vec3(.075,0.,.094), vec3(.21,.03,.35), d), 1.0);
}`;

function mkShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('dither shader:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export function createDitherBackground() {
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%',
    zIndex: '0', pointerEvents: 'none',
  });
  document.body.prepend(canvas);

  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) { canvas.remove(); return { setAnalyser() {} }; }

  const vs = mkShader(gl, gl.VERTEX_SHADER, VERT);
  const fs = mkShader(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) { canvas.remove(); return { setAnalyser() {} }; }

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('dither link:', gl.getProgramInfoLog(prog));
    canvas.remove();
    return { setAnalyser() {} };
  }
  gl.useProgram(prog);

  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uRes  = gl.getUniformLocation(prog, 'u_res');
  const uTime = gl.getUniformLocation(prog, 'u_time');
  const uAmp  = gl.getUniformLocation(prog, 'u_amp');

  let analyser = null, analyserData = null, amp = 0, cw = 0, ch = 0;
  // Separate attack / release so amplitude never jumps abruptly
  const t0 = performance.now();
  const noAnim = window.matchMedia('(prefers-reduced-motion: reduce)');

  (function loop() {
    requestAnimationFrame(loop);

    const nw = window.innerWidth, nh = window.innerHeight;
    if (nw !== cw || nh !== ch) {
      canvas.width = cw = nw;
      canvas.height = ch = nh;
      gl.viewport(0, 0, cw, ch);
    }

    if (analyser && analyserData) {
      analyser.getByteFrequencyData(analyserData);
      let sum = 0;
      // Bins 1–16: wider bass window averages out single-spike pops
      for (let i = 1; i <= 16; i++) sum += analyserData[i];
      const raw = sum / (16 * 255);
      // Gentle attack (~10 frames to close 63% of gap), slow release (~0.7s half-life).
      // This keeps the visual change well below photosensitive flicker frequencies.
      if (raw > amp) {
        amp += (raw - amp) * 0.10;
      } else {
        amp *= 0.975;
      }
    } else {
      amp *= 0.975;
    }

    gl.uniform2f(uRes, cw, ch);
    gl.uniform1f(uTime, noAnim.matches ? 0 : (performance.now() - t0) / 1000);
    gl.uniform1f(uAmp, amp);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  })();

  return {
    setAnalyser(node) {
      analyser = node;
      analyserData = node ? new Uint8Array(node.frequencyBinCount) : null;
    },
  };
}
