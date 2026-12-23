import { api, fillConfig, el } from './common.js';

// 名前は全員同じ大きさを基本にし、枠に収まらない人だけ縮める（2行の人は2行とも同じ大きさ）
const MIN_PX = 13;
function fitNames() {
  for (const b of document.querySelectorAll('.board .who b')) {
    b.style.fontSize = '';
    b.classList.remove('wrap');
    const over = () => [...b.children].some((l) => l.scrollWidth > l.clientWidth);
    let px = parseFloat(getComputedStyle(b).fontSize);
    while (over() && px > MIN_PX) { px -= 0.5; b.style.fontSize = `${px}px`; }
    if (over()) b.classList.add('wrap');
  }
}
const [cfg, list] = await Promise.all([api('/api/config'), api('/api/entries')]);
if (cfg.ok) fillConfig(cfg.data);
if (list.ok) {
  const d = list.data;
  document.getElementById('g-n').textContent = d.confirmed;
  document.getElementById('g-cap').textContent = d.capacity;
  document.getElementById('g-bar').style.width = `${Math.min(100, (d.confirmed / d.capacity) * 100)}%`;
  if (d.waitlist > 0) { const w = document.getElementById('g-wait'); w.hidden = false; w.className = 'tag wait'; w.textContent = `キャンセル待ち ${d.waitlist}名`; }
  const ul = document.getElementById('board');
  for (const e of d.entries) ul.append(el('li', {}, el('span', { class: 'no num' }, e.no), el('span', { class: 'who' }, el('b', {}, ...[e.displayName, e.displayName2].filter(Boolean).map((t) => el('span', {}, t))), el('small', {}, e.ki))));
  document.getElementById('empty').hidden = d.entries.length > 0;
  fitNames();
  document.fonts.ready.then(fitNames);
  window.addEventListener('resize', fitNames);
} else document.getElementById('empty').hidden = false;
