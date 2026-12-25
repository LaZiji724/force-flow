// 新手引导。用法：guide('页面代号', '页面名字', 步骤)，返回一个重新打开引导的函数。
// 步骤：{ at: 选择器（可以没有）, title, what: 干什么用的, how: 怎么操作, before: 先做的事 }
// “今天不再提醒”记当天日期，第二天失效；“以后不再提醒”要再确认一次。两个页面分开记。
function guide(id, page, steps, { extra = '', done } = {}) {
  const key = 'guide-' + id, now = new Date(), today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
  const mem = (box, v) => { try { return v === undefined ? globalThis[box].getItem(key) : globalThis[box].setItem(key, v); } catch { return null; } };   // 有的浏览器禁止存储
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const btn = (text, cls, on) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; return b; };
  const small = matchMedia('(max-width:600px)'), still = matchMedia('(prefers-reduced-motion:reduce)');
  let i = 0, spot, card, sure, from, turn = 0;

  const target = () => steps[i].at && [...document.querySelectorAll(steps[i].at)].find(e => e.getBoundingClientRect().height > 0);
  const ready = async () => { for (let n = 0; n < 40 && steps[i].at && !target(); n++) await new Promise(r => setTimeout(r, 100)); };

  function place(scroll) {
    if (!card) return;
    const t = target(), vh = innerHeight, vw = document.documentElement.clientWidth, gap = 14, long = card.querySelector('.g-long');
    if (long) long.hidden = true;
    let ch = card.offsetHeight;
    if (long && t && t.getBoundingClientRect().height + ch + 54 > vh) { long.hidden = false; ch = card.offsetHeight; }   // 目标太高，一屏放不下
    spot.className = t ? '' : 'none'; card.classList.toggle('fixed', !t);
    const pad = small.matches ? ch + 24 + 'px' : '0px';
    if (document.body.style.getPropertyValue('--g-pad') !== pad) document.body.style.setProperty('--g-pad', pad);
    if (!t) {
      spot.style.cssText = ''; card.style.cssText = small.matches ? '' : `left:${(vw - card.offsetWidth) / 2}px;top:${Math.max(12, (vh - ch) / 2)}px`;
      if (scroll) scrollTo({ top: 0 });
      return;
    }
    const b = t.getBoundingClientRect(), x = b.left + scrollX, y = b.top + scrollY, m = 6;
    spot.style.cssText = `left:${Math.max(4, x - m)}px;top:${y - m}px;width:${Math.min(vw - 4, x + b.width + m) - Math.max(4, x - m)}px;height:${b.height + 2 * m}px`;
    let top;
    if (small.matches) {                                  // 手机：小窗贴在屏幕底部，目标放在它上面
      const room = vh - ch - 20; card.style.cssText = '';
      top = b.height + 24 < room ? y - (room - b.height) / 2 : y - 16;
    } else {
      const cw = card.offsetWidth, left = Math.min(Math.max(12, x), vw - cw - 12), max = document.documentElement.scrollHeight;
      let cx = left, cy;
      if (b.height + ch + 3 * gap + 2 * m <= vh) {        // 放得下就在目标下面，页面到底了就放上面
        cy = y + b.height + m + gap; top = y - (vh - b.height - ch - gap) / 2;
        if (cy + ch + 12 > max) { cy = y - m - gap - ch; top = cy - 20; }
      } else {                                            // 目标太高：放旁边，旁边没地方就压在右下角
        top = y - 24; cy = y + 12;
        if (vw - b.right >= cw + 32) cx = b.right + 20; else if (b.left >= cw + 32) cx = b.left - cw - 20;
        else { cx = Math.min(b.right, vw) - cw - 12; cy = vh - ch - 16; card.classList.add('fixed'); }   // 固定在窗口上，滚动时能看到被挡住的部分
      }
      card.style.cssText = `left:${cx}px;top:${Math.max(8, cy)}px`;
    }
    if (scroll) scrollTo({ top: Math.max(0, top), behavior: still.matches ? 'auto' : 'smooth' });
  }

  async function go(n) {
    const mine = ++turn; i = n; const s = steps[i], last = i === steps.length - 1;
    await s.before?.(); await ready(); if (mine !== turn || !card) return;
    const head = el('div', 'g-top'), x = btn('×', 'g-x', close), row = el('div', 'g-row'), off = el('div', 'g-off'), h = el('h2', '', s.title), how = s.how && el('p', 'g-how');
    x.setAttribute('aria-label', '关闭引导'); h.id = 'g-title'; head.append(el('span', '', `${page}引导 ${i + 1} / ${steps.length}`), x);
    if (how) how.append(el('b', '', '怎么操作：'), s.how);
    if (i) row.append(btn('上一步', '', () => go(i - 1)));
    row.append(btn(last ? '完成' : '下一步', 'g-next', () => last ? close() : go(i + 1)));
    off.append(btn('今天不再提醒', '', () => { mem('localStorage', today); close(); }), btn('以后不再提醒', '', ask));
    card.replaceChildren(head, h, el('p', '', s.what), ...(how ? [how] : []), el('p', 'g-long', '这部分比较长，被挡住的地方可以上下滑动来看。'), row, off);
    card.scrollTop = 0; place(true); card.focus({ preventScroll: true });
  }

  function ask() {
    from = document.activeElement; sure = el('div'); sure.id = 'g-sure'; const box = el('div'), row = el('div', 'g-row'), h = el('h2', '', '以后都不再提醒吗？'); h.id = 'g-sure-t';
    box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'g-sure-t');
    const no = btn('取消', '', back), yes = btn('确认', 'g-red', () => { mem('localStorage', 'never'); back(); close(); });
    row.append(no, yes); box.append(h, el('p', '', `点“确认”后，打开${page}不会再自动出现引导。想再看时，点页面上方的“使用说明”。${extra}`), row); sure.append(box); document.body.append(sure); no.focus();
    sure.onkeydown = e => { if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === no ? yes : no).focus(); } };
  }
  function back() { sure?.remove(); sure = null; from?.focus({ preventScroll: true }); }

  const keys = e => { if (e.key === 'Escape') sure ? back() : close(); }, move = () => place(false), watch = new ResizeObserver(move);
  function close() {
    turn++; mem('sessionStorage', 'seen'); if (!card) return;
    card.remove(); spot.remove(); card = spot = null; watch.disconnect(); removeEventListener('resize', move); removeEventListener('keydown', keys);
    document.body.classList.remove('g-on'); document.body.style.removeProperty('--g-pad'); done?.();
  }
  function open() {
    if (card) return;
    spot = el('div'); spot.id = 'g-spot'; spot.className = 'none'; card = el('div'); card.id = 'g-card'; card.tabIndex = -1; card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'g-title');
    document.body.append(spot, card); document.body.classList.add('g-on'); watch.observe(document.body); addEventListener('resize', move); addEventListener('keydown', keys); go(0);
  }

  const saved = mem('localStorage'), reload = performance.getEntriesByType?.('navigation')[0]?.type === 'reload';
  // 同一次浏览里在两个页面之间来回走，看过的不重复弹；刷新或重新打开网页会再弹
  if (saved !== 'never' && saved !== today && (reload || !mem('sessionStorage'))) open();
  document.querySelectorAll('.g-again').forEach(b => { b.onclick = open; });
  return open;
}
