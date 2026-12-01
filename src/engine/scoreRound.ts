import { DEFAULT_CONFIG } from './config';
import { plateOf } from './ranking';
import type { EngineConfig, Event, Plate, TieField } from './types';

/** 1R / ExR phase1 のようなペーパー（点数手入力）ラウンド。rules_spec §5, §8.1 */
export interface ScoreEntry {
  playerId: string; entryNo: number; absent?: boolean;
  /** ExR1: 1R順位（同点時の決め手）。未指定なら entryNo */
  r1Rank?: number;
  /** 1R同点の決め手【A14 要確認】: [前半得点, 第1連答, …] 大きいほど上位。未入力はスキップ */
  tieKeys?: number[];
}
export interface ScoreRoundInit { kind: '1R' | 'ExR1'; entries: ScoreEntry[]; maxScore: number }
export interface ScoreRoundState {
  init: ScoreRoundInit;
  scores: Record<string, number>;
  tieOrder: Record<string, number>; // 手動並べ替えの位置（小さいほど上位）
  /** 同点時の追加入力（前半得点・連答・じゃんけん順位）。得点が変わっても残す（同点でなければ無視されるだけ） */
  tieInputs: Record<string, Partial<Record<TieField, number>>>;
  finalized: boolean;
}

export const init1R = (entries: ScoreEntry[], maxScore = 100): ScoreRoundInit => ({ kind: '1R', entries, maxScore });
export const initExR1 = (entries: ScoreEntry[], maxScore = 10): ScoreRoundInit => ({ kind: 'ExR1', entries, maxScore });

const active = (s: ScoreRoundState) => s.init.entries.filter((e) => !e.absent);

export function canFinalize(s: ScoreRoundState): boolean {
  return active(s).every((e) => s.scores[e.playerId] !== undefined);
}

export function applyScore(s: ScoreRoundState, ev: Event): ScoreRoundState {
  if (s.finalized) return s;
  if (ev.type === 'setScore') {
    const e = s.init.entries.find((x) => x.playerId === ev.playerId);
    if (!e || e.absent) return s;
    if (!Number.isInteger(ev.score) || ev.score < 0 || ev.score > s.init.maxScore) return s;
    if (s.scores[ev.playerId] === ev.score) return s;
    // 点数が変わったら古い手動並べ替えは破棄 (R-05)
    const tieOrder = { ...s.tieOrder };
    delete tieOrder[ev.playerId];
    return { ...s, scores: { ...s.scores, [ev.playerId]: ev.score }, tieOrder };
  }
  if (ev.type === 'setTieOrder') {
    const tieOrder = { ...s.tieOrder };
    ev.playerIds.forEach((id, i) => { tieOrder[id] = i; });
    return { ...s, tieOrder };
  }
  if (ev.type === 'setTieInput') {
    const e = s.init.entries.find((x) => x.playerId === ev.playerId);
    if (!e || e.absent) return s;
    const v = ev.value;
    if (v !== null && (!Number.isInteger(v) || v < (ev.field === 'rps' ? 1 : 0) || v > 999)) return s;
    const cur = { ...(s.tieInputs[ev.playerId] ?? {}) };
    if (v === null) { if (cur[ev.field] === undefined) return s; delete cur[ev.field]; }
    else { if (cur[ev.field] === v) return s; cur[ev.field] = v; }
    return { ...s, tieInputs: { ...s.tieInputs, [ev.playerId]: cur } };
  }
  if (ev.type === 'finalize') return canFinalize(s) ? { ...s, finalized: true } : s;
  return s;
}

export function replayScore(init: ScoreRoundInit, events: Event[]): ScoreRoundState {
  return events.reduce(applyScore, { init, scores: {}, tieOrder: {}, tieInputs: {}, finalized: false } as ScoreRoundState);
}

export interface Ranked {
  order: string[]; // 欠席者を除く 1位から
  ranks: Record<string, number | null>; // 欠席=null
  plates: Record<string, Plate | null>;
  /** 同点がプレート境界(5/6, 15/16, 30/31位)をまたぐ位置（その順位の人）。確定前警告用 */
  boundaryTies: number[];
  /** 同点ブロック一覧（2人以上）。確定前警告用 (R-11) */
  tieBlocks: string[][];
  /** 追加入力（前半・連答・じゃんけん）を使っても解消しない同点（受付番号順で仮決め中）。確定前警告用 */
  unresolved: UnresolvedTie[];
}
export interface UnresolvedTie {
  /** ブロックの先頭の順位 */ rank: number; playerIds: string[];
  /** 未解決の理由（どの順位の同点か + 何が足りないか） */ reason: string;
  /** プレート境界をまたぐか */ boundary: boolean;
}
export const TIE_FIELDS: { field: TieField; label: string }[] = [
  { field: 'half', label: '前半得点' }, { field: 'streak1', label: '第1連答' }, { field: 'streak2', label: '第2連答' }, { field: 'rps', label: 'じゃんけん' },
];

/** 追加入力の値。前半・連答は未入力=0（大きいほど上位）、じゃんけんは未入力=最下位（小さいほど上位） */
function tieVal(s: ScoreRoundState, id: string, f: TieField, e?: ScoreEntry): number {
  const v = s.tieInputs[id]?.[f];
  if (f === 'rps') return v ?? Infinity;
  if (v !== undefined) return v;
  const i = f === 'half' ? 0 : f === 'streak1' ? 1 : 2;
  return e?.tieKeys?.[i] ?? 0; // 旧形式 tieKeys の互換
}

/**
 * 順位【主催者ルール】総得点 → 前半得点 → 第1連答 → 第2連答 → じゃんけん順位 → (解消しなければ) 手動順 → 受付番号。
 * 総得点が同じ人どうしだけ追加入力を使う。全順序（重複なし）。
 */
export function rank1R(s: ScoreRoundState): Ranked {
  const list = active(s).filter((e) => s.scores[e.playerId] !== undefined);
  const fallback = (a: ScoreEntry, b: ScoreEntry) =>
    (s.tieOrder[a.playerId] ?? Infinity) - (s.tieOrder[b.playerId] ?? Infinity) || a.entryNo - b.entryNo;
  const byScore = [...list].sort((a, b) => s.scores[b.playerId] - s.scores[a.playerId] || a.entryNo - b.entryNo);
  const sorted: ScoreEntry[] = [];
  const unresolvedRaw: { start: number; ids: string[]; reason: string }[] = [];
  for (let i = 0; i < byScore.length;) {
    let j = i;
    while (j < byScore.length && s.scores[byScore[j].playerId] === s.scores[byScore[i].playerId]) j++;
    // 同点ブロック byScore[i..j) を決め手の順に分割
    const split = (blk: ScoreEntry[], lv: number, start: number): ScoreEntry[] => {
      if (blk.length < 2) return blk;
      if (lv >= TIE_FIELDS.length) {
        const out = [...blk].sort(fallback);
        const f = TIE_FIELDS[TIE_FIELDS.length - 1];
        const rpsMissing = blk.some((e) => s.tieInputs[e.playerId]?.[f.field] === undefined);
        unresolvedRaw.push({ start, ids: out.map((e) => e.playerId), reason: rpsMissing ? 'じゃんけん順位が未入力' : 'じゃんけん順位が同じ' });
        return out;
      }
      const { field } = TIE_FIELDS[lv];
      const asc = field === 'rps';
      const key = (e: ScoreEntry) => tieVal(s, e.playerId, field, e);
      const ord = [...blk].sort((a, b) => (asc ? key(a) - key(b) : key(b) - key(a)));
      const out: ScoreEntry[] = [];
      for (let x = 0; x < ord.length;) {
        let y = x;
        while (y < ord.length && key(ord[y]) === key(ord[x])) y++;
        out.push(...split(ord.slice(x, y), lv + 1, start + x));
        x = y;
      }
      return out;
    };
    sorted.push(...split(byScore.slice(i, j), 0, i));
    i = j;
  }
  const ranks: Ranked['ranks'] = {};
  const plates: Ranked['plates'] = {};
  s.init.entries.forEach((e) => { ranks[e.playerId] = null; plates[e.playerId] = null; });
  sorted.forEach((e, i) => { ranks[e.playerId] = i + 1; plates[e.playerId] = plateOf(i + 1); });
  const boundaryTies = [5, 15, 30].filter((r) =>
    sorted[r] && sorted[r - 1] && s.scores[sorted[r].playerId] === s.scores[sorted[r - 1].playerId]);
  const tieBlocks: string[][] = [];
  sorted.forEach((e, i) => {
    if (i > 0 && s.scores[e.playerId] === s.scores[sorted[i - 1].playerId]) tieBlocks[tieBlocks.length - 1].push(e.playerId);
    else if (sorted[i + 1] && s.scores[sorted[i + 1].playerId] === s.scores[e.playerId]) tieBlocks.push([e.playerId]);
  });
  const unresolved: UnresolvedTie[] = unresolvedRaw.sort((a, b) => a.start - b.start).map((u) => ({
    rank: u.start + 1, playerIds: u.ids, reason: u.reason,
    boundary: plateOf(u.start + 1) !== plateOf(u.start + u.ids.length),
  }));
  return { order: sorted.map((e) => e.playerId), ranks, plates, boundaryTies, tieBlocks, unresolved };
}

/** ExR phase1 進出判定【確定 A8】: (正解数 降順, 1R順位 昇順) で常に上位 exrCapacity 人 */
export function exr1Result(s: ScoreRoundState, cfg: EngineConfig = DEFAULT_CONFIG) {
  const list = active(s).filter((e) => s.scores[e.playerId] !== undefined);
  const ranked = [...list].sort((a, b) =>
    s.scores[b.playerId] - s.scores[a.playerId] || (a.r1Rank ?? a.entryNo) - (b.r1Rank ?? b.entryNo));
  return { advancers: ranked.slice(0, cfg.exrCapacity).map((e) => e.playerId), order: ranked.map((e) => e.playerId) };
}
