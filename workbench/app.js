// 力流工作台。数据在 data/*.json，由 forceflow/report.py 写出。坐标是 0.01 mm 的差分编码。
{
const $ = s => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
};
const g = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  e.append(...kids.flat().filter(x => x != null));
  return e;
};
const still = matchMedia('(prefers-reduced-motion:reduce)');
const fix = (v, n = 2) => Number(v).toFixed(n);
const signed = (v, n = 3) => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(n);

const MODES = { path: '纤维轨迹', stress: '应力和力流', round: '重算应力', load: '每根丝的受力', print: '打印模拟' };
const PREF = { balanced: '均衡', mech: '力学优先', form: '美观优先' };
const SOURCE = { agent: '智能体', caio: '反复重算应力（CAIO）', fixed: '固定权重', streamline: '应力流线', straight: '直线铺放' };
const PARAM = { tow_width: '丝宽', layer_height: '层高', min_radius: '最小转弯半径', min_spacing_ratio: '最小丝间距', min_strand_length: '最短丝长', edge_clearance: '离边距离', print_speed: '铺丝速度',
  E1: '沿丝模量', E2: '垂直丝模量', G12: '剪切模量', nu12: '主泊松比', Xt: '沿丝抗拉强度', Xc: '沿丝抗压强度', Yt: '垂直丝抗拉强度', S: '剪切强度', Em: '塑料基体模量', num: '塑料基体泊松比' };

const S = { D: null, mode: 'path', source: 'agent', pref: 'balanced', step: -1, opt: -1, trial: -1, pos: 1, playing: false, live: false, running: false, round: 0, layer: 'stress', view: 'part' };
const cache = new Map();

// ---------------------------------------------------------------- 颜色
const probe = $('#probe');
let C = {}, LUT = null;
function colours() {
  for (const n of ['bg', 'ink', 'dim', 'rule', 'heat0', 'heat1', 'heat2', 'fiber', 'ghost', 'flow', 'hit', 'bad', 'pull', 'push', 'zero', 's1', 's2', 's3', 'soft']) {
    probe.style.color = `var(--${n})`;
    C[n] = getComputedStyle(probe).color;
  }
  const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number), a = [C.heat0, C.heat1, C.heat2].map(rgb);
  LUT = Array.from({ length: 255 }, (_, i) => { const t = i / 254 * 2, k = Math.min(t | 0, 1), f = t - k; return a[k].map((v, j) => v + (a[k + 1][j] - v) * f); });
}
const mix = (a, b, t) => { const p = a.match(/[\d.]+/g).map(Number), q = b.match(/[\d.]+/g).map(Number); return `rgb(${[0, 1, 2].map(i => Math.round(p[i] + (q[i] - p[i]) * t))})`; };

// ---------------------------------------------------------------- 数据
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function prepare(D) {
  const G = D.grid;
  if (!G.S) { G.S = bytes(G.stress); G.T = bytes(G.theta); }
  D.rot = D.bounds[3] - D.bounds[1] > (D.bounds[2] - D.bounds[0]) * 1.15;   // 竖长的构件横过来显示
  D.shape = new Path2D();
  D.outline.forEach((p, i) => D.shape[i ? 'lineTo' : 'moveTo'](p[0], p[1]));
  D.shape.closePath();
  for (const q of D.holes) { D.shape.moveTo(q.c[0] + q.r, q.c[1]); D.shape.arc(q.c[0], q.c[1], q.r, 0, 7); }
  return D;
}
function lines(t) {      // 解出每根丝的坐标，只在第一次用到时算
  if (!t.L) {
    t.L = t.paths.map(a => {
      const p = new Float32Array(a.length); let x = 0, y = 0;
      for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; p[i] = x / 100; p[i + 1] = y / 100; }
      return p;
    });
    t.P = t.L.map(p => { const q = new Path2D(); for (let i = 0; i < p.length; i += 2) q[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); return q; });
    t.all = new Path2D(); t.P.forEach(p => t.all.addPath(p));
    t.len = t.L.map(p => { let s = 0; for (let i = 2; i < p.length; i += 2) s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return s; });
  }
  return t.L;
}
function walk(p, step, f) {   // 沿折线每隔 step 取一点
  let next = 0, s = 0, k = 0;
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], d = Math.hypot(dx, dy);
    while (next <= s + d + 1e-6) { const u = d ? (next - s) / d : 0; f(p[i - 2] + dx * u, p[i - 1] + dy * u, k++); next += step; }
    s += d;
  }
}
function changed(t, b) {      // t 里和 b 不一样的部分
  t.diff ||= new Map(); if (t.diff.has(b)) return t.diff.get(b);
  const key = (x, y) => Math.floor(x / 0.6) * 100003 + Math.floor(y / 0.6), m = new Map();
  for (const p of lines(b)) walk(p, 0.4, (x, y) => { const k = key(x, y); m.has(k) ? m.get(k).push(x, y) : m.set(k, [x, y]); });
  const near = (x, y) => {
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const a = m.get(key(x + i * .6, y + j * .6)); if (a) for (let q = 0; q < a.length; q += 2) if (Math.hypot(a[q] - x, a[q + 1] - y) < .4) return true; }
    return false;
  };
  const out = new Path2D(); let on = false;
  for (const p of lines(t)) { on = false; walk(p, 0.5, (x, y) => { const n = near(x, y); if (!n) { on ? out.lineTo(x, y) : out.moveTo(x, y); } on = !n; }); }
  t.diff.set(b, out); return out;
}
const run = () => S.D?.runs[S.pref];
const log = () => run()?.log || [];
const loopOf = () => S.D?.iteration, inRound = () => S.mode === 'round' && loopOf();
const method = () => S.D.methods[S.source === 'agent' ? 'agent_' + S.pref : S.source];
function current() {
  const D = S.D, d = log()[S.step];
  if (inRound()) return D.trials[loopOf().rounds[S.round].trial];
  if (S.source === 'agent' && d) return D.trials[S.opt >= 0 ? d.options[S.opt].trial : d.result];
  if (S.trial >= 0) return D.trials[S.trial];
  return method() || D.trials.at(-1);
}

// ---------------------------------------------------------------- 画布
const stage = $('#stage'), base = $('#base'), fx = $('#fx'), view = { z: 1, x: 0, y: 0 };
let W = 0, H = 0, K = 1, dpr = 1;
const EDGE = () => W < 500 ? 14 : 60;
function fit() {
  dpr = Math.min(devicePixelRatio || 1, 2.5);
  W = stage.clientWidth;
  if (S.D) { const b = S.D.bounds, a = b[2] - b[0], c = b[3] - b[1], r = S.D.rot ? a / c : c / a; H = Math.round(Math.min(560, Math.max(W < 500 ? 170 : 330, (W - EDGE()) * r + 100))); stage.style.height = H + 'px'; }
  for (const c of [base, fx]) { c.width = W * dpr; c.height = H * dpr; }
  if (S.D) { const b = S.D.bounds, a = b[2] - b[0], c = b[3] - b[1], [u, v] = S.D.rot ? [c, a] : [a, c]; K = Math.min((W - EDGE()) / u, (H - 76) / v); }
}
const scale = () => K * view.z;
function world(ctx, k = scale(), cx = view.x, cy = view.y, w = W, hh = H, r = dpr) {
  S.D.rot ? ctx.setTransform(0, k * r, k * r, 0, (w / 2 - cy * k) * r, (hh / 2 - cx * k) * r)
          : ctx.setTransform(k * r, 0, 0, -k * r, (w / 2 - cx * k) * r, (hh / 2 + cy * k) * r);
}
const toScreen = (x, y) => { const k = scale(); return S.D.rot ? [(y - view.y) * k + W / 2, (x - view.x) * k + H / 2] : [(x - view.x) * k + W / 2, -(y - view.y) * k + H / 2]; };
const toWorld = (u, v) => { const k = scale(); return S.D.rot ? [(v - H / 2) / k + view.x, (u - W / 2) / k + view.y] : [(u - W / 2) / k + view.x, -(v - H / 2) / k + view.y]; };
const flat = ctx => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
function home() { const b = S.D.bounds; return { z: 1, x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 }; }

function paintGrid(G, src, lut) {     // 一张 0–254 的图 → 画布，255 为构件外
  const c = document.createElement('canvas'); c.width = G.nx; c.height = G.ny;
  const x = c.getContext('2d'), im = x.createImageData(G.nx, G.ny); let v = Uint8Array.from(src);
  for (let n = 0; n < 3; n++) {        // 边界外补几格，放大后边缘不会发虚
    const o = Uint8Array.from(v);
    for (let i = 0; i < v.length; i++) if (v[i] === 255) for (const j of [i - 1, i + 1, i - G.nx, i + G.nx]) if (v[j] < 255) { o[i] = v[j]; break; }
    v = o;
  }
  for (let i = 0; i < v.length; i++) { const p = lut[Math.min(v[i], 254)]; im.data.set([p[0], p[1], p[2], v[i] === 255 ? 0 : 255], i * 4); }
  x.putImageData(im, 0, 0); return c;
}
function heatImage() {
  const D = S.D, G = D.grid;
  if (inRound()) return roundImage(S.round);
  if (!D.heat || D.heatFor !== LUT) { D.heat = paintGrid(G, G.S, LUT); D.heatFor = LUT; }
  return D.heat;
}
const RISE = () => { const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number), a = rgb(C.push), z = rgb(C.bg), b = rgb(C.pull); return Array.from({ length: 255 }, (_, i) => { const t = (i - 127) / 127, q = t < 0 ? a : b, m = Math.min(1, Math.abs(t)) ** .8; return z.map((v, j) => v + (q[j] - v) * m); }); };
function roundImage(i) {               // 这一轮的应力，或者和上一轮的差
  const G = S.D.grid, R = loopOf().rounds, r = R[i], delta = S.layer === 'delta' && i > 0, key = delta ? 'dimg' : 'img';
  if (r[key] && r.lut === LUT) return r[key];
  if (r.lut !== LUT) { r.img = r.dimg = null; r.lut = LUT; }
  const get = q => q.S ||= bytes(q.stress), a = get(r);
  if (!delta) return r.img = paintGrid(G, a, LUT);
  const b = get(R[i - 1]), o = new Uint8Array(a.length);
  for (let q = 0; q < a.length; q++) o[q] = a[q] === 255 ? 255 : Math.max(0, Math.min(254, 127 + (a[q] - b[q]) * 4));      // 放大：满色约为满刻度的 1/8
  return r.dimg = paintGrid(G, o, RISE());
}
function drawPart(ctx, heat) {
  const D = S.D, G = D.grid, k = scale();
  ctx.save(); ctx.clip(D.shape, 'evenodd');
  if (heat) { ctx.globalAlpha = heat; ctx.imageSmoothingEnabled = true; ctx.drawImage(heatImage(), G.x0, G.y0, G.nx * G.h, G.ny * G.h); ctx.globalAlpha = 1; }
  else { ctx.fillStyle = C.soft; ctx.fill(D.shape, 'evenodd'); }
  ctx.restore();
}
function drawFixture(ctx) {     // 约束画斜线，载荷画箭头
  const D = S.D, k = scale(), b = D.bounds;
  const hatch = q => {
    ctx.save(); ctx.clip(D.shape, 'evenodd'); ctx.beginPath(); ctx.rect(q[0], q[1], q[2] - q[0], q[3] - q[1]); ctx.clip();
    ctx.beginPath(); const s = 3.2, a = Math.max(q[0], b[0]), z = Math.min(q[2], b[2]), l = Math.max(q[1], b[1]), t = Math.min(q[3], b[3]);
    for (let i = a - (t - l); i < z; i += s) { ctx.moveTo(i, l); ctx.lineTo(i + t - l, t); }
    ctx.globalAlpha = .3; ctx.strokeStyle = C.ink; ctx.lineWidth = 1 / k; ctx.stroke(); ctx.restore();
  };
  world(ctx);
  for (const s of D.supports) hatch(s.box);
  for (const l of D.loads) if (l.type === 'displacement') hatch(l.box);
  flat(ctx);
  ctx.font = '600 14px "PingFang SC","Noto Sans SC","WenQuanYi Zen Hei",sans-serif'; ctx.textBaseline = 'middle';
  const mid = q => [(Math.max(q[0], b[0]) + Math.min(q[2], b[2])) / 2, (Math.max(q[1], b[1]) + Math.min(q[3], b[3])) / 2];
  const edge = q => { const m = mid(q); return D.rot ? [b[0], m[1]] : [m[0], b[1]]; };
  const label = (t, x, y) => { ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = C.bg; ctx.lineJoin = 'round'; ctx.strokeText(t, x, y); ctx.fillStyle = C.ink; ctx.fillText(t, x, y); };
  const below = q => { const p = edge(q), [u, v] = toScreen(...p); return [u, v + (D.rot ? -14 : 16)]; };
  for (const s of D.supports) label('固定', ...below(s.box));
  for (const l of D.loads) {
    const f = l.F || [l.ux || 0, l.uy || 0], n = Math.hypot(...f); if (!n) continue;
    const c = l.type === 'pin' ? D.holes[l.hole].c : mid(l.box);
    const [u, v] = toScreen(...c), [p, q] = toScreen(c[0] + f[0] / n, c[1] + f[1] / n), m = Math.hypot(p - u, q - v), d = [(p - u) / m, (q - v) / m];
    const L = l.type === 'pin' ? Math.max(30, D.holes[l.hole].r * k * .8) : 44, o = l.type === 'pin' ? -L / 2 : l.type === 'force' ? 6 : -L / 2, x0 = u + d[0] * o, y0 = v + d[1] * o, x1 = x0 + d[0] * L, y1 = y0 + d[1] * L;
    for (const [w, col] of [[8, C.bg], [3.5, C.hit]]) {
      ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - d[0] * 7, y1 - d[1] * 7); ctx.stroke();
      const r = w > 5 ? 11 : 8; ctx.beginPath(); ctx.moveTo(x1 + d[0] * (r - 6), y1 + d[1] * (r - 6)); ctx.lineTo(x1 - d[0] * 9 - d[1] * r, y1 - d[1] * 9 + d[0] * r); ctx.lineTo(x1 - d[0] * 9 + d[1] * r, y1 - d[1] * 9 - d[0] * r); ctx.fill();
    }
    const text = l.F ? `受力 ${n} N` : `拉开 ${n} mm`;
    if (l.type === 'displacement') label(text, ...below(l.box)); else label(text, Math.min(Math.max((x0 + x1) / 2, 50), W - 50), Math.max(y0, y1) + 18 + (l.type === 'pin' ? D.holes[l.hole].r * k * .3 : 0));
  }
}
function draw() {
  if (!S.D || !W) return;
  const D = S.D, ctx = base.getContext('2d'), t = current(), k = scale(), w = D.process.tow_width;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, base.width, base.height);
  world(ctx); ctx.lineCap = ctx.lineJoin = 'round';
  drawPart(ctx, S.mode === 'stress' || inRound() ? 1 : S.mode === 'path' ? .8 : 0);
  if (S.mode === 'stress') ticks(ctx);
  const width = m => Math.max(m * w, 1 / k);
  if (t) {
    lines(t);
    if (S.mode === 'path') {
      const d = S.source === 'agent' ? log()[S.step] : null, b = d && d.base >= 0 ? D.trials[d.base] : null;
      ctx.lineWidth = width(.46); ctx.strokeStyle = C.fiber; ctx.stroke(t.all);
      if (b && b !== t) {
        ctx.strokeStyle = C.hit; ctx.lineWidth = width(.6); ctx.stroke(changed(t, b));
        ctx.setLineDash([1.6, 1.4]); ctx.lineCap = 'butt'; ctx.lineWidth = width(.22); ctx.stroke(changed(b, t)); ctx.setLineDash([]);
      }
    } else if (inRound()) {
      const R = loopOf().rounds, b = S.round ? D.trials[R[S.round - 1].trial] : null;
      ctx.globalAlpha = .75; ctx.lineWidth = width(.3); ctx.strokeStyle = C.fiber; ctx.stroke(t.all); ctx.globalAlpha = 1;
      if (b && b !== t) { ctx.strokeStyle = C.hit; ctx.lineWidth = width(.5); ctx.stroke(changed(t, b)); }
    } else if (S.mode === 'load') loads(ctx, t, width(.8));
    else if (S.mode === 'print') { ctx.globalAlpha = .28; ctx.strokeStyle = C.ghost; ctx.lineWidth = width(.4); ctx.stroke(t.all); ctx.globalAlpha = 1; }
  }
  ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5 / k; ctx.stroke(D.shape);
  drawFixture(ctx);
  if (t && (S.mode === 'path' || inRound())) marks(ctx, t);
  legend(t); stamp = 0;
}
function ticks(ctx) {
  const G = S.D.grid, k = scale(), gap = Math.max(1, Math.round(22 / k / G.h)), l = gap * G.h * .36;
  ctx.beginPath();
  for (let j = gap >> 1; j < G.ny; j += gap) for (let i = gap >> 1; i < G.nx; i += gap) {
    const q = j * G.nx + i; if (G.S[q] === 255) continue;
    const a = G.T[q] / 255 * Math.PI, x = G.x0 + (i + .5) * G.h, y = G.y0 + (j + .5) * G.h;
    ctx.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
  }
  ctx.strokeStyle = C.fiber; ctx.globalAlpha = .55; ctx.lineWidth = 1.2 / k; ctx.stroke(); ctx.globalAlpha = 1;
}
function loads(ctx, t, w) {
  if (!t.tow_stress) { ctx.strokeStyle = C.ghost; ctx.lineWidth = w; ctx.stroke(t.all); return; }
  if (!t.bins) {
    const v = t.tow_stress.flat().map(Math.abs).sort((a, b) => a - b), top = t.top = Math.max(v[Math.floor(v.length * .98)] || 1, 1);
    t.bins = Array.from({ length: 21 }, () => new Path2D()); t.near = [];
    t.L.forEach((p, i) => { let px, py; walk(p, 2, (x, y, n) => { const a = t.tow_stress[i], s = a[Math.min(n, a.length - 1)]; t.near.push([x, y, s, i]); if (n) { const q = t.bins[Math.round((Math.max(-1, Math.min(1, s / top)) + 1) * 10)]; q.moveTo(px, py); q.lineTo(x, y); } px = x; py = y; }); });
  }
  ctx.lineWidth = w;
  t.bins.forEach((p, i) => { const u = (i - 10) / 10; ctx.strokeStyle = mix(C.zero, u < 0 ? C.push : C.pull, Math.abs(u) ** .7); ctx.stroke(p); });
}
function marks(ctx, t) {
  const D = S.D, d = S.source === 'agent' && !inRound() ? log()[S.step] : null;
  const put = [];
  t.hot.forEach(q => {
    const [u, v] = toScreen(q[1], q[2]);
    ctx.beginPath(); ctx.arc(u, v, 9, 0, 7); ctx.lineWidth = 5; ctx.strokeStyle = C.bg; ctx.stroke(); ctx.lineWidth = 2.5; ctx.strokeStyle = C.bad; ctx.stroke();
    if (put.length < 4 && u > 20 && u < W - 20 && v > 12 && v < H - 12 && put.every(p => Math.abs(p[0] - u) > 130 || Math.abs(p[1] - v) > 18)) {
      put.push([u, v]);
      const s = q[0] === '转弯过急' ? `半径 ${fix(D.process.min_radius / (1 + q[3]), 1)} mm` : q[0];
      ctx.font = '600 13px "PingFang SC","Noto Sans SC","WenQuanYi Zen Hei",sans-serif'; ctx.textAlign = u > W - 130 ? 'right' : 'left';
      const x = u + (u > W - 130 ? -14 : 14); ctx.lineWidth = 4; ctx.strokeStyle = C.bg; ctx.strokeText(s, x, v); ctx.fillStyle = C.bad; ctx.fillText(s, x, v);
    }
  });
  if (d?.where) { const [u, v] = toScreen(...d.where); ctx.setLineDash([5, 5]); ctx.beginPath(); ctx.arc(u, v, 30, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = C.hit; ctx.stroke(); ctx.setLineDash([]); }
}

// ---------------------------------------------------------------- 动画层
let parts = [], stamp = 0, last = 0;
function field(x, y) {
  const G = S.D.grid, i = Math.floor((x - G.x0) / G.h), j = Math.floor((y - G.y0) / G.h), q = j * G.nx + i;
  return i < 0 || j < 0 || i >= G.nx || j >= G.ny || G.S[q] === 255 ? null : { m: G.S[q] / 254, a: G.T[q] / 255 * Math.PI, q };
}
function frame(now) {
  requestAnimationFrame(frame);
  if (!S.D || !W || document.hidden) return;
  const ctx = fx.getContext('2d'), t = current(), k = scale(), dt = Math.min(now - last, 60);
  if (S.mode === 'stress' && !still.matches) {
    last = now;
    if (!stamp) { clear(ctx); parts = []; stamp = 1; }
    flat(ctx); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,.055)'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over';
    const n = Math.min(900, W * H / 420);
    while (parts.length < n) parts.push({ age: 1e9 });
    world(ctx); ctx.beginPath();
    for (const p of parts) {
      let f = p.age < p.life && field(p.x, p.y);
      if (!f) {                       // 应力大的地方多放一些
        for (let i = 0; i < 6 && !f; i++) { [p.x, p.y] = toWorld(Math.random() * W, Math.random() * H); f = field(p.x, p.y); if (f && Math.random() > .15 + f.m ** .6) f = null; }
        if (!f) { p.age = 1e9; continue; }
        p.age = 0; p.life = 40 + Math.random() * 70; p.a = f.a + (Math.random() < .5 ? Math.PI : 0);
      }
      const a = Math.cos(f.a - p.a) < 0 ? f.a + Math.PI : f.a, v = (.35 + 2.4 * f.m) * dt / 16 / k;
      ctx.moveTo(p.x, p.y); p.x += Math.cos(a) * v; p.y += Math.sin(a) * v; p.a = a; p.age++; ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = C.fiber; ctx.lineWidth = 1.6 / k; ctx.lineCap = 'round'; ctx.stroke();
  } else if (S.mode === 'path' && t && !still.matches) {
    if (now - last < 32) return; last = now; stamp = 1;
    clear(ctx); world(ctx); ctx.setLineDash([2.6, 11]); ctx.lineDashOffset = -now / 1000 * 14; ctx.lineCap = 'round';
    ctx.strokeStyle = C.bg; ctx.lineWidth = .17 * S.D.process.tow_width; ctx.stroke(t.all); ctx.setLineDash([]);
  } else if (S.mode === 'print' && t) {
    if (S.playing) { S.pos = Math.min(1, S.pos + dt / 24000); $('#pos').value = S.pos * 1000; if (S.pos >= 1) play(false); }
    if (!S.playing && stamp === 2) { last = now; return; }
    last = now; stamp = 2; nozzle(ctx, t, k);
  } else { last = now; if (stamp !== 3) { clear(ctx); stamp = 3; } }
}
function clear(ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, fx.width, fx.height); }
function nozzle(ctx, t, k) {
  const D = S.D, w = D.process.tow_width; lines(t); clear(ctx); world(ctx); ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(.8 * w, 1 / k);
  const all = t.len.reduce((a, b) => a + b, 0); let left = all * S.pos, i = 0;
  ctx.strokeStyle = C.fiber;
  while (i < t.L.length - 1 && left >= t.len[i]) { ctx.stroke(t.P[i]); left -= t.len[i++]; }
  const p = t.L[i]; if (!p) return; let x = p[0], y = p[1]; ctx.beginPath(); ctx.moveTo(x, y);
  for (let j = 2, s = 0; j < p.length; j += 2) {
    const d = Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]), u = d ? Math.min(1, (left - s) / d) : 1;
    x = p[j - 2] + (p[j] - p[j - 2]) * u; y = p[j - 1] + (p[j + 1] - p[j - 1]) * u; ctx.lineTo(x, y); s += d; if (u < 1) break;
  }
  ctx.strokeStyle = C.hit; ctx.stroke();
  flat(ctx); const [u, v] = toScreen(x, y);
  ctx.beginPath(); ctx.arc(u, v, 8, 0, 7); ctx.fillStyle = C.bg; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = C.hit; ctx.stroke();
  const sec = all / D.process.print_speed * S.pos, cut = S.pos >= 1 ? t.L.length : i;
  $('#ptext').textContent = `第 ${i + 1} / ${t.L.length} 根，已铺 ${fix(all * S.pos / 1000)} / ${fix(all / 1000)} m，剪丝 ${cut} 次，约 ${Math.floor(sec / 60)} 分 ${Math.round(sec % 60)} 秒`;
}
function play(on) { S.playing = on; if (on && S.pos >= 1) S.pos = 0; $('#play').textContent = on ? '暂停' : '播放'; stamp = 1; }

// ---------------------------------------------------------------- 移动、缩放、悬停
let anim = 0;
function fly(to) {
  cancelAnimationFrame(anim);
  if (still.matches) { Object.assign(view, to); draw(); return; }
  const from = { ...view }, t0 = performance.now();
  const go = now => { const u = Math.min(1, Math.max(0, now - t0) / 420), e = 1 - (1 - u) ** 3; for (const k of ['x', 'y', 'z']) view[k] = from[k] + (to[k] - from[k]) * e; draw(); if (u < 1) anim = requestAnimationFrame(go); };
  anim = requestAnimationFrame(go);
}
const zoomBy = (f, u = W / 2, v = H / 2) => { cancelAnimationFrame(anim); const a = toWorld(u, v); view.z = Math.min(14, Math.max(.8, view.z * f)); const b = toWorld(u, v); view.x += a[0] - b[0]; view.y += a[1] - b[1]; draw(); };
$('#zin').onclick = () => zoomBy(1.5); $('#zout').onclick = () => zoomBy(1 / 1.5); $('#zfit').onclick = () => fly(home());
const touch = new Map(); let pinch = 0;
stage.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; touch.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; stage.setPointerCapture(e.pointerId); stage.classList.add('drag'); });
for (const n of ['pointerup', 'pointercancel']) stage.addEventListener(n, e => { touch.delete(e.pointerId); pinch = 0; stage.classList.remove('drag'); });
stage.addEventListener('pointermove', e => {
  if (!S.D) return;
  const r = stage.getBoundingClientRect(), p = touch.get(e.pointerId);
  if (p && touch.size === 1 && (e.pointerType === 'mouse' || view.z > 1.05)) { const a = toWorld(p[0] - r.left, p[1] - r.top), b = toWorld(e.clientX - r.left, e.clientY - r.top); view.x += a[0] - b[0]; view.y += a[1] - b[1]; draw(); }
  if (p) touch.set(e.pointerId, [e.clientX, e.clientY]);
  if (touch.size === 2) { const [a, b] = [...touch.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomBy(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); pinch = d; }
  if (!p && e.target.closest('button')) return hideTip();
  if (!p) hover(e, ...toWorld(e.clientX - r.left, e.clientY - r.top)); else hideTip();
});
stage.addEventListener('pointerleave', () => hideTip());
stage.addEventListener('dblclick', e => { if (e.target.closest('button')) return; const r = stage.getBoundingClientRect(); zoomBy(2, e.clientX - r.left, e.clientY - r.top); });
stage.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = stage.getBoundingClientRect(); zoomBy(Math.exp(-e.deltaY / 160), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
stage.addEventListener('keydown', e => { const f = { '+': 1.5, '=': 1.5, '-': 1 / 1.5 }[e.key]; if (f) zoomBy(f); if (e.key === '0') fly(home()); if (e.key === 'ArrowRight') pick(Math.min(S.step + 1, log().length - 1)); if (e.key === 'ArrowLeft') pick(S.step - 1); });
const tip = $('#tip'); document.body.append(tip); tip.style.position = 'fixed';
function showTip(e, rows) { tip.replaceChildren(...rows.map(r => h('div', {}, r))); tip.hidden = false; const w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - w - 8)) + 'px'; tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 12) + 'px'; }
const hideTip = () => { tip.hidden = true; };
function hover(e, x, y) {
  const f = field(x, y); if (!f) return hideTip();
  if (inRound()) { const R = loopOf().rounds, at = i => (R[i].S ||= bytes(R[i].stress))[f.q] / 254 * S.D.grid.top, v = at(S.round); return showTip(e, [`(${fix(x, 1)}, ${fix(y, 1)}) mm`, `第 ${S.round} 轮铺完后，应力 ${fix(v, 1)} MPa`, ...(S.round ? [`上一轮 ${fix(at(S.round - 1), 1)} MPa`] : []), `没铺丝时 ${fix(f.m * S.D.grid.top, 1)} MPa`]); }
  const D = S.D, a = Math.round(f.a * 180 / Math.PI), rows = [`(${fix(x, 1)}, ${fix(y, 1)}) mm`, `等效应力 ${f.m >= .999 ? '≥ ' : ''}${fix(f.m * D.grid.top, 1)} MPa`, `主应力方向 ${a > 90 ? a - 180 : a}°`], t = current();
  if (S.mode === 'load' && t?.near) { let b = null, m = 1; for (const q of t.near) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < m) { m = d; b = q; } } if (b) rows.splice(1, 2, `第 ${b[3] + 1} 根丝，沿丝应力 ${b[2]} MPa（${b[2] >= 0 ? '受拉' : '受压'}）`); }
  showTip(e, rows);
}

// ---------------------------------------------------------------- 文字和表格
function legend(t) {
  const D = S.D, ramp = (a, l, r) => h('span', {}, l, h('i', { className: 'ramp', style: `background:linear-gradient(90deg,${a})` }), r), line = (c, s) => h('span', {}, h('i', { style: `background:${c}` }), s), out = [];
  if (inRound() && S.layer === 'delta' && S.round) out.push(ramp(`${C.push},${C.bg},${C.pull}`, '应力变小', `变大（满色为 ${fix(D.grid.top / 8, 0)} MPa）`));
  else if (S.mode !== 'load' && S.mode !== 'print') out.push(ramp(`${C.heat0},${C.heat1},${C.heat2}`, '等效应力 0', `${fix(D.grid.top, 0)} MPa`));
  if (S.mode === 'stress') out.push(line(C.fiber, '主应力方向，流得越快应力越大'));
  if (inRound()) { out.push(line(C.fiber, '纤维')); if (S.round) out.push(line(C.hit, '这一轮挪动了的丝')); }
  if (S.mode === 'path') {
    out.push(line(C.fiber, '纤维'));
    if (S.source === 'agent' && S.step >= 0) out.push(line(C.hit, '这一步改过的部分'), h('span', {}, h('i', { style: `background:repeating-linear-gradient(90deg,${C.hit} 0 5px,transparent 5px 9px);height:2px` }), '改之前的位置'));
    if (t?.hot.length) out.push(h('span', {}, h('i', { className: 'ring' }), '工艺违规'));
  }
  if (S.mode === 'load') t?.tow_stress ? out.push(ramp(`${C.push},${C.zero},${C.pull}`, `受压 ${fix(t.top, 0)}`, `受拉 ${fix(t.top, 0)} MPa`)) : out.push('中间方案没有保存丝的受力，请看最终方案。');
  if (S.mode === 'print') out.push(line(C.fiber, '已铺好'), line(C.hit, '正在铺'), line(C.ghost, '还没铺'), '只模拟一层');
  if (D.rot) out.push('图中横放显示');
  $('#legend').replaceChildren(...out);
}
function facts() {
  const D = S.D, t = current(); if (!t) return $('#facts').replaceChildren();
  const P = D.process, it = (k, v, u, c) => h('div', {}, h('dt', {}, k), h('dd', { className: c || '' }, v, u ? h('small', {}, ' ' + u) : null));
  $('#facts').replaceChildren(
    it('工艺校验', t.ok ? '✓ 合格' : '✕ 不合格', '', t.ok ? 'yes' : 'no'),
    it('违规丝长', fix(t.violation, 2), '%'),
    it(`最小半径（≥ ${P.min_radius}）`, fix(t.radius, 1), 'mm', t.radius < P.min_radius - .01 ? 'no' : ''),
    it(`最小间距（≥ ${fix(P.min_spacing_ratio * P.tow_width, 2)}）`, t.spacing > 50 ? '无相邻丝' : fix(t.spacing, 2), t.spacing > 50 ? '' : 'mm', t.spacing_bad > 0 ? 'no' : ''),
    it('丝的根数', t.strands, '根'), it('总丝长', fix(t.length / 1000, 2), 'm'),
    it('力学得分', fix(t.mech)), it('连续得分', fix(t.cont)), it('美观得分', fix(t.form)));
}
const place = d => d.where ? `（${d.where.map(v => Math.round(v) + 0 || 0).join(', ')}）` : '';
function logs(follow) {
  const L = log(), box = $('#log'), keep = box.scrollTop;
  box.replaceChildren(...L.map((d, i) => {
    const o = d.options[d.chosen], gain = d.before.merit != null ? d.after.merit - d.before.merit : null, on = i === S.step;
    return h('li', { className: on ? 'on' : '' },
      h('button', { className: 'step', ariaExpanded: String(on), onclick: () => pick(on ? -1 : i) },
        h('span', { className: 'n' }, i + 1), h('b', {}, d.problem + place(d)),
        h('span', { className: 'g' }, d.stage === '定走法' ? '' : d.accepted ? signed(gain) : '不改'),
        h('span', { className: 'r' }, `${d.stage}：${d.accepted ? `选“${o.action}”` : `比较 ${d.options.length} 种办法后保持原样`}`)),
      on && h('div', { className: 'why' }, h('p', {}, d.severity + '。'),
        d.options.map((q, j) => h('button', { className: 'opt', ariaPressed: String(j === S.opt), onclick: () => { S.opt = j === S.opt ? -1 : j; S.mode = 'path'; render(); } },
          h('span', { className: q.ok ? 'yes' : 'no', title: q.ok ? '合格' : '有违规' }, q.ok ? '✓' : '✕'),
          h('span', {}, h('b', {}, q.action), q.skill && h('span', { className: 'own', title: q.skill === 'llm' ? '大模型当场提出的办法' : '智能体自己发明的办法' }, q.skill === 'llm' ? '大模型' : '自创'), d.accepted && j === d.chosen ? '（选用）' : ''),
          h('span', { className: 'm' }, d.before.merit != null ? signed(q.merit - d.before.merit) : fix(q.merit, 3)),
          q.detail && h('span', { className: 'd' }, q.detail),
          h('span', { className: 'tri' }, ...[['违规', fix(q.V) + '%'], ['力学', diff(q, d, 'M')], ['连续', diff(q, d, 'C')], ['美观', diff(q, d, 'A')]].map(([a, b]) => h('span', {}, a + ' ', h('b', {}, b)))))),
        h('p', { style: 'margin-top:10px' }, d.reason)));
  }));
  if (!L.length) box.append(h('li', { className: 'why' }, S.running ? '正在计算应力场，马上开始。' : '还没有记录。'));
  box.scrollTop = keep;
  if (follow) { const e = box.children[S.step]; if (e) box.scrollTop = e.offsetTop - box.offsetTop - 8; }
}
const diff = (q, d, k) => d.before[k] != null ? signed(q[k] - d.before[k], 3) : fix(q[k], 3);
function pick(i) {
  S.step = Math.max(-1, i); S.opt = -1; S.trial = -1; S.source = 'agent'; if (S.step >= 0) S.mode = 'path';
  const d = log()[S.step]; render(true);
  if (d?.where) fly({ z: Math.min(9, Math.max(1, Math.min(W, H * 1.4) / 62 / K)), x: d.where[0], y: d.where[1] }); else if (view.z !== 1) fly(home());
}
function chart() {
  const box = $('#chart'), L = log(), w = box.clientWidth; box.replaceChildren(); $('#progress').hidden = !L.length || !!inRound(); if (!L.length || !w) return;
  const l = 44, r = 10, X = i => l + (w - l - r) * (L.length > 1 ? i / (L.length - 1) : .5), h1 = 96, h2 = 130, top = 24, gap = 40, y2 = top + h1 + gap;
  const V = Math.max(...L.map(d => Math.max(d.after.V, d.before.V || 0)), .5), ms = L.flatMap(d => [d.after.merit, d.before.merit ?? d.after.merit]), lo = Math.max(0, Math.min(...ms) - .04), hi = Math.max(...ms) + .03;
  const Y1 = v => top + h1 * (1 - Math.min(v / V, 1)), Y2 = v => y2 + h2 * (1 - (Math.max(v, lo) - lo) / (hi - lo));
  const seg = (Y, k) => { let s = ''; L.forEach((d, i) => { s += (i && d.base === L[i - 1].result || !i ? (i ? 'L' : 'M') : 'M') + X(i) + ' ' + Y(d.after[k]); }); return s; };
  const grid = (Y, a, u) => a.flatMap(v => [g('line', { x1: l, x2: w - r, y1: Y(v), y2: Y(v), stroke: 'var(--rule)' }), g('text', { x: l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, fix(v, u))]);
  const s = g('svg', { height: y2 + h2 + 30, role: 'img', 'aria-label': '每一步之后的违规丝长和综合分' },
    g('text', { class: 'ink', x: l, y: 12 }, '违规丝长（%）'), g('text', { class: 'ink', x: l, y: y2 - 12 }, '综合分，小点是试过但没选的办法'),
    grid(Y1, [0, V / 2, V], 1), grid(Y2, [lo, (lo + hi) / 2, hi], 2),
    L.flatMap((d, i) => d.options.filter(o => o.merit >= lo).map(o => g('circle', { cx: X(i), cy: Y2(o.merit), r: 2.4, fill: 'var(--ghost)', opacity: .7 }))),
    g('path', { d: seg(Y1, 'V'), fill: 'none', stroke: 'var(--bad)', 'stroke-width': 2 }), g('path', { d: seg(Y2, 'merit'), fill: 'none', stroke: 'var(--s1)', 'stroke-width': 2 }),
    L.flatMap((d, i) => [[Y1(d.after.V), 'var(--bad)'], [Y2(d.after.merit), 'var(--s1)']].map(([y, c]) => g('circle', { cx: X(i), cy: y, r: i === S.step ? 6 : 4, fill: c, stroke: 'var(--bg)', 'stroke-width': 2 }))),
    S.step >= 0 && L[S.step] ? g('line', { x1: X(S.step), x2: X(S.step), y1: top, y2: y2 + h2, stroke: 'var(--hit)', 'stroke-dasharray': '4 4' }) : null,
    g('text', { x: w - r, y: y2 + h2 + 22, 'text-anchor': 'end' }, `共 ${L.length} 步决策`), g('text', { x: l, y: y2 + h2 + 22 }, '第 1 步'),
    L.map((d, i) => g('rect', { x: X(i) - (w - l - r) / L.length / 2, width: (w - l - r) / L.length, y: 0, height: y2 + h2, fill: 'transparent', style: 'cursor:pointer', onclick: () => pick(i), onpointermove: e => showTip(e, [`第 ${i + 1} 步，${d.problem}`, d.accepted ? `选“${d.options[d.chosen].action}”` : '保持原样', `违规 ${fix(d.after.V)}%，综合分 ${fix(d.after.merit, 3)}`]), onpointerleave: hideTip })));
  box.append(s);
}
const W_ = () => run()?.weights || { mech: .5, cont: .25, form: .25 };
const total = t => { const w = W_(), v = .75 * (w.mech * t.mech + w.cont * t.cont + w.form * t.form) / (w.mech + w.cont + w.form) + .25 * Math.min(t.mech, t.cont, t.form); return t.ok ? v : v - .04 - .12 * t.violation; };
function compare() {
  const D = S.D, cols = [['agent_' + S.pref, `智能体（${PREF[S.pref]}）`, 'agent'], ['caio', 'CAIO（已发表）', 'caio'], ['fixed', '固定权重', 'fixed'], ['streamline', '应力流线', 'streamline'], ['straight', '直线铺放', 'straight']].filter(c => D.methods[c[0]]);
  $('#compare').hidden = cols.length < 2; if (cols.length < 2) return;
  const T = cols.map(c => D.methods[c[0]]), top = f => Math.max(...T.map(f));
  const rows = [['工艺校验', t => h('span', { className: t.ok ? 'yes' : 'no' }, t.ok ? '✓ 合格' : '✕ 不合格')], ['违规丝长', t => fix(t.violation) + '%'], ['最小半径', t => fix(t.radius, 1) + ' mm'],
    ['丝的根数', t => t.strands + ' 根'], ['平均每根长', t => fix(t.length / Math.max(t.strands, 1) / 1000) + ' m'], ['总丝长', t => fix(t.length / 1000) + ' m'], ['整体刚度（仿真）', t => fix(t.detail.stiffness, 0) + ' N/mm', t => t.detail.stiffness],
    ['每米丝换来的刚度', t => fix(t.detail.stiffness / t.length * 1000, 0) + ' N/mm', t => t.detail.stiffness / t.length],
    ['力学得分', t => fix(t.mech), t => t.mech, 1], ['连续得分', t => fix(t.cont), t => t.cont, 1], ['美观得分', t => fix(t.form), t => t.form, 1], ['综合分', t => fix(total(t), 3), total, 1]];
  const thumbs = cols.map((c, i) => { const e = h('canvas'); e.t = T[i]; return e; });
  $('#table').replaceChildren(h('thead', {}, h('tr', {}, h('th'), cols.map((c, i) => h('th', { scope: 'col', className: i ? '' : 'me' }, h('button', { onclick: () => { S.source = c[2]; S.step = S.opt = S.trial = -1; S.mode = 'path'; render(); fly(home()); scrollTo({ top: $('main').offsetTop, behavior: 'smooth' }); } }, thumbs[i], h('span', {}, c[1])))))),
    h('tbody', {}, rows.map(([n, f, v, m]) => h('tr', {}, h('th', { scope: 'row' }, n), T.map((t, i) => h('td', { className: i ? '' : 'me' }, f(t), v && h('i', { className: 'meter', style: `width:${Math.max(0, v(t) / (m || top(v)) * 100)}%` })))))));
  thumbs.forEach(thumb);
  const best = T.reduce((a, b, i) => b.detail.stiffness > T[a].detail.stiffness ? i : a, 0), bad = cols.filter((c, i) => !T[i].ok).map(c => c[1]), rel = D.methods.straight ? (T[0].detail.stiffness / D.methods.straight.detail.stiffness - 1) * 100 : 0;
  $('#verdict').textContent = `按“${PREF[S.pref]}”的权重，综合分是${cols.map((c, i) => `${c[1].replace(/（.*/, '')} ${fix(total(T[i]))}`).join('，')}。` + (bad.length ? `${bad.join('、')}有工艺违规，不能直接打印。` : '') +
    `刚度最高的是${cols[best][1].replace(/（.*/, '')}` + (D.methods.straight ? `，智能体的方案比直线铺放${rel >= 0 ? '高' : '低'} ${fix(Math.abs(rel), 0)}%，用丝${T[0].length >= D.methods.straight.length ? '多' : '少'} ${fix(Math.abs(T[0].length / D.methods.straight.length - 1) * 100, 0)}%。` : '。') + '这些都是仿真结果，还没有实物试验验证。点缩略图可以放大看。';
}
function thumb(c) {
  const D = S.D, w = c.clientWidth, hh = c.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!w) return;
  c.width = w * r; c.height = hh * r; const x = c.getContext('2d'), b = D.bounds, [u, v] = D.rot ? [b[3] - b[1], b[2] - b[0]] : [b[2] - b[0], b[3] - b[1]], k = Math.min(w / u, hh / v) * .97, o = home();
  world(x, k, o.x, o.y, w, hh, r); lines(c.t); x.lineCap = 'round'; x.lineWidth = .5; x.strokeStyle = C.fiber; x.stroke(c.t.all); x.strokeStyle = C.dim; x.lineWidth = 1 / k; x.stroke(D.shape);
  x.fillStyle = C.bad; for (const q of c.t.hot) { x.beginPath(); x.arc(q[1], q[2], 3.5 / k, 0, 7); x.fill(); }
}
function scatter() {
  const D = S.D, box = $('#scatter'), w = box.clientWidth; box.replaceChildren(); $('#trade').hidden = !D.trials.length || !w; if (!w || !D.trials.length) return;
  const M = D.methods, named = [['agent_balanced', '智能体·均衡'], ['agent_mech', '智能体·力学优先'], ['agent_form', '智能体·美观优先'], ['caio', 'CAIO'], ['fixed', '固定权重'], ['streamline', '应力流线'], ['straight', '直线铺放']].filter(q => M[q[0]]);
  const same = []; for (const [k, n] of named) { const q = same.find(q => Math.abs(q.t.mech - M[k].mech) + Math.abs(q.t.form - M[k].form) < 1e-3); q ? q.n += '、' + n.split('·').pop() : same.push({ k, n, t: M[k] }); }
  const ok = D.trials.map((t, i) => [t, i]), ex = f => { const a = ok.map(q => f(q[0])).sort((p, q) => p - q), m = same.map(q => f(q.t)); return [Math.min(a[Math.floor(a.length * .06)], ...m) - .02, Math.max(a.at(-1), ...m) + .03]; };
  const [x0, x1] = ex(t => t.mech), [y0, y1] = ex(t => t.form), hh = Math.min(420, Math.max(300, w * .42)), l = 46, X = v => l + (w - l - 14) * (v - x0) / (x1 - x0), Y = v => 12 + (hh - 56) * (1 - (v - y0) / (y1 - y0));
  const nice = (a, b) => { const o = [], s = b - a > .35 ? .1 : .05; for (let v = Math.ceil(a / s) * s; v < b; v += s) o.push(v); return o; };
  const go = (src, i) => () => { S.source = src; S.trial = i; S.step = S.opt = -1; S.mode = 'path'; render(); fly(home()); scrollTo({ top: $('main').offsetTop, behavior: 'smooth' }); };
  const info = (n, t) => ({ style: 'cursor:pointer', onpointermove: e => showTip(e, [n, `力学 ${fix(t.mech, 3)}，美观 ${fix(t.form, 3)}`, t.ok ? '合格' : `违规 ${fix(t.violation)}%`]), onpointerleave: hideTip });
  const used = [];
  box.append(g('svg', { height: hh, role: 'img', 'aria-label': '各方案的力学得分和美观得分' },
    nice(x0, x1).flatMap(v => [g('line', { x1: X(v), x2: X(v), y1: 12, y2: hh - 44, stroke: 'var(--rule)' }), g('text', { x: X(v), y: hh - 26, 'text-anchor': 'middle' }, fix(v))]),
    nice(y0, y1).flatMap(v => [g('line', { x1: l, x2: w - 14, y1: Y(v), y2: Y(v), stroke: 'var(--rule)' }), g('text', { x: l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, fix(v))]),
    g('text', { class: 'ink', x: w - 14, y: hh - 6, 'text-anchor': 'end' }, '力学得分 →'), g('text', { class: 'ink', x: l + 6, y: 26 }, '↑ 美观得分'),
    g('text', { x: l, y: hh - 6 }, '实心合格，空心有违规'),
    ok.filter(([t]) => t.mech > x0 && t.form > y0).map(([t, i]) => g('circle', { cx: X(t.mech), cy: Y(t.form), r: 5, fill: t.ok ? 'var(--s1)' : 'transparent', 'fill-opacity': .75, stroke: t.ok ? 'var(--bg)' : 'var(--ghost)', 'stroke-width': 1.3, onclick: go('agent', i), ...info(`第 ${i + 1} 次试铺`, t) })),
    same.map((q, no) => {
      const a = q.k.startsWith('agent'), x = X(q.t.mech), y = Y(q.t.form), small = w < 500, right = !small && x > w - 170; let ty = y + 5; while (used.some(u => Math.abs(u[1] - ty) < 17 && Math.abs(u[0] - x) < (small ? 26 : 190))) ty += 17; used.push([x, ty]);
      return g('g', { onclick: () => { if (a) S.pref = q.k.slice(6); go(a ? 'agent' : q.k, -1)(); }, ...info(q.n, q.t) },
        a ? g('circle', { cx: x, cy: y, r: 8, fill: 'var(--s1)', stroke: 'var(--ink)', 'stroke-width': 2.5 }) : g('rect', { x: x - 7, y: y - 7, width: 14, height: 14, rx: 2, fill: 'var(--s2)', stroke: 'var(--bg)', 'stroke-width': 2 }),
        g('text', { class: 'ink', x: x + (right ? -14 : 14), y: ty, 'text-anchor': right ? 'end' : 'start', 'paint-order': 'stroke', stroke: 'var(--bg)', 'stroke-width': 4, 'font-weight': 600 }, small ? no + 1 : q.n + (q.t.ok ? '' : '（不合格）')));
    })), h('ol', { id: 'names' }, same.map((q, no) => h('li', {}, h('b', {}, no + 1), q.n + (q.t.ok ? '' : '（不合格）')))));
}
function params() {
  const D = S.D, c = D.config; $('#assume').hidden = !c; if (!c) return;
  const all = [...Object.entries(c.process), ...Object.entries(c.material)], n = all.filter(q => q[1].status === '假设').length;
  $('#assumetext').textContent = `${all.length} 项参数里有 ${n} 项是假设值，其余来自文献或厂家数据表。拿到打印机后，用试样测出来的数值写进 config/process_measured.json，就会自动替换这里的数，并标成“实测”。`;
  $('#params').replaceChildren(h('thead', {}, h('tr', {}, ['参数', '数值', '来源', '说明'].map(t => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, all.map(([k, v]) => h('tr', {}, h('td', {}, PARAM[k] || k), h('td', {}, `${v.value} ${v.unit === '-' ? '' : v.unit}`), h('td', {}, h('span', { className: 'tag ' + v.status }, v.status)), h('td', {}, v.note || '')))));
}
function story() { $('#story').hidden = true; }
function finding() {
  const D = S.D, t = D.methods['agent_' + S.pref];
  $('#finding').textContent = !t ? `${D.name}：正在寻找方案。` : `${D.name}：智能体用 ${t.strands} 根丝铺完一层，共 ${fix(t.length / 1000, 1)} m，最急的弯半径 ${fix(t.radius, 1)} mm，` + (t.ok ? '工艺校验全部通过。' : `还有 ${fix(t.violation)}% 的丝长不合格。`);
  $('#foot').textContent = `应力来源：${D.stress_source}。力学得分以“铺满且处处顺着主应力”的理想件为 1，理想件打印不出来；连续得分看平均丝长和剪丝次数；美观得分看疏密是否均匀、线条是否流畅、是否对称、断头多少。所有数值都来自仿真，还没有实物试验。程序版本 ${D.version}${D.seconds ? `，本次计算 ${Math.round(D.seconds)} 秒` : ''}。`;
}
const seg = (el, items, now, on) => (el.nodeType ? el : $(el)).replaceChildren(...Object.entries(items).map(([k, n]) => h('button', { ariaPressed: String(k === now), onclick: () => on(k) }, n)));
function render(follow) {
  const D = S.D; if (!D) return;
  const has = Object.fromEntries(Object.entries(SOURCE).filter(([k]) => k === 'agent' || D.methods[k])), pf = Object.fromEntries(Object.entries(PREF).filter(([k]) => D.runs[k]));
  seg('#modes', Object.fromEntries(Object.entries(MODES).filter(([k]) => k !== 'round' || loopOf())), S.mode, k => { S.mode = k; rolling(false); if (k === 'round') { S.source = 'agent'; S.pref = 'balanced'; S.step = S.opt = S.trial = -1; S.round = 0; rolling(!still.matches); } if (k === 'load' || k === 'print') { S.step = S.opt = -1; if (k === 'load') S.trial = -1; } if (k === 'print') { S.pos = 0; play(!still.matches); if (still.matches) S.pos = 1; } else play(false); render(); });
  seg('#sources', has, S.trial >= 0 ? '' : S.source, k => { S.source = k; S.step = S.opt = S.trial = -1; if (S.mode === 'round') S.mode = 'path'; render(); if (view.z !== 1) fly(home()); });
  seg('#prefs', pf, S.source === 'agent' ? S.pref : '', k => { S.pref = k; S.source = 'agent'; S.step = S.opt = S.trial = -1; if (S.mode === 'round') S.mode = 'path'; render(); if (view.z !== 1) fly(home()); });
  $('#prefs').hidden = S.source !== 'agent'; $('#player').hidden = S.mode !== 'print'; $('#rounds').hidden = $('#settle').hidden = !inRound(); if (inRound()) rounds();
  draw(); facts(); story(); logs(follow); chart(); finding();
}
function all() { fit(); Object.assign(view, home()); fit(); render(); compare(); scatter(); params(); }
// ---------------------------------------------------------------- 逐轮重算应力
let roll = 0;
function rolling(on) { clearInterval(roll); roll = 0; $('#rplay').textContent = on ? '暂停' : '逐轮播放'; if (on && loopOf()) roll = setInterval(() => { if (!inRound()) return rolling(false); if (S.round >= loopOf().rounds.length - 1) return rolling(false); S.round++; render(); }, 1500); }
$('#rplay').onclick = () => { if (roll) return rolling(false); if (S.round >= loopOf().rounds.length - 1) { S.round = 0; render(); } rolling(true); };
$('#rpos').oninput = e => { rolling(false); S.round = +e.target.value; render(); };
function rounds() {
  const I = loopOf(), R = I.rounds, r = R[S.round], n = R.length - 1;
  $('#rpos').max = n; $('#rpos').value = S.round;
  seg('#rlayer', { stress: '应力', delta: '和上一轮的差' }, S.layer, k => { S.layer = k; if (k === 'delta' && !S.round) S.round = Math.min(1, n); render(); });
  $('#rtext').textContent = S.round ? `第 ${S.round} 轮：换掉 ${Math.round(r.relax * 100)}% 的应力，${Math.round(r.moved * 100)}% 的丝挪了位置，方向差 ${fix(r.gap, 1)}°${r.swing ? '。发现来回摆动，步子减半' : ''}` : `出发点：按原来的应力铺好，再算一次，方向差 ${fix(r.gap, 1)}°`;
  const best = R[I.best], up = best.merit - R[0].merit;
  $('#settletext').textContent = `纤维比塑料硬得多，铺下去以后力会改道，所以要按铺好的样子重算应力，再调整走向。${I.reason}，丝的方向和铺好后的受力方向从平均差 ${fix(R[0].gap, 1)}° 变为 ${fix(R[n].gap, 1)}°。` +
    (I.best ? `综合分最高的是第 ${I.best} 轮，比出发点高 ${fix(up, 3)}，智能体采用了它。` : '但没有哪一轮的综合分超过出发点，智能体保留了原方案：方向更顺力，不等于整体更好。');
  const box = $('#rchart'), w = box.clientWidth; box.replaceChildren(); if (!w) return;
  const U = I.undamped || [], l = 44, rr = 96, h1 = 130, top = 24, y2 = top + h1 + 44, h2 = 96, m = Math.max(n, U.length - 1, 1), X = i => l + (w - l - rr) * i / m;
  const G1 = Math.max(...R.map(q => q.gap), ...U.map(q => q.gap)) * 1.08, Y1 = v => top + h1 * (1 - v / G1), ms = R.map(q => q.merit), lo = Math.min(...ms) - .02, hi = Math.max(...ms) + .02, Y2 = v => y2 + h2 * (1 - (v - lo) / (hi - lo));
  const path = (a, Y, k) => a.map((q, i) => (i ? 'L' : 'M') + X(i) + ' ' + Y(q[k])).join('');
  const grid = (Y, a, u) => a.flatMap(v => [g('line', { x1: l, x2: w - rr, y1: Y(v), y2: Y(v), stroke: 'var(--rule)' }), g('text', { x: l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, fix(v, u))]);
  let a = Y1(R[n].gap), b = U.length ? Y1(U.at(-1).gap) : 0; if (U.length && Math.abs(a - b) < 16) { const c = (a + b) / 2, s = a <= b ? -8 : 8; a = c + s; b = c - s; }
  box.append(g('svg', { height: y2 + h2 + 30, role: 'img', 'aria-label': '每一轮的方向差和综合分' },
    g('text', { class: 'ink', x: l, y: 12 }, '丝的方向与铺好后受力方向的平均夹角（°）'), g('text', { class: 'ink', x: l, y: y2 - 14 }, '综合分（空心为有工艺违规）'),
    grid(Y1, [0, G1 / 2, G1], 1), grid(Y2, [lo, hi], 2),
    U.length ? [g('path', { d: path(U, Y1, 'gap'), fill: 'none', stroke: 'var(--s2)', 'stroke-width': 2, 'stroke-dasharray': '5 4' }), g('text', { class: 'ink', x: X(U.length - 1) + 10, y: b + 5 }, '不加控制')] : [],
    g('path', { d: path(R, Y1, 'gap'), fill: 'none', stroke: 'var(--s1)', 'stroke-width': 2 }), g('text', { class: 'ink', x: X(n) + 10, y: a + 5 }, '自动减步'), g('path', { d: path(R, Y2, 'merit'), fill: 'none', stroke: 'var(--s1)', 'stroke-width': 2 }),
    R.flatMap((q, i) => [g('circle', { cx: X(i), cy: Y1(q.gap), r: i === S.round ? 6 : 4, fill: 'var(--s1)', stroke: 'var(--bg)', 'stroke-width': 2 }), g('circle', { cx: X(i), cy: Y2(q.merit), r: i === S.round ? 6 : 4, fill: q.ok ? 'var(--s1)' : 'var(--bg)', stroke: q.ok ? 'var(--bg)' : 'var(--s1)', 'stroke-width': 2 }), g('text', { x: X(i), y: y2 + h2 + 22, 'text-anchor': 'middle' }, i ? `第 ${i} 轮` : '出发')]),
    g('line', { x1: X(S.round), x2: X(S.round), y1: top, y2: y2 + h2, stroke: 'var(--hit)', 'stroke-dasharray': '4 4' }),
    R.map((q, i) => g('rect', { x: X(i) - (w - l - rr) / m / 2, width: (w - l - rr) / m, y: 0, height: y2 + h2, fill: 'transparent', style: 'cursor:pointer', onclick: () => { rolling(false); S.round = i; render(); }, onpointermove: e => showTip(e, [i ? `第 ${i} 轮` : '出发点', `方向差 ${fix(q.gap, 2)}°` + (U[i] ? `，不加控制时 ${fix(U[i].gap, 2)}°` : ''), `综合分 ${fix(q.merit, 3)}，刚度 ${fix(q.stiffness, 0)} N/mm`, q.ok ? '合格' : '有工艺违规']), onpointerleave: hideTip }))));
}
const oldRender = render; render = function (f) { oldRender(f); if (S.pref !== all.pref || S.D !== all.D) { all.pref = S.pref; all.D = S.D; compare(); scatter(); } };

$('#play').onclick = () => play(!S.playing);
$('#pos').oninput = e => { play(false); S.pos = e.target.value / 1000; stamp = 1; };

// ---------------------------------------------------------------- 载入
let list = [];
async function open(id) {
  const q = list.find(c => c.id === id) || list[0]; if (!q) return;
  if (!cache.has(q.id)) { if (!S.D) $('#finding').textContent = `正在载入“${q.name}”……`; cache.set(q.id, prepare(await (await fetch('data/' + q.file)).json())); }
  Object.assign(S, { D: cache.get(q.id), step: -1, opt: -1, trial: -1, source: 'agent' });
  if (!S.D.runs[S.pref]) S.pref = 'balanced';
  S.round = 0; if (S.mode === 'round' && !S.D.iteration) S.mode = 'path';
  if (S.view === 'part') { menu(); all(); } else show(S.view);
}
const menu = () => $('#cases').replaceChildren(...list.map(c => h('button', { ariaPressed: String(S.D?.id === c.id), onclick: () => open(c.id) }, c.name)));
async function catalogue() { list = await (await fetch('data/index.json', { cache: 'no-store' })).json(); }

// ---------------------------------------------------------------- 三个页面之间切换
const VIEWS = { part: '方案', print: '打印后迭代' };
globalThis.FF = { S, $, h, g, fix, signed, C: () => C, LUT: () => LUT, bytes, lines, walk, paintGrid, showTip, hideTip, mix, still, seg: (e, i, n, f) => seg(e, i, n, f), pages: {}, list: () => list };
function show(v) {
  S.view = v; rolling(false); play(false);
  $('#views').replaceChildren(...Object.entries(VIEWS).map(([k, n]) => h('button', { ariaPressed: String(k === v), onclick: () => show(k) }, n)));
  document.querySelectorAll('[data-view]').forEach(e => { e.hidden = e.dataset.view !== v || (e.id === 'live' && !S.live); });
  $('#cases').hidden = v === 'evolve';
  if (v === 'part') { if (S.D) { menu(); all(); } } else FF.pages[v]?.();
}
FF.show = show; FF.finding = t => { $('#finding').textContent = t; };
colours();
const repaint = () => { colours(); if (S.D) { S.D.heat = null; draw(); compare(); } if (S.view !== 'part') FF.pages[S.view]?.(); };
const mo = new MutationObserver(repaint); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', repaint);
const ro = new ResizeObserver(() => { if (!S.D || S.view !== 'part') return; if (inRound()) rounds(); fit(); draw(); chart(); compare(); scatter(); }); ro.observe(stage);
requestAnimationFrame(frame);
show('part');
catalogue().then(() => open(location.hash.slice(1).replaceAll('-', '_'))).catch(e => { $('#finding').textContent = '数据没有读到：' + e.message; });
}
