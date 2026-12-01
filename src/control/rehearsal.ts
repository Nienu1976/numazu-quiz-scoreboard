// リハーサル用: ダミー参加者・ランダム点数・早押しの自動進行。乱数は注入でき、テストでは固定できる。
import { canAnswer } from '../engine';
import type { ParsedPlayer } from './csv';
import { r1Dispatch, r1State, r2Dispatch, r2State, type AppData } from './store';

export type Rng = () => number;
const AFF = ['沼津東高OB', '静岡大学', '三島北高', '富士宮クイズ会', '沼津市役所', '駿河湾研究会', '東海クイズ研', '港町サークル'];
const pick = <T>(a: T[], r: Rng) => a[Math.floor(r() * a.length)];

export function dummyPlayers(n = 60, rng: Rng = Math.random): ParsedPlayer[] {
  return Array.from({ length: n }, (_, i) => {
    const no = String(i + 1).padStart(2, '0');
    return { realName: `リハ太郎${no}`, kana: `りはたろう${no}`, displayName: `リハ${no}`, affiliation: pick(AFF, rng), contact: `rehearsal${no}@example.invalid` };
  });
}

/** 未入力の参加者（欠席以外）に 20〜95 点をランダムで入れる */
export function randomScores(d: AppData, rng: Rng = Math.random): AppData {
  let out = d;
  const s = r1State(d);
  for (const p of d.players) {
    if (p.absent || s.scores[p.id] !== undefined) continue;
    out = r1Dispatch(out, { type: 'setScore', playerId: p.id, score: 20 + Math.floor(rng() * 76) });
  }
  return out;
}

/** 組を1手だけ進める（○65%・×30%・スルー5%）。進められなければ同じ d を返す */
export function autoStep(d: AppData, gi: number, rng: Rng = Math.random): AppData {
  const s = r2State(d, gi);
  if (!s || s.phase === 'done' || s.finalized) return d;
  if (s.phase === 'needSD') return r2Dispatch(d, gi, { type: 'sdStart' });
  const ids = s.phase === 'sd'
    ? s.sd!.players.filter((id) => !s.sd!.winners.includes(id) && !s.sd!.losers.includes(id))
    : s.seats.filter((x) => canAnswer(s, x.playerId)).map((x) => x.playerId);
  if (!ids.length) return d;
  const r = rng();
  if (r < 0.05) return r2Dispatch(d, gi, { type: 'through' });
  return r2Dispatch(d, gi, { type: r < 0.7 ? 'correct' : 'wrong', playerId: pick(ids, rng) });
}

/** 組が終了（done）するまで進める。暴走防止に上限あり */
export function autoRun(d: AppData, gi: number, rng: Rng = Math.random, max = 3000): AppData {
  let cur = d;
  for (let i = 0; i < max; i++) {
    const next = autoStep(cur, gi, rng);
    if (next === cur) break;
    cur = next;
  }
  return cur;
}
