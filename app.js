// 展示页。轨迹坐标是 0.01 mm 的差分编码，数据由 更新数据.py 生成。
{
const $ = s => document.querySelector(s), still = matchMedia('(prefers-reduced-motion:reduce)');
const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) k in e ? e[k] = v : e.setAttribute(k, v); e.append(...kids.flat().filter(x => x != null && x !== false)); return e; };
const css = n => getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim();
const hex = c => [1, 3, 5].map(i => parseInt((c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c).substr(i, 2), 16));
const get = f => fetch(f).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
const num = (v, n = 0) => Number(v).toFixed(n), sign = v => (v < 0 ? '−' : '+') + num(Math.abs(v), 3);

// ---------- 几何
const decode = a => { const p = new Float32Array(a.length); let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; p[i] = x / 100; p[i + 1] = y / 100; } return p; };
const trace = p => { const q = new Path2D(); for (let i = 0; i < p.length; i += 2) q[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); return q; };
const strands = t => t.L = t.L || t.paths.map(decode);
const drawn = t => { if (!t.all) { t.all = new Path2D(); strands(t).forEach(p => t.all.addPath(trace(p))); } return t.all; };
function shape(D) {
  if (!D.shape) { const q = D.shape = new Path2D(); D.outline.forEach((p, i) => q[i ? 'lineTo' : 'moveTo'](p[0], p[1])); q.closePath(); for (const o of D.holes) { q.moveTo(o.c[0] + o.r, o.c[1]); q.arc(o.c[0], o.c[1], o.r, 0, 7); } }
  return D.shape;
}
const phone = matchMedia('(max-width:600px)');
const turned = D => { const b = D.bounds; return b[3] - b[1] > (b[2] - b[0]) * 1.15; };   // 竖长的构件横过来显示，手机上的主图例外
function heat(D) {
  const key = css('heat0'); if (D.heat && D.heatKey === key) return D.heat;
  const G = D.grid, stops = ['heat0', 'heat1', 'heat2'].map(n => hex(css(n))); D.heatKey = key;
  let v = Uint8Array.from(atob(G.stress), c => c.charCodeAt(0)); const inside = v;
  for (let n = 0; n < 3; n++) { const o = Uint8Array.from(v); for (let i = 0; i < v.length; i++) if (v[i] === 255) for (const j of [i - 1, i + 1, i - G.nx, i + G.nx]) if (v[j] < 255) { o[i] = v[j]; break; } v = o; }
  const c = h('canvas', { width: G.nx, height: G.ny }), x = c.getContext('2d'), im = x.createImageData(G.nx, G.ny);
  for (let i = 0; i < inside.length; i++) { const t = Math.min(v[i], 254) / 127, k = Math.min(t | 0, 1), f = t - k; for (let j = 0; j < 3; j++) im.data[i * 4 + j] = stops[k][j] + (stops[k + 1][j] - stops[k][j]) * f; im.data[i * 4 + 3] = v[i] === 255 ? 0 : 255; }
  x.putImageData(im, 0, 0); return D.heat = c;
}
function board(c, D, o = {}) {      // 摆好画布，返回毫米坐标的画笔和换算
  const w = c.clientWidth, b = D.bounds, rot = o.rot ?? turned(D), a = b[2] - b[0], e = b[3] - b[1], [u, v] = rot ? [e, a] : [a, e], pad = o.pad || [6, 6], r = Math.min(devicePixelRatio || 1, 2.5);
  const H = Math.round(o.height || Math.min(o.max || 460, (w - pad[0] * 2) * v / u + pad[1] * 2)); c.style.height = H + 'px'; c.width = w * r; c.height = H * r;
  const k = o.k || Math.min((w - pad[0] * 2) / u, (H - pad[1] * 2) / v), cx = o.x ?? (b[0] + b[2]) / 2, cy = o.y ?? (b[1] + b[3]) / 2, x = c.getContext('2d');
  const world = () => rot ? x.setTransform(0, k * r, k * r, 0, (w / 2 - cy * k) * r, (H / 2 - cx * k) * r) : x.setTransform(k * r, 0, 0, -k * r, (w / 2 - cx * k) * r, (H / 2 + cy * k) * r);
  world(); x.lineCap = x.lineJoin = 'round';
  return { x, k, w, H, rot, world, flat: () => x.setTransform(r, 0, 0, r, 0, 0), at: (X, Y) => rot ? [(Y - cy) * k + w / 2, (X - cx) * k + H / 2] : [(X - cx) * k + w / 2, -(Y - cy) * k + H / 2] };
}
function body(m, D, hot) {
  const { x, k } = m, s = shape(D), G = D.grid;
  x.save(); x.clip(s, 'evenodd');
  if (G && hot) { x.imageSmoothingEnabled = true; x.globalAlpha = .85; x.drawImage(heat(D), G.x0, G.y0, G.nx * G.h, G.ny * G.h); } else { x.fillStyle = css('heat0'); x.fill(s, 'evenodd'); }
  x.restore(); return () => { x.strokeStyle = css('ink'); x.lineWidth = 1.5 / k; x.stroke(s); };
}
function rings(m, t, r = 8) {
  m.flat(); for (const q of t.hot) { const [u, v] = m.at(q[1], q[2]); for (const [w, c] of [[r / 2 + 1, 'bg'], [r / 4 + .5, 'bad']]) { m.x.beginPath(); m.x.arc(u, v, r, 0, 7); m.x.lineWidth = w; m.x.strokeStyle = css(c); m.x.stroke(); } }
}

// ---------- 五种铺法
const S = { part: 1, method: 'agent_balanced', pos: 1, playing: false, paper: 2, pick: 'corner-921' };
let P, X, L;
const part = () => P.parts[S.part], lay = () => part().methods[S.method];
function fixture(m, D) {     // 固定端画斜线，载荷画箭头
  const { x, k, w, H } = m, b = D.bounds, hatch = q => { m.world(); x.save(); x.clip(shape(D), 'evenodd'); x.beginPath(); x.rect(q[0], q[1], q[2] - q[0], q[3] - q[1]); x.clip(); x.beginPath(); for (let i = q[0] - (q[3] - q[1]); i < q[2]; i += 3.2) { x.moveTo(i, q[1]); x.lineTo(i + q[3] - q[1], q[3]); } x.globalAlpha = .28; x.strokeStyle = css('ink'); x.lineWidth = 1 / k; x.stroke(); x.restore(); };
  D.supports.forEach(s => hatch(s.box)); D.loads.forEach(l => l.type === 'displacement' && hatch(l.box)); m.flat();
  x.font = '600 14px "PingFang SC","Microsoft YaHei",sans-serif'; x.textBaseline = 'middle';
  const mid = q => m.at((Math.max(q[0], b[0]) + Math.min(q[2], b[2])) / 2, (Math.max(q[1], b[1]) + Math.min(q[3], b[3])) / 2);
  const side = !m.rot && turned(D), low = Math.max(m.at(b[0], b[1])[1], m.at(b[2], b[3])[1]) + 16;
  const say = (t, u, v) => { const half = x.measureText(t).width / 2 + 3; u = Math.min(Math.max(u, half), w - half); x.textAlign = 'center'; x.fillStyle = css('ink'); x.fillText(t, u, v); };
  const aside = (t, v) => { x.textAlign = 'left'; x.fillStyle = css('ink'); x.fillText(t, m.at(b[2], 0)[0] + 12, v); };
  D.supports.forEach(s => side ? aside('固定', mid(s.box)[1]) : say('固定', mid(s.box)[0], low));
  for (const l of D.loads) {
    const f = l.F || [l.ux || 0, l.uy || 0], n = Math.hypot(...f), c = l.type === 'pin' ? m.at(...D.holes[l.hole].c) : mid(l.box), o = m.at(0, 0), q = m.at(f[0] / n, f[1] / n), g = Math.hypot(q[0] - o[0], q[1] - o[1]), d = [(q[0] - o[0]) / g, (q[1] - o[1]) / g], len = l.type === 'force' ? 38 : 34, s = l.type === 'force' ? 0 : -len / 2;
    const a = [c[0] + d[0] * s, c[1] + d[1] * s], z = [a[0] + d[0] * len, a[1] + d[1] * len];
    for (const [lw, col, r] of [[8, 'bg', 10], [3.5, 'load', 7]]) { x.strokeStyle = x.fillStyle = css(col); x.lineWidth = lw; x.beginPath(); x.moveTo(...a); x.lineTo(z[0] - d[0] * 6, z[1] - d[1] * 6); x.stroke(); x.beginPath(); x.moveTo(z[0] + d[0] * (r - 5), z[1] + d[1] * (r - 5)); x.lineTo(z[0] - d[0] * 8 - d[1] * r, z[1] - d[1] * 8 + d[0] * r); x.lineTo(z[0] - d[0] * 8 + d[1] * r, z[1] - d[1] * 8 - d[0] * r); x.fill(); }
    const t = l.F ? `受力 ${n} N` : `拉开 ${n} mm`; side ? aside(t, c[1]) : say(t, c[0], low);
  }
}
function stage() {
  const D = part(), t = lay(), m = board($('#stage'), D, phone.matches ? { pad: [6, 28], max: 440, rot: false } : { pad: [22, 30], max: 480 }), x = m.x, edge = body(m, D, true);
  x.strokeStyle = css('fiber'); x.lineWidth = Math.max(.42, 1 / m.k);
  let tip = null;
  if (S.pos >= 1) x.stroke(drawn(t));
  else {
    x.globalAlpha = .16; x.stroke(drawn(t)); x.globalAlpha = 1; let left = t.length * S.pos; x.beginPath();
    for (const p of strands(t)) { if (left <= 0) break; x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) { const d = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]), f = d ? Math.min(1, left / d) : 1; tip = [p[i - 2] + (p[i] - p[i - 2]) * f, p[i - 1] + (p[i + 1] - p[i - 1]) * f]; x.lineTo(...tip); left -= d; if (left <= 0) break; } }
    x.stroke();
  }
  edge(); fixture(m, D); if (S.pos >= 1) rings(m, t, phone.matches ? 5 : 8);
  if (tip) { m.flat(); x.beginPath(); x.arc(...m.at(...tip), 6, 0, 7); x.fillStyle = css('load'); x.fill(); x.lineWidth = 2; x.strokeStyle = css('bg'); x.stroke(); }
}
let last = 0;
function tick(now) {
  if (!S.playing) return; S.pos = Math.min(1, S.pos + Math.min(now - last, 60) / 12000); last = now;
  if (S.pos >= 1) halt(); stage(); if (S.playing) requestAnimationFrame(tick);
}
const halt = () => { S.playing = false; S.pos = 1; $('#play').textContent = '按打印顺序播放'; };
$('#play').onclick = () => { if (S.playing) { halt(); return stage(); } S.playing = true; S.pos = 0; $('#play').textContent = '停止播放'; last = performance.now(); requestAnimationFrame(tick); };
const seg = (box, items, now, on) => $(box).replaceChildren(...items.map(([k, n]) => h('button', { 'aria-pressed': String(k === now), onclick: () => on(k) }, n)));
const verdict = t => h('span', { className: t.ok ? 'yes' : 'no' }, t.ok ? '✓ 合格' : `✕ ${num(t.violation, 1)}% 丝长违规`);
function reading() {
  const D = part(), t = lay(), M = D.methods, A = M.agent_balanced, rel = (a, b) => { const d = Math.round((a / b - 1) * 100); return d ? `${d > 0 ? '高' : '低'} ${Math.abs(d)}%` : '相同'; };
  const cuts = t.strands === 1 ? '一根丝从头铺到尾，中途不用剪' : `用 ${t.strands} 根丝铺完一层`;
  return D.description + (turned(D) && !phone.matches ? '图里横过来画，右边是上端。' : '') + {
    agent_balanced: `智能体${cuts}，工艺校验合格。刚度比 CAIO ${rel(A.stiffness, M.caio.stiffness)}，比直线铺放${rel(A.stiffness, M.straight.stiffness)}。`,
    caio: `CAIO ${cuts}，刚度比智能体${rel(t.stiffness, A.stiffness)}。`,
    fixed: `用固定的权重自动搜索参数，${cuts}，刚度比智能体${rel(t.stiffness, A.stiffness)}。`,
    streamline: `直接照着应力流线铺，最急的弯半径只有 ${num(t.radius, 1)} mm，而要求不小于 ${D.min_radius} mm，所以打不出来。`,
    straight: `直线铺放要用 ${t.strands} 根丝，遇到孔就断开，刚度比智能体${rel(t.stiffness, A.stiffness)}。`,
  }[S.method];
}
function show() {
  const D = part(), order = Object.keys(P.names);
  seg('#parts', P.parts.map((p, i) => [i, p.name]), S.part, k => { S.part = k; halt(); show(); });
  const go = k => { S.method = k; halt(); show(); };
  seg('#methods', order.map(k => [k, P.names[k]]), S.method, go);
  $('#top').textContent = `铺丝前的应力，0 到 ${num(D.grid.top)} MPa`; $('#reading').textContent = reading();
  $('#table').replaceChildren(h('thead', {}, h('tr', {}, ['铺法', '工艺校验', '丝的根数', '总丝长 m', '刚度 N/mm', '综合分'].map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, order.map(k => { const t = D.methods[k]; return h('tr', { className: k === S.method ? 'on' : '' }, h('th', { scope: 'row' }, h('button', { onclick: () => go(k) }, P.names[k])), [verdict(t), t.strands, num(t.length / 1000, 2), num(t.stiffness), num(t.merit, 3).replace('-', '−')].map((v, i) => h('td', { 'data-label': ['工艺校验', '丝的根数', '总丝长 m', '刚度 N/mm', '综合分'][i] }, v))); })));
  stage();
}

// ---------- 一次真实的取舍
function choice() {
  const E = P.example, D = P.parts.find(p => p.id === E.part), all = [Object.assign(E.base, { action: '处理前' }), ...E.options];
  if (!$('#choice').children.length) {
    $('#choice').append(...all.map((t, i) => h('figure', { className: i - 1 === E.chosen ? 'on' : '' }, h('canvas', { role: 'img', 'aria-label': t.action + '铺出来的样子' }), h('figcaption', {}, h('b', {}, t.action + (i - 1 === E.chosen ? '（选用）' : '')), verdict(t), h('br'), `综合分 ${num(t.merit, 3)}`))));
    $('#why').textContent = `问题：${E.problem}，${E.severity}。${E.reason}`;
  }
  $('#choice').querySelectorAll('canvas').forEach((c, i) => { const m = board(c, D, phone.matches ? { height: c.clientWidth * .95, k: c.clientWidth / 45, x: 0, y: -1, rot: false } : { height: c.clientWidth * .82, k: c.clientWidth / 64, x: 0, y: -14 }), edge = body(m, D, true); m.x.strokeStyle = css('fiber'); m.x.lineWidth = .42; m.x.stroke(drawn(all[i])); edge(); rings(m, all[i], 7); });
}

// ---------- 考试
const NAME = { evolved: '智能体', v2: '智能体，升级前', caio: 'CAIO', fixed: '固定权重搜索', level_set: '水平集梯度优化', straight: '直线铺放', streamline: '应力流线' };
const letter = p => p.name + ' ' + '甲乙丙'[+p.id.slice(-1) - 1];
const tip = $('#tip'), over = (e, t) => { tip.textContent = t; tip.style.whiteSpace = 'pre-line'; tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8) + 'px'; tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 12) + 'px'; };
const hint = (el, t) => { el.addEventListener('pointermove', e => e.pointerType === 'mouse' && over(e, t)); el.addEventListener('pointerleave', () => { tip.hidden = true; }); return el; };
function exam() {
  const Q = [...X.earlier.map(p => p.summary), X.summary], q = Q[S.paper];
  seg('#papers', Q.map((p, i) => [i, [`第${'一二三'[i]}次，`, h('span', { style: 'display:inline-block' }, `${p.evolved.of} 个构件`)]]), S.paper, k => { S.paper = k; exam(); });
  $('#bars').replaceChildren(...Object.keys(NAME).sort((a, b) => q[b].mean - q[a].mean).map(k => hint(h('div', { className: 'hbar' + (k === 'evolved' ? ' me' : '') }, h('span', {}, NAME[k]), h('span', {}, h('i', { style: `width:calc(${q[k].mean / .72} * var(--span))` }), num(q[k].mean, 3), h('small', {}, `${q[k].ok}/${q[k].of} 合格`))), `${NAME[k]}\n平均综合分 ${num(q[k].mean, 3)}\n${q[k].of} 个构件里 ${q[k].ok} 个合格`)));
  const lo = .4, hi = .9, at = v => (v - lo) / (hi - lo) * 100;
  $('#pairs').replaceChildren(...X.parts.map(p => { const a = p.rows.evolved.merit, c = p.rows.caio.merit; return hint(h('button', { 'aria-pressed': String(p.id === S.pick), 'aria-label': `${letter(p)}：智能体 ${num(a, 3)}，CAIO ${num(c, 3)}`, onclick: () => { S.pick = p.id; exam(); shots().then(() => phone.matches && $('#shotname').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' })); } }, h('span', {}, letter(p)), h('span', { className: 'track' }, h('u', { style: `left:${at(Math.min(a, c))}%;width:${Math.abs(at(a) - at(c))}%` }), h('i', { className: 'dot', style: `left:${at(c)}%` }), h('i', { className: 'dot me', style: `left:${at(a)}%` }))), `${letter(p)}\n智能体 ${num(a, 3)}\nCAIO ${num(c, 3)}\n相差 ${sign(a - c)}`); }), h('div', { className: 'axis' }, ...[.4, .5, .6, .7, .8, .9].map(v => h('span', { style: `left:${at(v)}%` }, num(v, 1)))));
}
async function shots() {
  L = L || await get('data/exam-paths.json'); const D = X.parts.find(p => p.id === S.pick), keys = ['evolved', 'caio', 'straight'];
  $('#shotname').textContent = `${letter(D)}：三种做法铺出来的样子`;
  $('#shots').replaceChildren(...keys.map(k => { const r = D.rows[k]; return h('figure', {}, h('canvas', { role: 'img', 'aria-label': NAME[k] + '的轨迹' }), h('figcaption', {}, h('b', {}, NAME[k]), '　', h('span', { className: r.ok ? 'yes' : 'no' }, r.ok ? '✓ 合格' : '✕ 不合格'), h('br'), `综合分 ${num(r.merit, 3)}，${r.strands} 根丝，刚度 ${num(r.stiffness)} N/mm`)); }));
  $('#shots').querySelectorAll('canvas').forEach((c, i) => { const t = (D.t = D.t || {})[keys[i]] ||= { paths: L[`${D.id}/${keys[i]}`] }, m = board(c, D, { max: phone.matches ? 230 : 300 }), edge = body(m, D); m.x.strokeStyle = css('fiber'); m.x.lineWidth = Math.max(.42, .8 / m.k); m.x.stroke(drawn(t)); edge(); });
}

const oops = where => e => { console.error(e); $(where).textContent = '数据没有载入，请检查网络后刷新页面。'; };
get('data/parts.json').then(d => { P = d; show(); choice(); }).catch(oops('#reading'));
get('data/exam.json').then(d => { X = d; exam(); return shots(); }).catch(oops('#shotname'));
const again = () => { if (P) { show(); choice(); } if (X && L) shots(); };
let W = innerWidth; addEventListener('resize', () => { if (innerWidth !== W) { W = innerWidth; again(); } });
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', again);
}
