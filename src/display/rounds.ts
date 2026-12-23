// 3R以降（3R-A/B/C・ExR・SF・F・コース選択・サドンデス）の表示。レイアウトは mock/all_rounds_mock.html（デザイン担当）に準拠。
// 状態は描画の正。演出は ID 付き cue を受けたときだけ、対象の札に CSS アニメーションを1回付ける（undo・切替は演出なし）。
// 所属は表示しない。点数の計算はせず、受信した値をそのまま出す（SFの「上位」札だけ受信得点の順位から付ける）。
import './rounds.css';
import { nameHtml, nameLines } from './name';
import type { DisplayCourse, DisplayCue, DisplayExr1, DisplayRound, DisplayRoundSeat, PlateKey } from '../shared/protocol';

const CLS: Record<PlateKey, string> = { red: 'r', blue: 'b', yellow: 'y', green: 'g' };
const pad = (n: number) => String(n).padStart(2, '0');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const head = (no: string, title: string, sub: string, rules: [string, string, string?][], _qn?: number) =>
  `<div class="hd"><div class="no">${no}</div><div class="tt"><h1>${title}</h1><p>宏大杯　${esc(sub)}</p></div>
  <div class="rules">${rules.map(([b, s, k]) => `<div class="rule ${k || ''}"><b>${b}</b><span>${s}</span></div>`).join('')}</div></div>`;
const xs = (n: number, on: number) => `<span class="xs">${Array.from({ length: n }, (_, k) => `<i class="${k < on ? 'on' : ''}"></i>`).join('')}</span>`;
const pips = (n: number, on: number) => `<span class="pips">${Array.from({ length: n }, (_, k) => `<i class="${k < on ? 'on' : ''}"></i>`).join('')}</span>`;
const numO = (v: number | string, u = '○') => `<span class="num">${v}<small>${u}</small></span>`;
const FS: Record<number, number> = { 1: 2, 2: 1.9, 3: 1.7, 4: 1.5, 5: 1.05, 6: .95, 7: .9, 8: .75, 10: .62 };
const fsFor = (cols: number) => FS[cols] ?? 6.2 / cols;
const nameFit = (n: string) => `style="font-size:${Math.min(2.2, 8.2 / Math.max(1, [...n].length)).toFixed(2)}em"`;

interface CardOpt { st?: string; chip?: string; mid?: string }
function card(p: DisplayRoundSeat, i: number, val: string, side: string, o: CardOpt = {}) {
  const c = p.plate ? CLS[p.plate] : 'g';
  return `<div class="card ${c} ${o.st ?? ''}" data-seat="${i}"><div class="face">
    <div class="band"><span class="seat">${pad(p.seatNo)}</span>${o.chip ?? ''}</div>
    ${nameHtml(nameLines(p.displayName, p.displayName2), 'nm')}${o.mid ?? ''}
    <div class="tag">${val}${side}</div></div></div>`;
}
const stOf = (s: DisplayRoundSeat) => (s.status === 'win' ? 'win' : s.status === 'out' ? 'out' : '');
const winVal = (s: DisplayRoundSeat) => `<span class="num">${s.winOrder ?? ''}<small>抜け</small></span>`;
const cols = (n: number) => (n <= 6 ? Math.max(n, 1) : n <= 10 ? 5 : n <= 12 ? 6 : 7);
const grid = (n: number, c: number, inner: string, extra = '') => `<div class="cards" style="grid-template-columns:repeat(${c},minmax(0,1fr));--fs:${fsFor(c)}cqw;${extra}">${inner}</div>`;

function roundHtml(r: DisplayRound): string {
  const left = Math.max(0, r.seatsToWin - r.winCount);
  const leftRule: [string, string, string] = [`${left}<em>人</em>`, '勝ち抜け枠 残り', 'rd'];
  // サドンデス: 対象者だけを大きく
  if (r.phase === 'sd' || r.phase === 'needSD') {
    const n = r.seats.length;
    const tgt = (x: DisplayRoundSeat) => r.sdPlayers.includes(x.seatNo);
    return head('SD', 'サドンデス', r.label + (r.phase === 'needSD' ? '　同点・開始待ち' : ''), [['1<em>問</em>', '正解で勝ち抜け'], ...(r.sdRemaining !== undefined ? [[`${r.sdRemaining}<em>問</em>`, '残り問題数', 'rd'] as [string, string, string]] : []), leftRule], r.questionNo) +
      `<div class="body">${grid(n, cols(n), r.seats.map((s, i) => card(s, i, tgt(s) ? `<span class="sub">サドンデス<b>${s.status === 'win' ? '勝ち抜け' : s.status === 'out' ? '失格' : '対象'}</b></span>` : numO(s.o + s.score + s.c, ''), '', { st: stOf(s) + (tgt(s) ? ' sdt' : ' sdim'), chip: tgt(s) ? '<span class="chip sdchip">サドンデス</span>' : '' })).join(''))}</div>`;
  }
  const n = r.seats.length;
  switch (r.kind) {
    case '3R-A':
      return head('3R-A', '7up-down', r.label, [['○<em>＋1</em>', '正解'], ['×<em>→0</em>', '誤答で0に戻る'], ['7<em>点</em>', '勝ち抜け'], ['2×', '失格', 'dk'], leftRule], r.questionNo) +
        `<div class="body">${grid(n, cols(n), r.seats.map((s, i) => card(s, i, s.status === 'win' ? winVal(s) : numO(s.score, '点'), s.status === 'win' ? '<span class="sub">勝ち抜け</span>' : xs(2, s.x), { st: stOf(s) })).join(''))}</div>`;
    case '3R-B':
      return head('3R-B', '7by7', r.label, [['正×誤', '得点'], ['○<em>正解P＋1</em>', '初期 0'], ['×<em>誤答P−1</em>', '初期 7'], ['3', '誤答Pで失格', 'dk'], leftRule], r.questionNo) +
        `<div class="body">${grid(n, cols(n), r.seats.map((s, i) => card(s, i, s.status === 'win' ? winVal(s) : numO(s.c * s.w, '点'), s.status === 'win' ? '<span class="sub">勝ち抜け</span>' : `<span class="sub">正×誤<b>${s.c}×${s.w}</b></span>`, { st: stOf(s) })).join(''))}</div>`;
    case '3R-C': {
      const env = (r.envelopes ?? []).map((e) => `<div class="e ${e.used ? 'done' : ''} ${e.current ? 'pick' : ''}"><b>${esc(e.initial)}</b><small>${pad(e.questionNo)}</small></div>`).join('');
      const c = Math.min(10, Math.max(n, 1));
      return head('3R-C', 'Initial7', r.label, [['7○', '勝ち抜け'], ['3×', '失格'], ['<em>前問正解者</em>', '次の封筒を選ぶ', 'dk'], leftRule], r.questionNo) +
        `<div class="body"><div class="ic"><div class="env">${env}</div>${grid(n, c, r.seats.map((s, i) => card(s, i, s.status === 'win' ? winVal(s) : numO(s.o), s.status === 'win' ? '' : xs(3, s.x), { st: stOf(s), chip: s.isSelector ? '<span class="chip sel">選択者</span>' : '' })).join(''))}</div></div>`;
    }
    case 'ExR2':
      return head('ExR', '敗者復活　脱落式筆記', r.label + '　第2部（早押し）', [['4○', '勝ち抜け'], ['1×', '失格', 'dk'], leftRule], r.questionNo) +
        `<div class="body">${grid(n, cols(n), r.seats.map((s, i) => card(s, i, s.status === 'win' ? winVal(s) : numO(s.o), s.status === 'win' ? '' : xs(1, s.x), { st: stOf(s) })).join(''))}</div>`;
    case 'SF': {
      const t = r.timer;
      const sorted = [...r.seats].sort((a, b) => b.score - a.score);
      const tieAtBorder = sorted.length > 2 && sorted[1]!.score === sorted[2]!.score;
      const top = new Set(tieAtBorder ? [] : sorted.slice(0, 2).filter((s) => s.score > 0).map((s) => s.seatNo));
      return head('SF', '準決勝　7分間タイムレース', r.label, [['○<em>＋1</em>', '正解'], ['×<em>−1</em>', '誤答'], ['2<em>人</em>', '終了時の上位が勝ち抜け', 'rd']], r.questionNo) +
        `<div class="body"><div class="sf"><div class="timer ${t && t.started && !t.running && !t.timeUp ? 'paused' : ''}" id="sfTimer" data-rem="${t?.remainingMs ?? 0}" data-at="${t?.sentAt ?? 0}" data-run="${t?.running ? 1 : 0}"><span>残り</span><b id="sfTime">7:00</b>${t?.timeUp ? '<span class="tu">タイムアップ</span>' : ''}<span class="bar" style="display:block"><i id="sfBar" style="width:100%"></i></span></div>
        ${grid(n, Math.min(Math.max(n, 1), 7), r.seats.map((s, i) => card(s, i, s.status === 'win' ? winVal(s) : numO(s.score, '点'), '', { st: s.status === 'win' ? 'win' : top.has(s.seatNo) ? 'lead' : '', chip: top.has(s.seatNo) ? '<span class="chip top">上位</span>' : '' })).join(''))}</div></div>`;
    }
    case 'F':
      return head('F', '決勝　10○2休', r.label, [['10○', '優勝'], ['×<em>2問休み</em>', '誤答']], r.questionNo) +
        `<div class="body f">${grid(n, Math.min(Math.max(n, 1), 4), r.seats.map((s, i) => card(s, i, s.status === 'win' ? `<span class="num">優勝</span>` : numO(s.o), s.rest > 0 ? `<span class="restbox">休み あと<b>${s.rest}</b>問</span>` : '', { st: s.status === 'win' ? 'win' : s.rest > 0 ? 'rest' : '', mid: `<div class="fm">${pips(10, s.o)}<span>優勝まで あと${Math.max(0, 10 - s.o)}○</span></div>` })).join(''))}</div>`;
  }
  return '';
}

function courseHtml(c: DisplayCourse, spin: boolean): string {
  const cur = c.courses.find((k) => k.id === c.current);
  // 札には短い語だけ（長文は nameFit で縮みすぎて会場で読めないため）。補足は札の下に大きめで出す
  const msg = c.done ? '全員決定' : cur ? `${cur.id}コース` : 'ルーレット';
  const sub = c.done ? '全員のコースが決まりました' : cur ? '希望者を確認中' : '次のコースを決めます';
  return head('3R', '第3ラウンド　コース選択', 'ルーレットで出たコースの希望者が入る（定員超過は2R抜け順→1R順位）', [[`${c.capacity}<em>人</em>`, '各コース定員'], [`${c.chosenCount}/${c.total}`, 'コース決定']]) +
    `<div class="body"><div class="c3"><div class="now"><span class="lbl">いま</span>
      <div class="card lead" style="--fs:1.6cqw;height:17cqw"><div class="face"><div class="band"><span class="seat">${cur ? esc(cur.id) : 'ROULETTE'}</span></div><div class="nm" ${nameFit(msg)}>${esc(msg)}</div></div></div><div class="nowsub" style="font-size:1.9cqw;font-weight:700;margin-top:.8cqw;text-align:center">${esc(sub)}</div></div>
      ${c.courses.map((k) => `<div class="course ${k.remaining <= 0 ? 'full' : ''} ${c.current === k.id ? 'cur' : ''}"><h3>${esc(k.name)}<small>コース${k.id}</small></h3>
        <div class="left">残り<b>${Math.max(0, k.remaining)}</b>枠${k.remaining < 0 ? `　定員超過 ${-k.remaining}人` : k.remaining === 0 ? '　締切' : ''}</div>
        <div class="slots">${Array.from({ length: Math.max(c.capacity, k.members.length) }, (_, i) => { const m = k.members[i]; return m ? `<div class="slot f pg">${nameHtml(nameLines(m.displayName, m.displayName2), '').replace('<div ', '<div data-fith ')}</div>` : `<div class="slot">${i + 1}</div>`; }).join('')}</div></div>`).join('')}
    </div></div>${spin ? '<div class="spin"></div>' : ''}`;
}

function exr1Html(e: DisplayExr1): string {
  return head('ExR', '敗者復活　脱落式筆記10問', '第1部　結果', [[`${e.advancers.length}<em>人</em>`, '進出', 'rd']]) +
    `<div class="body">${e.finalized ? `<div class="adv">${e.advancers.map((a) => nameHtml(nameLines(a.displayName, a.displayName2), 'ctr')).join('')}</div>` : '<div class="msg">集計中</div>'}</div>`;
}

export interface RoundsView {
  el: HTMLElement;
  /** cues が無ければ演出なしで即時反映 */
  round(r: DisplayRound, cues?: DisplayCue[]): void;
  course(c: DisplayCourse, cues?: DisplayCue[]): void;
  exr1(e: DisplayExr1): void;
}

export function createRoundsView(stage: HTMLElement): RoundsView {
  const el = document.createElement('div');
  el.className = 'rnd';
  if (/[?&]lite=1/.test(location.search) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) el.classList.add('lite');
  stage.appendChild(el);
  let tick: number | undefined;

  const animate = (cues?: DisplayCue[]) => {
    (cues ?? []).forEach((c) => {
      if (c.seat === undefined) return;
      const cls = c.kind === 'correct' ? 'a-correct' : c.kind === 'wrong' ? 'a-wrong' : c.kind === 'win' ? 'a-win' : c.kind === 'lose' ? 'a-lose' : '';
      const card = cls ? el.querySelector<HTMLElement>(`.card[data-seat="${c.seat}"]`) : null;
      if (card) card.classList.add(cls);
    });
  };
  const endBand = (r: DisplayRound) => (r.phase === 'done' ? `<div class="band-end">${esc(r.label)} 終了</div>` : '');

  function startTimer() {
    window.clearInterval(tick);
    const t = el.querySelector<HTMLElement>('#sfTimer');
    if (!t) return;
    const upd = () => {
      const rem0 = Number(t.dataset.rem), at = Number(t.dataset.at), run = t.dataset.run === '1';
      const rem = Math.max(0, rem0 - (run ? Date.now() - at : 0));
      const s = Math.ceil(rem / 1000);
      const b = el.querySelector<HTMLElement>('#sfTime')!;
      b.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      b.classList.toggle('up', rem === 0);
      const bar = el.querySelector<HTMLElement>('#sfBar');
      if (bar) bar.style.width = `${Math.min(100, (rem / (7 * 60000)) * 100)}%`;
    };
    upd();
    tick = window.setInterval(upd, 250);
  }

  return {
    el,
    round(r, cues) {
      el.innerHTML = roundHtml(r) + endBand(r);
      animate(cues);
      if (r.kind === 'SF') startTimer(); else window.clearInterval(tick);
      if (cues?.some((c) => c.kind === 'timeUp')) el.querySelector('.timer')?.classList.add('a-wrong');
    },
    course(c, cues) {
      window.clearInterval(tick);
      const spin = !!cues?.some((x) => x.kind === 'roulette');
      el.innerHTML = courseHtml(c, spin);
      el.classList.toggle('spinning', spin);
      if (spin) window.setTimeout(() => { el.querySelector('.spin')?.remove(); el.classList.remove('spinning'); }, 4200); // 暫定: 意味が未確定のためシンプルな回転のみ
    },
    exr1(e) { window.clearInterval(tick); el.innerHTML = exr1Html(e); },
  };
}
