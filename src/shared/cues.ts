// 操作1回（○/×/スルー/打ち切り等）の前後の状態から、ID付きの演出イベントを作る純関数。
// 操作画面が dispatch の直前・直後のスナップショットで呼ぶ。1手戻す・組切替では呼ばない（＝演出は出ない）。
import type { CueKind, DisplayCue, DisplayPayload, DisplayRound, DisplayRoundSeat } from './protocol';

type R2 = NonNullable<DisplayPayload['r2']>;
const WIN = 5; // 2R: リーチ判定（○4、または連答権中の○3）。勝ち抜け判定そのものはエンジン

export const isReachSeat = (s: R2['seats'][number]) =>
  s.status === 'play' && (s.o >= WIN - 1 || (s.o >= WIN - 2 && s.isHolder));

let counter = 0;
const RUN = Math.random().toString(36).slice(2, 8);
export const newCueId = () => `${RUN}-${++counter}`;

export function buildCues(before: R2 | undefined, after: R2 | undefined, mkId: () => string = newCueId): DisplayCue[] {
  if (!before || !after) return [];
  const n = after.seats.length;
  if (before.groupIndex !== after.groupIndex || before.seats.length !== n) return [];
  const g = after.groupIndex;
  const out: DisplayCue[] = [];
  const add = (kind: CueKind, seat?: number) => out.push({ id: mkId(), group: g, kind, ...(seat === undefined ? {} : { seat }) });

  const newlyWon: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = before.seats[i]!, b = after.seats[i]!;
    if (b.o < a.o || b.x < a.x || (a.status !== 'play' && b.status !== a.status)) return []; // 戻りは演出なし（防御）
    if (a.status !== 'win' && b.status === 'win') newlyWon.push(i);
  }
  newlyWon.sort((p, q) => (after.seats[p]!.winOrder ?? 99) - (after.seats[q]!.winOrder ?? 99));
  const real = newlyWon.find((i) => after.seats[i]!.o > before.seats[i]!.o);

  for (let i = 0; i < n; i++) {
    const a = before.seats[i]!, b = after.seats[i]!;
    const dO = b.o - a.o;
    const kindO: CueKind = a.isHolder && dO >= 2 ? 'rentou2' : 'correct';
    if (b.status === 'win' && a.status !== 'win') {
      if (i === real) { add(kindO, i); add('win', i); } else add('autoWin', i);
      continue;
    }
    if (b.x > a.x) { add('wrong', i); if (b.status === 'out' && a.status !== 'out') add('lose', i); }
    if (dO > 0 && b.status === 'play') {
      add(kindO, i);
      if (!isReachSeat(a) && isReachSeat(b)) add('reach', i);
    }
  }
  if (after.phase === 'done' && before.phase !== 'done') add('groupEnd');
  return out;
}

/** 2R以外（stage 'round'）の演出イベント。得点が増えれば correct、減れば/×が増えれば wrong、状態変化で win/lose、終了で groupEnd */
export function buildRoundCues(before: DisplayRound | undefined, after: DisplayRound | undefined, mkId: () => string = newCueId): DisplayCue[] {
  if (!before || !after || before.unitKey !== after.unitKey || before.seats.length !== after.seats.length) return [];
  const out: DisplayCue[] = [];
  const add = (kind: CueKind, seat?: number) => out.push({ id: mkId(), group: after.unitIndex, kind, ...(seat === undefined ? {} : { seat }) });
  const pts = (x: DisplayRoundSeat) => x.o + x.score + x.c;
  after.seats.forEach((b, i) => {
    const a = before.seats[i]!;
    if (pts(b) < pts(a) && b.x <= a.x && after.kind !== 'SF' && after.kind !== '3R-A') return; // 巻き戻り（防御）
    // SF の勝ち抜けは「判定確定」で決まる。演出は結果発表に任せる（ここで出すと伏せた順位が漏れる）
    if (after.kind === 'SF' && b.status === 'win' && a.status !== 'win') return;
    if (b.status === 'win' && a.status !== 'win') { add('correct', i); add('win', i); return; }
    if (b.x > a.x || b.w < a.w || (after.kind === 'SF' && b.score < a.score)) add('wrong', i);
    else if (pts(b) > pts(a)) add('correct', i);
    if (b.status === 'out' && a.status !== 'out') add('lose', i);
  });
  if (!before.timer?.timeUp && after.timer?.timeUp) add('timeUp');
  if (after.phase === 'done' && before.phase !== 'done') add('groupEnd');
  return out;
}
