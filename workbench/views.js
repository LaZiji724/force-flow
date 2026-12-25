// “打印后迭代”和“自我升级”两个页面。共用 app.js 里的画图工具（FF）。
{
const { S, h, g, fix, signed, showTip, hideTip, mix, seg } = FF;
const $ = s => document.querySelector(s), store = new Map();
const load = async f => { if (!store.has(f)) store.set(f, fetch('data/' + f, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)); return store.get(f); };
const pct = (v, n = 0) => (v < 0 ? '−' : '') + fix(Math.abs(v) * 100, n) + '%';
const nice = m => { const e = 10 ** Math.floor(Math.log10(m)), s = [1, 2, 2.5, 5, 10].map(q => q * e / 2).find(q => m / q <= 4); return Array.from({ length: Math.floor(m / s) + 1 }, (_, i) => i * s); };
const grid = (Y, a, u, l, r) => a.flatMap(v => [g('line', { x1: l, x2: r, y1: Y(v), y2: Y(v), stroke: 'var(--rule)' }), g('text', { x: l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, u(v))]);

// 坐标是 0.01 mm 的差分编码
const decode = a => { const p = new Float32Array(a.length); let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; p[i] = x / 100; p[i + 1] = y / 100; } return p; };
const once = (o, k, f) => o['_' + k] ||= f();
const trace = p => { const q = new Path2D(); for (let i = 0; i < p.length; i += 2) q[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); return q; };
const join = a => { const q = new Path2D(); a.forEach(p => q.addPath(trace(p))); return q; };
function shape(D) { return once(D, 'shape', () => { const q = new Path2D(); D.outline.forEach((p, i) => q[i ? 'lineTo' : 'moveTo'](p[0], p[1])); q.closePath(); for (const c of D.holes || []) { q.moveTo(c.c[0] + c.r, c.c[1]); q.arc(c.c[0], c.c[1], c.r, 0, 7); } return q; }); }
// 一块画布：at 给出看哪里（中心和放大倍数），paint(ctx, 每 mm 的像素) 负责画
function board(c, D, paint, at) {
  const w = c.clientWidth, hh = c.clientHeight, r = Math.min(devicePixelRatio || 1, 2.5); if (!w || !hh) return;
  c.width = w * r; c.height = hh * r;
  const b = D.bounds, a = b[2] - b[0], e = b[3] - b[1], rot = at?.rot ?? e > a * 1.15, [u, v] = rot ? [e, a] : [a, e], k = at?.k || Math.min((w - 24) / u, (hh - 24) / v), cx = at?.x ?? (b[0] + b[2]) / 2, cy = at?.y ?? (b[1] + b[3]) / 2, x = c.getContext('2d');
  rot ? x.setTransform(0, k * r, k * r, 0, (w / 2 - cy * k) * r, (hh / 2 - cx * k) * r) : x.setTransform(k * r, 0, 0, -k * r, (w / 2 - cx * k) * r, (hh / 2 + cy * k) * r);
  x.lineCap = x.lineJoin = 'round'; paint(x, k); return { k, rot, w, hh, cx, cy, r };
}
const height = (D, w, max = 420) => { const b = D.bounds, a = b[2] - b[0], e = b[3] - b[1]; return Math.round(Math.min(max, Math.max(150, (w - 24) * (e > a * 1.15 ? a / e : e / a) + 24))); };

// ---------------------------------------------------------------- 打印后迭代
const P = { id: null, at: 1, layer: 'dev' };
FF.pages.print = async () => {
  const box = $('#printed'), all = (await Promise.all(FF.list().map(async c => [c, await load(`loop_${c.id}.json`)]))).filter(q => q[1]);
  if (S.view !== 'print') return;
  if (!all.length) { FF.finding('还没有打印后迭代的数据。在终端运行 python -m forceflow loop 就会生成。'); return box.replaceChildren(); }
  $('#cases').replaceChildren(...all.map(([c]) => h('button', { ariaPressed: String(c.id === (P.id ||= all[0][0].id)), onclick: () => { P.id = c.id; P.at = 1; FF.pages.print(); } }, c.name)));
  const D = (all.find(q => q[0].id === P.id) || all[0])[1], V = D.versions, n = V.length, first = V[0], last = V[n - 1], top1 = D.best || n, miss = v => v.predicted / v.measured - 1, ctl = D.control?.[0];
  P.at = Math.min(P.at, n);
  FF.finding(`${D.name}：打印 ${n} 版，采用第 ${top1} 版。` + (n > 1 ? `刚度预测和试验的差从 ${pct(Math.abs(miss(first)))} 降到 ${pct(Math.abs(miss(last)), 1)}。` : `刚度预测和试验差 ${pct(Math.abs(miss(first)))}。`) + (D.source === '模拟' ? '这里的“打印”和“试验”都是电脑模拟的，用来先把流程跑通。' : ''));
  const steps = { 0: '校准件', ...Object.fromEntries(V.map(v => [v.n, `第 ${v.n} 版${v.n === top1 ? ' ✓' : ''}`])) };
  const bar = h('div', { className: 'seg' }), layer = h('div', { className: 'seg' }), big = h('canvas', { className: 'sheet' }), zoom = h('canvas', { className: 'sheet' }), note = h('p', { className: 'hint' }), key = h('div', { className: 'keys' }), learn = h('table', { className: 'plain' }), words = h('p', {});
  const zoomBox = h('figure', {}, zoom, h('figcaption', {}));
  box.replaceChildren(
    D.source === '模拟' ? h('p', { className: 'sim' }, h('b', {}, '模拟数据。'), '现在没有打印机，这里用一台虚拟打印机代替。它的真实脾气对智能体保密，智能体只能看到“照片描出的轨迹”和“试验机读数”。换成真打印机时，把实测文件放进同一个入口就行。') : h('p', { className: 'sim' }, h('b', {}, '实测数据。')),
    h('div', { className: 'bar' }, bar, layer), h('div', { className: 'duo' }, h('div', {}, big, key, note), h('div', {}, h('h2', {}, '智能体学到了什么'), words, learn, zoomBox)),
    h('div', { className: 'pair' }, h('div', {}, h('h2', {}, '预测和试验对得上吗'), h('div', { id: 'pc1' })), h('div', {}, h('h2', {}, '丝落在了该在的地方吗'), h('div', { id: 'pc2' }))));
  seg(bar, steps, String(P.at), k => { P.at = +k; FF.pages.print(); });
  layer.hidden = !P.at; seg(layer, { dev: '轨迹偏差', stress: '按实物重算的应力' }, P.layer, k => { P.layer = k; FF.pages.print(); });
  const C = FF.C(), v = V[P.at - 1], T = D.truth, line = (c, s, dash) => h('span', {}, h('i', { style: dash ? `background:repeating-linear-gradient(90deg,${c} 0 5px,transparent 5px 9px);height:2px` : `background:${c}` }), s);
  const row = (a, ...b) => h('tr', {}, h('th', { scope: 'row' }, a), b.map(q => h('td', {}, q))), drag = d => d.kind === 'none' ? '没有偏差' : d.kind === 'lag' ? `落后喷头 ${fix(d.size, 2)} mm` : `弯道向外偏，系数 ${fix(d.size, 2)}`;
  if (!P.at) {
    const c = D.coupon; if (!c) return;
    const tr = once(c, 'tr', () => c.tracks.map(decode)), cm = once(c, 'cm', () => c.commands.map(decode)), all = tr.flatMap(p => [...p]), xs = all.filter((_, i) => i % 2 === 0), ys = all.filter((_, i) => i % 2), B = { bounds: [Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3] };
    big.style.height = Math.min(460, Math.max(300, big.clientWidth * .75)) + 'px';
    const m = board(big, B, (x, k) => {
      tr.forEach((p, i) => { x.lineWidth = 1; x.globalAlpha = .9; x.strokeStyle = c.good[i].every(Boolean) ? C.fiber : C.bad; x.stroke(trace(p)); });
      x.globalAlpha = 1; x.setLineDash([1.5, 1.2]); x.lineWidth = 1.4 / k; x.strokeStyle = C.hit; cm.forEach(p => x.stroke(trace(p))); x.setLineDash([]);
    }, { rot: false });
    if (m) { const x = big.getContext('2d'); x.setTransform(m.r, 0, 0, m.r, 0, 0); x.font = '600 13px "PingFang SC","Noto Sans SC",sans-serif'; x.textAlign = 'center'; tr.forEach((p, i) => { const u = (p[p.length - 2] - m.cx) * m.k + m.w / 2, w = -(p[p.length - 1] - m.cy) * m.k + m.hh / 2; x.fillStyle = c.good[i].every(Boolean) ? C.ink : C.bad; x.fillText('R' + c.radii[i], u, w - 6 + (i % 2 ? 0 : 0)); }); }
    key.replaceChildren(line(C.fiber, '丝，三件都合格'), line(C.bad, '丝，有起皱或扭转'), line(C.hit, '喷头走的路径', 1));
    note.textContent = '先打一小片校准件：十个直角弯，半径从 14 mm 到 3 mm。便宜又快，一次就能学到两件事：多急的弯会坏，丝会偏离喷头多远。';
    words.textContent = `三种假设里，“${c.drag.text}”最符合实测。`;
    learn.replaceChildren(h('thead', {}, h('tr', {}, ['', '剩余误差'].map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, row('假设没有偏差', fix(c.fit.none, 3) + ' mm'), row('假设丝拖在后面，切内角', fix(c.fit.lag, 3) + ' mm'), row('假设丝向弯外侧偏', fix(c.fit.out, 3) + ' mm'),
      row('学到的最小转弯半径', `${c.radius} mm` + (T ? `（真实 ${T.min_radius} mm，原来假设 ${first.knew.min_radius === c.radius ? 8 : first.knew.min_radius} mm）` : ''))));
    zoomBox.hidden = true;
  } else {
    big.style.height = height(D, big.clientWidth || 600) + 'px';
    const G = D.grid, des = once(v.design, 'L', () => v.design.paths.map(decode)), tr = once(v, 'tr', () => v.tracks.map(decode)), cm = once(v, 'cm', () => v.commands.map(decode)), top = 60;
    const heat = () => { if (v._for !== FF.LUT()) { v._img = FF.paintGrid(G, FF.bytes(v.stress), FF.LUT()); v._for = FF.LUT(); } return v._img; };
    const paint = near => (x, k) => {
      const sh = shape(D); x.save(); x.clip(sh, 'evenodd');
      if (P.layer === 'stress') { x.imageSmoothingEnabled = true; x.drawImage(heat(), G.x0, G.y0, G.nx * G.h, G.ny * G.h); } else { x.fillStyle = C.soft; x.fill(sh, 'evenodd'); } x.restore();
      if (P.layer === 'stress' && !near) { x.globalAlpha = .7; x.lineWidth = .35; x.strokeStyle = C.fiber; x.stroke(once(v, 'all', () => join(tr))); x.globalAlpha = 1; }
      else {
        const bins = once(v, 'bins', () => { const q = Array.from({ length: 11 }, () => new Path2D()); tr.forEach((p, i) => { let px, py; FF.walk(p, 2, (X, Y, n) => { if (n) { const a = v.off[i], b = q[Math.min(10, Math.round((a[Math.min(n, a.length - 1)] || 0) / top * 10))]; b.moveTo(px, py); b.lineTo(X, Y); } px = X; py = Y; }); }); return q; });
        x.lineWidth = near ? .55 : Math.max(.6, 1 / k); bins.forEach((p, i) => { x.strokeStyle = mix(near ? C.fiber : C.ghost, C.hit, i / 10); x.stroke(p); });
      }
      if (near) { x.setLineDash([.8, .5]); x.lineWidth = 1.6 / k; x.lineCap = 'butt'; x.strokeStyle = C.s1; x.stroke(join(des)); x.setLineDash([.25, .45]); x.strokeStyle = C.s3; x.stroke(join(cm)); x.setLineDash([]); }
      x.strokeStyle = C.ink; x.lineWidth = 1.5 / k; x.stroke(sh);
    };
    const m = board(big, D, paint(false));
    if (m && v.strain.length) { const x = big.getContext('2d'); for (const q of v.strain) { x.save(); x.translate(q.x, q.y); x.rotate(q.angle * Math.PI / 180); x.fillStyle = C.s3; x.strokeStyle = C.bg; x.lineWidth = 1.5 / m.k; x.beginPath(); x.rect(-3, -1.2, 6, 2.4); x.fill(); x.stroke(); x.restore(); } }
    zoomBox.hidden = false; zoom.style.height = '230px';
    board(zoom, D, paint(true), { x: v.worst[0], y: v.worst[1], k: 16 });
    zoomBox.lastChild.textContent = `这一版偏得最多的地方，放大看：偏 ${fix(v.worst[2], 2)} mm。蓝色虚线是设计，绿色点线是喷头走的路，粗线是丝实际落的位置。`;
    key.replaceChildren(...(P.layer === 'stress' ? [h('span', {}, '应力 0', h('i', { className: 'ramp', style: `background:linear-gradient(90deg,${C.heat0},${C.heat1},${C.heat2})` }), fix(G.top, 0) + ' MPa')] : [h('span', {}, '偏差 0', h('i', { className: 'ramp', style: `background:linear-gradient(90deg,${C.ghost},${C.hit})` }), '0.6 mm 以上')]), line(C.s3, '应变片'));
    note.textContent = P.layer === 'stress' ? '把丝实际落下的位置放回有限元，重新算出的应力。下一版就按这张图重新定方向。' : '每一段丝离设计位置有多远。';
    const L = v.learned;
    words.textContent = `设计时预测刚度 ${fix(v.predicted, 0)}，按实物轨迹重算 ${fix(v.replayed, 0)}，试验测得 ${fix(v.measured, 0)} N/mm。` + (v.printed_ok ? '实物没有工艺违规。' : `实物有 ${fix(v.printed_bad ?? 0, 2)}% 的丝长${L && L.spacing > v.knew.spacing ? '挤得太近，下一版把间距留宽' : '违规'}。`);
    learn.replaceChildren(h('thead', {}, h('tr', {}, ['', '设计这一版时以为', '测完以后改成', ...(T ? ['真实值'] : [])].map(t => h('th', { scope: 'col' }, t)))), h('tbody', {},
      row('沿丝方向的模量', fix(v.knew.E1 / 1000, 1) + ' GPa', L ? fix(L.E1 / 1000, 1) + ' GPa' : '不变', ...(T ? [fix(T.E1 / 1000, 1) + ' GPa'] : [])),
      row('带丝偏差', drag(v.knew.drag), L ? drag(L.drag) : '不变', ...(T ? [drag(T.drag)] : [])),
      row('最小转弯半径', v.knew.min_radius + ' mm', '由校准件学到', ...(T ? [T.min_radius + ' mm'] : [])),
      v.knew.spacing && row('设计时丝的最小间距', fix(v.knew.spacing, 2) + ' mm', L ? fix(L.spacing, 2) + ' mm' : '不变', ...(T ? ['—'] : []))));
  }
  // 预测与试验
  const c1 = $('#pc1'), w = c1.clientWidth, H = 230, l = 56, cw = w - l - 10, mx = Math.max(...V.flatMap(v => [v.predicted, v.measured]), ...(ctl ? [ctl.predicted, ctl.measured] : [])) * 1.12, Y = q => 20 + (H - 60) * (1 - q / mx);
  const cols = [...(ctl ? [['不学习', ctl]] : []), ...V.map(v => [`第 ${v.n} 版`, v])], bw = Math.min(34, cw / cols.length / 3.4), X = i => l + cw * (i + .5) / cols.length;
  c1.append(h('p', { className: 'keys' }, line('var(--s2)', '设计时预测'), line('var(--s1)', D.source === '模拟' ? '模拟试验' : '试验')), g('svg', { height: H, role: 'img', 'aria-label': '每一版的预测刚度和试验刚度' }, grid(Y, nice(mx), q => fix(q, 0), l, w - 10),
    cols.flatMap(([n, v], i) => [[-bw - 1, v.predicted, 'var(--s2)'], [1, v.measured, 'var(--s1)']].map(([o, q, c]) => g('rect', { x: X(i) + o, y: Y(q), width: bw, height: Y(0) - Y(q), rx: 3, fill: c, onpointermove: e => showTip(e, [n, `预测 ${fix(v.predicted, 0)} N/mm`, `试验 ${fix(v.measured, 0)} N/mm`, `差 ${pct(miss(v), 1)}`]), onpointerleave: hideTip })).concat(
      g('text', { x: X(i), y: H - 20, 'text-anchor': 'middle', class: 'ink' }, n), g('text', { x: X(i), y: H - 3, 'text-anchor': 'middle' }, `差 ${pct(Math.abs(miss(v)), 1)}`)))));
  const c2 = $('#pc2'), dm = Math.max(...cols.map(q => q[1].dev[1])) * 1.15, Y2 = q => 20 + (H - 60) * (1 - q / dm);
  c2.append(h('p', { className: 'keys' }, line('var(--s1)', '95% 的丝长偏差不超过')), g('svg', { height: H, role: 'img', 'aria-label': '每一版的轨迹偏差' }, grid(Y2, nice(dm), q => fix(q, 2), l, w - 10),
    cols.flatMap(([n, v], i) => [g('rect', { x: X(i) - bw / 2, y: Y2(v.dev[1]), width: bw, height: Math.max(Y2(0) - Y2(v.dev[1]), 1), rx: 3, fill: 'var(--s1)', onpointermove: e => showTip(e, [n, `平均偏差 ${fix(v.dev[0], 3)} mm`, `95% 不超过 ${fix(v.dev[1], 3)} mm`]), onpointerleave: hideTip }), g('text', { x: X(i), y: H - 20, 'text-anchor': 'middle', class: 'ink' }, n), g('text', { x: X(i), y: H - 3, 'text-anchor': 'middle' }, `${fix(v.dev[1], 2)} mm`)])));
  box.append(h('p', { className: 'end' }, `${D.done}。` + (ctl ? `“不学习”是同一台打印机直接打第一版设计、不校准也不修正的结果：预测差 ${pct(Math.abs(miss(ctl)), 1)}，丝偏离设计最多 ${fix(ctl.worst[2], 2)} mm${ctl.printed_ok ? '' : '，打出来有工艺违规'}。` : '') + `按实物轨迹重算的综合分：` + V.map(v => `第 ${v.n} 版 ${fix(v.printed_merit, 3)}${v.printed_ok ? '' : '（有违规）'}`).join('，') + '。'));
};

let W0 = innerWidth; addEventListener('resize', () => { if (innerWidth !== W0) { W0 = innerWidth; FF.pages[S.view]?.(); } });
}
