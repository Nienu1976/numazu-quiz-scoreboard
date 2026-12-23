// 「セット結果」画面: 左に勝ち抜け（大きく）、右に敗退（小さく）を順位順に並べる。表示名と○×（ポイント制は得点）だけを出す。
import './result.css';
import { fitOneLine } from './fitText';
import { ResultGate, type ResultModel, type ResultRow } from './result';

const CLS: Record<string, string> = { red: 'r', blue: 'b', yellow: 'y', green: 'g' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const row = (r: ResultRow) => `<li class="rv-row ${r.plate ? CLS[r.plate] : ''}"><b class="rv-rank">${r.rank}</b><span class="rv-name">${esc(r.name)}</span>`
  + `<span class="rv-o"><i>○</i><b>${r.o}</b></span><span class="rv-x"><i>×</i><b>${r.x}</b></span>`
  + (r.pts === null ? '' : `<span class="rv-pts"><b>${r.pts}</b><i>点</i></span>`) + '</li>';

export function resultHtml(m: ResultModel): string {
  const col = (cls: string, head: string, rows: ResultRow[]) =>
    `<section class="rv-col ${cls}"><h2>${head}<small>${rows.length}人</small></h2><ol class="${rows.length > 11 ? 'two' : ''}" style="--rows:${rows.length > 11 ? Math.ceil(rows.length / 2) : Math.max(rows.length, 1)}">${rows.map(row).join('')}</ol></section>`;
  return `<header class="rv-hd"><h1>${esc(m.title)}</h1><p>結果</p></header>
  <div class="rv-body ${m.winners[0]?.pts != null || m.losers[0]?.pts != null ? 'haspts' : ''}">${col('win', '勝ち抜け', m.winners)}${col('lose', '敗退', m.losers)}</div>`;
}

export interface ResultViewHandle { update(model: ResultModel | null, ended: boolean): void; bandShown(): void }

export function createResultView(stage: HTMLElement, gate = new ResultGate()): ResultViewHandle {
  const el = document.createElement('div');
  el.className = 'resv';
  stage.appendChild(el);
  let drawn = '';
  const fit = () => el.querySelectorAll<HTMLElement>('.rv-name').forEach((n) => fitOneLine(n));
  const render = () => {
    const m = gate.current(Date.now());
    el.classList.toggle('on', !!m);
    stage.classList.toggle('res-on', !!m);
    const html = m ? resultHtml(m) : '';
    if (html === drawn) return;
    drawn = html;
    el.innerHTML = html;
    fit();
    void document.fonts?.ready.then(fit);
  };
  window.setInterval(render, 200);
  window.addEventListener('resize', fit);
  return {
    update(model, ended) { gate.update(model, ended, Date.now()); render(); },
    bandShown() { gate.bandShown(Date.now()); },
  };
}
