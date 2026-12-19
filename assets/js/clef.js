/* ============================================================
   MUSI · v6 · 水银谱号（experience.html 专用）
   1. 取 Noto Music（OFL）的高音谱号轮廓，在 256×512 画布上画出剪影，
      用 Felzenszwalb 距离变换生成带符号距离场（SDF）纹理并加粗笔画；
   2. 片元着色器做「液态铬」：SDF 充气法线 + 程序化影棚环境反射 + 菲涅尔边光；
   3. 按住：谱号被噪声溶蚀成一把水银珠；拖动：珠子被指针带走；松手：各自弹回、重新凝成谱号；
   4. 规矩同全站：DPR ≤ 1.25、页面隐藏自停 rAF、reduced-motion 只画一帧、无 WebGL 走 SVG 降级。
   ============================================================ */
(function () {
  'use strict';

  var canvas = document.getElementById('clefCanvas');
  var stage = document.getElementById('expStage');
  var root = document.getElementById('exp');
  var hint = document.getElementById('expHint');
  if (!canvas || !stage || !root) return;

  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var DROPS = window.innerWidth < 760 ? 52 : 110;

  /* ---------- 谱号轮廓：Noto Music U+1D11E（OFL），坐标 y 向上 ---------- */
  var CLEF_PATH = 'M314 801Q300 854 291.0 906.0Q282 958 282 1012Q282 1059 288.5 1100.5Q295 1142 307 1177Q320 1217 341.0 1252.5Q362 1288 385.5 1311.0Q409 1334 427 1334Q451 1334 493 1249Q514 1206 524.0 1156.0Q534 1106 534 1049Q534 978 515.0 907.5Q496 837 459.5 775.0Q423 713 372 666L407 498Q422 500 432.0 501.0Q442 502 447 502Q508 502 556.0 467.5Q604 433 632.5 377.0Q661 321 661 254Q661 177 621.5 115.5Q582 54 503 25Q508 8 532 -117Q538 -147 541.0 -164.5Q544 -182 545.0 -195.0Q546 -208 546 -225Q546 -275 521.5 -314.5Q497 -354 455.5 -376.0Q414 -398 363 -398Q311 -398 271.0 -378.5Q231 -359 208.0 -324.5Q185 -290 185 -245Q185 -197 211.5 -165.0Q238 -133 287 -133Q329 -133 355.5 -163.5Q382 -194 382 -236Q382 -272 357.0 -299.0Q332 -326 292 -326H282Q308 -365 364 -365Q433 -365 472.0 -320.0Q511 -275 511 -205Q511 -188 507.0 -159.5Q503 -131 493.0 -91.0Q483 -51 477.5 -25.0Q472 1 470 12Q436 2 390 2Q304 2 222 52Q142 102 96.0 184.0Q50 266 50 361Q50 451 91.0 530.0Q132 609 192.5 675.0Q253 741 314 801ZM341 826Q364 838 390.0 870.5Q416 903 440.0 945.0Q464 987 479.0 1029.5Q494 1072 494 1106Q494 1142 483.0 1163.0Q472 1184 445 1184Q421 1184 398.5 1162.0Q376 1140 358.5 1103.5Q341 1067 331.0 1022.0Q321 977 321 930Q321 898 327.5 872.0Q334 846 341 826ZM495 55Q593 97 593 227Q593 270 571.0 305.5Q549 341 512.0 362.0Q475 383 429 383ZM398 379Q371 373 347.0 353.5Q323 334 308.5 306.5Q294 279 294 248Q294 223 307.0 196.5Q320 170 339 154Q352 142 365 136Q380 129 380 123Q380 120 370 117Q332 126 301.5 151.0Q271 176 253.5 211.5Q236 247 236 287Q236 330 253.5 370.0Q271 410 302.5 442.0Q334 474 374 490L345 641Q229 547 174.5 456.5Q120 366 120 277Q120 212 154.0 156.0Q188 100 247.0 65.5Q306 31 380 31Q400 31 420.5 35.0Q441 39 464 45Z';

  /* ---------- 距离场常量 ---------- */
  var SW = 384, SH = 768, SMAX = 40, THICK = 9;
  var GX = 355.5, GY = 468, GH = 1732;      // 字体单位：包围盒中心与高度
  var sdf = null;                             // Float32Array(SW*SH)，负值在形内（tex px）
  var texBytes = null;                        // Uint8Array(SW*SH*4)：R 距离，G/B 梯度方向
  var glyph = { w: 160, h: 452 };

  function edt1d(f, n, d, v, z) {
    var k = 0, q, s, q2;
    v[0] = 0; z[0] = -1e30; z[1] = 1e30;
    for (q = 1; q < n; q++) {
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++; v[k] = q; z[k] = s; z[k + 1] = 1e30;
    }
    k = 0;
    for (q2 = 0; q2 < n; q2++) {
      while (z[k + 1] < q2) k++;
      d[q2] = (q2 - v[k]) * (q2 - v[k]) + f[v[k]];
    }
  }
  function edt2d(grid, w, h) {
    var INF = 1e12, n = Math.max(w, h);
    var f = new Float32Array(n), d = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1);
    var out = new Float32Array(w * h), x, y;
    for (x = 0; x < w; x++) {
      for (y = 0; y < h; y++) f[y] = grid[y * w + x];
      edt1d(f, h, d, v, z);
      for (y = 0; y < h; y++) out[y * w + x] = d[y];
    }
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) f[x] = out[y * w + x];
      edt1d(f, w, d, v, z);
      for (x = 0; x < w; x++) out[y * w + x] = d[x];
    }
    return out;
  }

  function buildSDF() {
    var c = document.createElement('canvas'); c.width = SW; c.height = SH;
    var g = c.getContext('2d', { willReadFrequently: true });
    var s = SH * 0.88 / GH;
    g.setTransform(s, 0, 0, -s, SW / 2 - GX * s, SH / 2 + GY * s);
    g.fillStyle = '#fff';
    g.fill(new Path2D(CLEF_PATH), 'nonzero');
    g.setTransform(1, 0, 0, 1, 0, 0);
    var px = g.getImageData(0, 0, SW, SH).data;
    var inside = new Uint8Array(SW * SH);
    var INF = 1e12, i;
    for (i = 0; i < SW * SH; i++) inside[i] = px[i * 4 + 3] > 127 ? 1 : 0;

    var gOut = new Float32Array(SW * SH), gIn = new Float32Array(SW * SH);
    for (i = 0; i < SW * SH; i++) { gOut[i] = inside[i] ? INF : 0; gIn[i] = inside[i] ? 0 : INF; }
    var dToOut = edt2d(gOut, SW, SH);
    var dToIn = edt2d(gIn, SW, SH);

    sdf = new Float32Array(SW * SH);
    texBytes = new Uint8Array(SW * SH);
    var minX = SW, maxX = 0, minY = SH, maxY = 0;
    for (i = 0; i < SW * SH; i++) {
      var sd = inside[i] ? -(Math.sqrt(dToOut[i]) - 0.5) : (Math.sqrt(dToIn[i]) - 0.5);
      sd -= THICK;                                   // 加粗：笔画更「肉」，更像水银
      if (sd < -SMAX + 1) sd = -SMAX + 1;
      if (sd > SMAX - 1) sd = SMAX - 1;
      sdf[i] = sd;
      if (sd < 0) {
        var x = i % SW, y = (i / SW) | 0;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    glyph.w = Math.max(20, maxX - minX);
    glyph.h = Math.max(20, maxY - minY);

    // 二项式平滑两遍：抹掉二值距离场在轮廓上的像素级锯齿，法线才不会有条纹
    var tmp = new Float32Array(SW * SH);
    function blurPass(src, dst, horiz) {
      for (var yy = 0; yy < SH; yy++) {
        for (var xx = 0; xx < SW; xx++) {
          var acc = 0;
          for (var k = -2; k <= 2; k++) {
            var w = k === 0 ? 6 : (k === -1 || k === 1 ? 4 : 1);
            var sx = horiz ? xx + k : xx, sy = horiz ? yy : yy + k;
            acc += (sx < 0 || sy < 0 || sx >= SW || sy >= SH ? sdf[yy * SW + xx] : src[sy * SW + sx]) * w;
          }
          dst[yy * SW + xx] = acc / 16;
        }
      }
    }
    for (var pass = 0; pass < 3; pass++) {
      blurPass(sdf, tmp, true);
      blurPass(tmp, sdf, false);
    }

    // 梯度方向存进 G/B（双线性采样自带平滑，省掉片元里 4 次额外采样，也避开 8bit 距离求导的条纹）
    texBytes = new Uint8Array(SW * SH * 4);
    for (var y2 = 0; y2 < SH; y2++) {
      for (var x2 = 0; x2 < SW; x2++) {
        var i2 = y2 * SW + x2;
        var gx = (sdfAtTexel(x2 + 3, y2) - sdfAtTexel(x2 - 3, y2)) / 6;
        var gy = -(sdfAtTexel(x2, y2 + 3) - sdfAtTexel(x2, y2 - 3)) / 6;   // 场景 y 向上
        var gl2 = Math.sqrt(gx * gx + gy * gy);
        if (gl2 > 1e-4) { gx /= gl2; gy /= gl2; } else { gx = 0; gy = 0; }
        var o = i2 * 4;
        texBytes[o] = Math.round(128 + sdf[i2] / SMAX * 127);
        texBytes[o + 1] = Math.round(127.5 + gx * 127);
        texBytes[o + 2] = Math.round(127.5 + gy * 127);
        texBytes[o + 3] = 255;
      }
    }
  }

  function sdfAtTexel(x, y) {
    if (x < 0 || y < 0 || x >= SW || y >= SH) return SMAX;
    return sdf[y * SW + x];
  }

  /* ---------- WebGL ---------- */
  var gl = null, prog = null, uni = {}, dropArr = null;
  var VERT = 'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  var FRAG = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    '#define SDFW ' + SW + '.0',
    '#define SDFH ' + SH + '.0',
    '#define SMAX 40.0',
    '#define DROPS ' + DROPS,
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform vec2 uCenter;',
    'uniform float uScale;',
    'uniform sampler2D uSDF;',
    'uniform float uDissolve;',
    'uniform vec2 uPtr;',
    'uniform float uPress;',
    'uniform vec4 uDrops[DROPS];',
    '',
    'float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float vnoise(vec2 p){',
    '  vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);',
    '  float a=hash21(i),b=hash21(i+vec2(1.0,0.0)),c=hash21(i+vec2(0.0,1.0)),d=hash21(i+vec2(1.0,1.0));',
    '  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);',
    '}',
    'float fbm(vec2 p){return 0.55*vnoise(p)+0.30*vnoise(p*2.13+3.7)+0.15*vnoise(p*4.31-1.9);}',
    '',
    'vec2 uvOf(vec2 q){return vec2(0.5+q.x/SDFW,0.5-q.y/SDFH);}',
    '',
    '// 程序化影棚：顶部米纸柔光箱 → 墨色地平线 → 深青绿 → 铜金地光 → 墨底',
    'vec3 envMap(vec3 r){',
    '  float y=r.y,x=r.x;',
    '  vec3 ink=vec3(0.010,0.038,0.033);',
    '  vec3 teal=vec3(0.052,0.176,0.150);',
    '  vec3 tealHi=vec3(0.26,0.46,0.40);',
    '  vec3 bone=vec3(0.972,0.953,0.914);',
    '  vec3 gold=vec3(0.847,0.627,0.416);',
    '  vec3 copper=vec3(0.56,0.37,0.22);',
    '  vec3 c=mix(teal,ink,1.0-smoothstep(-0.72,-0.05,y));',
    '  float top=smoothstep(0.05,0.52,y);',
    '  c=mix(c,mix(tealHi,bone,smoothstep(0.34,0.78,y)),top);',
    '  float hk=(y+0.015)/0.06; float hz=exp(-hk*hk);',
    '  c=mix(c,ink,hz*0.9);',
    '  float gl=(1.0-smoothstep(-0.46,-0.10,y))*smoothstep(-0.95,-0.60,y);',
    '  c=mix(c,mix(copper,gold,0.5+0.5*smoothstep(-0.7,0.7,x)),gl*0.85);',
    '  c*=0.70+0.46*smoothstep(-0.85,0.6,x);',
    '  float strip=smoothstep(0.05,0.10,y)*(1.0-smoothstep(0.15,0.23,y))*smoothstep(-0.25,0.45,x);',
    '  c+=vec3(1.0,0.97,0.92)*strip*0.45;',
    '  return c;',
    '}',
    'vec3 chrome(vec3 n,vec3 v){',
    '  vec3 r=reflect(-v,n);',
    '  vec3 e=envMap(r);',
    '  float f=pow(1.0-clamp(dot(n,v),0.0,1.0),3.5);',
    '  e=mix(e,vec3(0.95,0.93,0.88),f*0.42);',
    '  vec3 h=normalize(normalize(vec3(-0.35,0.62,0.70))+v);',
    '  e+=vec3(1.0,0.96,0.90)*pow(max(dot(n,h),0.0),34.0)*0.55;',
    '  return e;',
    '}',
    '',
    'void main(){',
    '  vec2 p=(gl_FragCoord.xy-uCenter)/uScale;',
    '  float t=uTime;',
    '  vec2 q=p;',
    '  vec2 flow=vec2(vnoise(p*0.006+vec2(t*0.055,1.3)),vnoise(p*0.006+vec2(5.2,-t*0.045)))-0.5;',
    '  q+=flow*21.0*(1.0-0.55*uDissolve);',
    '  vec2 rel=p-uPtr;',
    '  float pd=length(rel);',
    '  vec2 rdir=rel/(pd+0.001);',
    '  float puff=exp(-pd*pd/(2.0*126.0*126.0));',
    '  q+=rdir*puff*(28.5*uPress);',
    '  float ring=sin(pd*0.0667-t*5.0)*exp(-pd*pd/(2.0*225.0*225.0));',
    '  q+=rdir*ring*7.5;',
    '',
    '  vec3 v=normalize(vec3(p.x*0.0010,p.y*0.0010,1.0));',
    '  vec4 tf=texture2D(uSDF,uvOf(q));',
    '  float sw=(tf.r*2.0-1.0)*SMAX;',
    '  vec2 g=tf.gb*2.0-1.0;',
    '  float nz=fbm(p*0.020+vec2(0.0,t*0.04));',
    '  float thr=mix(36.0,-62.0,uDissolve);',
    '  float solid=1.0-smoothstep(thr-7.0,thr+7.0,sw+(nz-0.5)*46.0);',
    '  float aa=1.0-smoothstep(-2.2,2.2,sw);',
    '  float ca=solid*aa;',
    '',
    '  vec3 outCol=vec3(0.0);',
    '  float outA=0.0;',
    '',
    '  if(ca>0.002){',
    '    float r=18.0;',
    '    float sc=clamp(sw,-r,0.0);',
    '    float z=sqrt(max(r*r-(r+sc)*(r+sc),1e-4));',
    '    vec3 n=normalize(vec3((r+sc)/z*g,1.0));',
    '    n.xy+=(vec2(vnoise(p*0.030+vec2(t*0.42,0.0)),vnoise(p*0.030+vec2(3.3,t*0.36)))-0.5)*0.16;',
    '    n=normalize(n);',
    '    vec3 col=chrome(n,v);',
    '    col+=vec3(0.020,0.030,0.026)*smoothstep(-r*3.2,-r,sw);',
    '    outCol=col;',
    '    outA=ca;',
    '  }',
    '',
    '  for(int i=0;i<DROPS;i++){',
    '    vec4 dd=uDrops[i];',
    '    vec2 dv=p-dd.xy;',
    '    float rr=dd.z;',
    '    float d2=dot(dv,dv);',
    '    if(d2<rr*rr&&dd.w>0.01){',
    '      float zz=sqrt(max(rr*rr-d2,1e-4));',
    '      vec3 n=normalize(vec3(dv,zz));',
    '      vec3 col=chrome(n,v);',
    '      float a=(1.0-smoothstep(rr-2.0,rr,sqrt(d2)))*dd.w;',
    '      outCol=mix(outCol,col,a);',
    '      outA=a+outA*(1.0-a);',
    '    }',
    '  }',
    '  gl_FragColor=vec4(outCol,outA);',
    '}'
  ].join('\n');

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('[clef] shader: ' + gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function initGL() {
    try {
      var opts = { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: REDUCED };
      gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    } catch (e) { gl = null; }
    if (!gl) return false;
    var vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('[clef] link: ' + gl.getProgramInfoLog(prog));
      return false;
    }
    gl.useProgram(prog);

    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SW, SH, 0, gl.RGBA, gl.UNSIGNED_BYTE, texBytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    ['uRes', 'uTime', 'uCenter', 'uScale', 'uSDF', 'uDissolve', 'uPtr', 'uPress'].forEach(function (n) {
      uni[n] = gl.getUniformLocation(prog, n);
    });
    uni.uDrops = gl.getUniformLocation(prog, 'uDrops[0]');
    gl.uniform1i(uni.uSDF, 0);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    dropArr = new Float32Array(DROPS * 4);
    return true;
  }

  /* ---------- 视图与状态 ---------- */
  var st = {
    W: 0, H: 0, cx: 0, cy: 0, scale: 1,
    dissolve: 0, target: 0, press: 0,
    ptr: { x: 0, y: 0 }, ptrVel: { x: 0, y: 0 },
    down: false, touched: false
  };

  function measure() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var vw = window.innerWidth, vh = window.innerHeight;
    var W = Math.round(vw * dpr), H = Math.round(vh * dpr);
    var maxPx = 2.6e6;
    var f = Math.min(1, Math.sqrt(maxPx / (W * H)));
    if (f < 1) { W = Math.round(W * f); H = Math.round(H * f); }
    W = Math.max(W, 2); H = Math.max(H, 2);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    var rect = stage.getBoundingClientRect();
    var kx = W / vw, ky = H / vh;
    var sw = Math.max(10, rect.width * kx), sh = Math.max(10, rect.height * ky);
    var scx = (rect.left + rect.width / 2) * kx;
    var scyTop = (rect.top + rect.height / 2) * ky;
    st.W = W; st.H = H;
    st.scale = Math.min(sw / glyph.w, sh / glyph.h) * 0.94;
    st.cx = scx;
    st.cy = H - scyTop;          // gl_FragCoord 自下而上
  }

  /* ---------- 水珠 ---------- */
  var drops = [];
  function makeDrops() {
    drops = [];
    var cand = [], x, y, i;
    for (y = 0; y < SH; y += 1) {
      for (x = 0; x < SW; x += 1) {
        if (sdf[y * SW + x] < -5) cand.push([x - SW / 2, SH / 2 - y, sdf[y * SW + x]]);
      }
    }
    // 洗牌
    for (i = cand.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = cand[i]; cand[i] = cand[j]; cand[j] = t;
    }
    var minDs = [18, 15, 12.75, 10.5, 8.25];
    for (var mi = 0; mi < minDs.length && drops.length < DROPS; mi++) {
      var md = minDs[mi], md2 = md * md;
      for (i = 0; i < cand.length && drops.length < DROPS; i++) {
        var c = cand[i], ok = true;
        for (var k = 0; k < drops.length; k++) {
          var dx = drops[k].hx - c[0], dy = drops[k].hy - c[1];
          if (dx * dx + dy * dy < md2) { ok = false; break; }
        }
        if (!ok) continue;
        var rr = Math.max(6.3, Math.min(18.75, -c[2] * 0.62)) * (0.82 + Math.random() * 0.42);
        drops.push({
          hx: c[0], hy: c[1], r: rr,
          x: c[0], y: c[1], vx: 0, vy: 0,
          k: 64 * (0.85 + Math.random() * 0.4),
          ph: Math.random() * 6.283
        });
      }
    }
  }

  function stepSim(dt) {
    var i, d;
    // 溶解 / 按压的缓动
    var sp = st.target > st.dissolve ? 13 : 6.2;
    st.dissolve += (st.target - st.dissolve) * (1 - Math.exp(-dt * sp));
    if (st.dissolve < 0.001 && st.target === 0) st.dissolve = 0;
    st.press += ((st.down ? 1 : 0) - st.press) * (1 - Math.exp(-dt * 11));

    // 指针速度自然衰减（停手就归零）
    var vf = Math.exp(-dt * 9);
    st.ptrVel.x *= vf; st.ptrVel.y *= vf;

    var px = st.ptr.x, py = st.ptr.y;
    var pvx = st.ptrVel.x, pvy = st.ptrVel.y;
    var sig2 = 2 * 278 * 278;
    var sigma = 278;

    for (i = 0; i < drops.length; i++) {
      d = drops[i];
      if (st.down) {
        var dx = d.x - px, dy = d.y - py;
        var dist2 = dx * dx + dy * dy;
        var f = Math.exp(-dist2 / sig2);
        var k = Math.min(1, dt * (1.1 + 11.5 * f));
        d.vx += (pvx * f * 1.25 - d.vx) * k;
        d.vy += (pvy * f * 1.25 - d.vy) * k;
      } else {
        d.vx += (d.hx - d.x) * d.k * dt;
        d.vy += (d.hy - d.y) * d.k * dt;
        var damp = Math.exp(-dt * 5.6);
        d.vx *= damp; d.vy *= damp;
      }
      // 速度上限，防止瞬移
      var v2 = d.vx * d.vx + d.vy * d.vy;
      if (v2 > 3750 * 3750) { var vs = 3750 / Math.sqrt(v2); d.vx *= vs; d.vy *= vs; }
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
    void sigma;
  }

  function packDrops() {
    var a = st.dissolve;
    for (var i = 0; i < DROPS; i++) {
      var o = i * 4;
      if (i < drops.length && a > 0.015) {
        var d = drops[i];
        dropArr[o] = d.x; dropArr[o + 1] = d.y;
        dropArr[o + 2] = d.r * (0.62 + 0.38 * a);
        dropArr[o + 3] = Math.min(1, a * 1.3);
      } else {
        dropArr[o] = 0; dropArr[o + 1] = 0; dropArr[o + 2] = 0; dropArr[o + 3] = 0;
      }
    }
  }

  function draw(timeSec) {
    if (!gl || !prog) return;
    packDrops();
    gl.viewport(0, 0, st.W, st.H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniform2f(uni.uRes, st.W, st.H);
    gl.uniform1f(uni.uTime, timeSec);
    gl.uniform2f(uni.uCenter, st.cx, st.cy);
    gl.uniform1f(uni.uScale, st.scale);
    gl.uniform1f(uni.uDissolve, st.dissolve);
    gl.uniform2f(uni.uPtr, st.ptr.x, st.ptr.y);
    gl.uniform1f(uni.uPress, st.press);
    gl.uniform4fv(uni.uDrops, dropArr);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ---------- 指针 ---------- */
  function texPos(e) {
    var rect = canvas.getBoundingClientRect();
    var kx = st.W / rect.width, ky = st.H / rect.height;
    var x = (e.clientX - rect.left) * kx;
    var yTop = (e.clientY - rect.top) * ky;
    return { x: (x - st.cx) / st.scale, y: (st.cy - (st.H - yTop)) / st.scale };
  }

  var lastPt = { x: 0, y: 0, t: 0 };

  function burst(p) {
    for (var i = 0; i < drops.length; i++) {
      var d = drops[i];
      var dx = d.hx - p.x, dy = d.hy - p.y;
      var dist = Math.sqrt(dx * dx + dy * dy) + 0.001;
      var fall = Math.exp(-(dist * dist) / (2 * 345 * 345));
      var mag = (21 + 128 * fall) * (0.5 + Math.random() * 0.8);
      d.vx += dx / dist * mag + (Math.random() - 0.5) * 36;
      d.vy += dy / dist * mag + (Math.random() - 0.5) * 36;
    }
  }

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest('a')) return;
    var p = texPos(e);
    st.ptr.x = p.x; st.ptr.y = p.y;
    lastPt.x = p.x; lastPt.y = p.y; lastPt.t = performance.now();
    st.down = true;
    st.target = 1;
    root.classList.add('is-dragging');
    if (!st.touched) {
      st.touched = true;
      root.classList.add('is-touched');
      if (hint) {
        var s = hint.querySelector('span');
        if (s) s.textContent = '松手 · 它自己回来';
      }
    }
    burst(p);
  }

  function onMove(e) {
    var p = texPos(e);
    if (st.down) {
      var now = performance.now();
      var dtm = Math.max(8, now - lastPt.t) / 1000;
      var ivx = (p.x - lastPt.x) / dtm, ivy = (p.y - lastPt.y) / dtm;
      var sp = Math.sqrt(ivx * ivx + ivy * ivy);
      if (sp > 3900) { ivx *= 3900 / sp; ivy *= 3900 / sp; }
      st.ptrVel.x += (ivx - st.ptrVel.x) * 0.5;
      st.ptrVel.y += (ivy - st.ptrVel.y) * 0.5;
      lastPt.x = p.x; lastPt.y = p.y; lastPt.t = now;
    }
    st.ptr.x = p.x; st.ptr.y = p.y;
  }

  function onUp() {
    if (!st.down) return;
    st.down = false;
    st.target = 0;
    root.classList.remove('is-dragging');
  }

  /* ---------- 循环 ---------- */
  var rafId = 0, lastFrame = 0;

  function frame(now) {
    rafId = 0;
    if (document.hidden) return;            // 页面隐藏就停排，visible 时由 kick() 再叫醒
    var dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0.016;
    lastFrame = now;
    stepSim(dt);
    draw(now / 1000);
    rafId = requestAnimationFrame(frame);
  }

  function kick() {
    if (rafId || document.hidden) return;
    lastFrame = 0;
    rafId = requestAnimationFrame(frame);
  }

  /* ---------- 降级 ---------- */
  function fallback() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    document.documentElement.classList.add('no-webgl');
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'exp-fallback');
    svg.setAttribute('viewBox', '10 -1420 700 1900');
    svg.setAttribute('aria-hidden', 'true');
    var g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('transform', 'scale(1,-1)');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', CLEF_PATH);
    g.appendChild(path); svg.appendChild(g);
    stage.appendChild(svg);
  }

  /* ---------- 启动 ---------- */
  buildSDF();
  if (!initGL()) { fallback(); return; }
  makeDrops();
  measure();

  window.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  window.addEventListener('pointercancel', onUp, { passive: true });
  window.addEventListener('blur', onUp);

  var resizeRaf = 0;
  function onResize() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(function () {
      resizeRaf = 0;
      measure();
      if (REDUCED) draw(0);
    });
  }
  window.addEventListener('resize', onResize);

  /* 调试探针：?diag=1 时把状态挂到 window.__clef */
  if (/[?&]diag=1/.test(location.search)) {
    window.__clef = { st: st, drops: drops, draw: draw, step: stepSim, DROPS: DROPS, sdf: sdf, glyph: glyph, SW: SW, SH: SH };
  }

  if (REDUCED) {
    draw(0);                       // 只画一帧静态海报
    return;
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) kick(); });
  kick();
})();