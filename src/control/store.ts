// 操作画面の状態。保存するのは「参加者＋全イベント列」だけ。表示用の状態は毎回エンジンで再計算する。
import {
  apply, createRound, init1R, replay, replayScore, rank1R, canFinalize, modGroups, currentQuestionNo, questionBaseAfter, QUESTION_BASE_PAPER,
  PLATE_INITIAL_O, undo, unfinalize, dispatch, dispatchScore,
  type Event, type RoundInit, type RoundState, type ScoreRoundState,
} from '../engine';
import type { ParsedPlayer } from './csv';
import { getMode, storageKeyOf } from './mode';

export interface Player {
  id: string; entryNo: number; displayName: string; affiliation: string;
  realName: string; kana: string; contact: string; absent: boolean;
}
export type Tab = 'players' | 'r1' | 'r2';

export interface AppData {
  v: 1;
  nextNo: number;
  players: Player[];
  r1Events: Event[];
  groupCount: number;
  /** 2R 組分け。groups[組][席] = playerId（席順） */
  groups: string[][] | null;
  r2Events: Event[][];
  /** 2R の組のプレイ順（groups の添字）。通し問題番号はこの順に積み上げる */
  r2Order: number[];
  ui: { tab: Tab; group: number };
}

export const STORAGE_KEY = 'numazu-quiz-control-v1';

export const emptyData = (): AppData => ({
  v: 1, nextNo: 1, players: [], r1Events: [], groupCount: 5, groups: null, r2Events: [], r2Order: [], ui: { tab: 'players', group: 0 },
});

/** 保存データ（localStorage・バックアップJSON・IndexedDB共通）を検証して AppData に整える。不正なら null */
export function normalizeData(raw: unknown): AppData | null {
  const d = raw as AppData | null;
  if (!d || typeof d !== 'object' || d.v !== 1 || !Array.isArray(d.players) || !Array.isArray(d.r1Events)) return null;
  const players = d.players.map((p) => {
    const o = p as Player & { ki?: string }; // 旧データ（卒業期 ki）→ 所属 affiliation
    const { ki, ...rest } = o;
    return { ...rest, affiliation: o.affiliation ?? ki ?? '' };
  });
  return { ...emptyData(), ...d, players };
}

export function loadData(storage: Pick<Storage, 'getItem'> = localStorage, key = storageKeyOf(getMode())): AppData {
  try {
    const raw = storage.getItem(key);
    return (raw && normalizeData(JSON.parse(raw))) || emptyData();
  } catch { return emptyData(); }
}
export function saveData(d: AppData, storage: Pick<Storage, 'setItem'> = localStorage, key = storageKeyOf(getMode())) {
  try { storage.setItem(key, JSON.stringify(d)); } catch { /* 容量/無効時は黙って続行（画面は動く） */ }
}

// ---- 参加者 ----
export const r1Finalized = (d: AppData) => d.r1Events.some((e) => e.type === 'finalize');

export function addPlayers(d: AppData, list: ParsedPlayer[]): AppData {
  if (r1Finalized(d)) return d; // 1R確定後は追加しない（順位が決まっているため）
  let no = d.nextNo;
  const added: Player[] = list.map((p) => ({ ...p, id: `p${no}`, entryNo: no++, absent: false }));
  return { ...d, nextNo: no, players: [...d.players, ...added] };
}
export function updatePlayer(d: AppData, id: string, patch: Partial<Pick<Player, 'displayName' | 'affiliation' | 'realName' | 'kana' | 'contact' | 'absent'>>): AppData {
  if (patch.absent !== undefined && r1Finalized(d)) return d;
  return { ...d, players: d.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}
export function removePlayer(d: AppData, id: string): AppData {
  if (r1Finalized(d)) return d;
  return { ...d, players: d.players.filter((p) => p.id !== id), r1Events: d.r1Events.filter((e) => !('playerId' in e) || e.playerId !== id) };
}

// ---- 1R ----
export function r1State(d: AppData): ScoreRoundState {
  const init = init1R(d.players.map((p) => ({ playerId: p.id, entryNo: p.entryNo, absent: p.absent })));
  return replayScore(init, d.r1Events);
}
export function r1Dispatch(d: AppData, ev: Event): AppData {
  const init = init1R(d.players.map((p) => ({ playerId: p.id, entryNo: p.entryNo, absent: p.absent })));
  const r1Events = dispatchScore(init, d.r1Events, ev); // 状態が変わるときだけ記録 (R-01)
  return r1Events === d.r1Events ? d : { ...d, r1Events };
}
export const r1Undo = (d: AppData): AppData => ({ ...d, r1Events: undo(d.r1Events) });
/** 確定取消は組分け前だけ（次ラウンドとの不整合防止 §1.2） */
export const r1Unfinalize = (d: AppData): AppData => (d.groups ? d : { ...d, r1Events: unfinalize(d.r1Events) });

// ---- 2R ----
export const defaultGroupCount = (n: number) => Math.max(1, Math.ceil(n / 12));

export function makeGroups(d: AppData, groupCount: number): AppData {
  const s = r1State(d);
  if (!s.finalized) return d;
  const order = rank1R(s).order;
  const groups = modGroups(order, Math.max(1, Math.min(groupCount, order.length || 1)));
  return { ...d, groupCount, groups, r2Events: groups.map(() => []), r2Order: groups.map((_, i) => i) };
}
export const resetGroups = (d: AppData): AppData => ({ ...d, groups: null, r2Events: [], r2Order: [] });

/** 席の入れ替え（どちらの組も未開始のときだけ） */
export function swapSeats(d: AppData, a: [number, number], b: [number, number]): AppData {
  if (!d.groups) return d;
  if (d.r2Events[a[0]]?.length || d.r2Events[b[0]]?.length) return d;
  const groups = d.groups.map((g) => [...g]);
  const t = groups[a[0]][a[1]];
  groups[a[0]][a[1]] = groups[b[0]][b[1]];
  groups[b[0]][b[1]] = t;
  return { ...d, groups };
}

function r2InitWith(d: AppData, gi: number, questionBase: number): RoundInit | null {
  if (!d.groups?.[gi]) return null;
  const rk = rank1R(r1State(d));
  return {
    kind: '2R',
    questionBase,
    entries: d.groups[gi].map((id) => {
      const plate = rk.plates[id];
      return { playerId: id, r1Rank: rk.ranks[id] ?? 999, initialO: plate ? PLATE_INITIAL_O[plate] : 0 };
    }),
  };
}
/** 組のプレイ順（r2Order。欠けていれば添字順で補う） */
export function playOrder(d: AppData): number[] {
  const n = d.groups?.length ?? 0;
  const o = (d.r2Order ?? []).filter((g) => g >= 0 && g < n);
  for (let i = 0; i < n; i++) if (!o.includes(i)) o.push(i);
  return o;
}
/** 通し問題番号の起点: プレイ順で直前のユニットの終了時点（最初の組は100→101番から） */
export function r2Base(d: AppData, gi: number): number {
  let base = QUESTION_BASE_PAPER;
  for (const g of playOrder(d)) {
    if (g === gi) return base;
    const init = r2InitWith(d, g, base);
    base = init ? questionBaseAfter(replay(init, d.r2Events[g] ?? [])) : base;
  }
  return base;
}
export const r2Init = (d: AppData, gi: number): RoundInit | null => r2InitWith(d, gi, r2Base(d, gi));
export function r2QuestionNo(d: AppData, gi: number): number | null {
  const s = r2State(d, gi);
  return s ? currentQuestionNo(s) : null;
}
/** プレイ順の入れ替え（1つでも開始済みなら不可） */
export function moveInOrder(d: AppData, gi: number, dir: -1 | 1): AppData {
  if (d.r2Events.some((e) => e.length)) return d;
  const o = playOrder(d);
  const i = o.indexOf(gi);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= o.length) return d;
  [o[i], o[j]] = [o[j], o[i]];
  return { ...d, r2Order: o };
}
export function r2State(d: AppData, gi: number): RoundState | null {
  const init = r2Init(d, gi);
  return init ? replay(init, d.r2Events[gi] ?? []) : null;
}

/** 2R のイベント追加。エンジンが状態を変えない（無効）イベントは記録しない（Undoが空振りしないように） */
export function r2Dispatch(d: AppData, gi: number, ev: Event): AppData {
  const init = r2Init(d, gi);
  if (!init) return d;
  const next = dispatch(init, d.r2Events[gi] ?? [], ev); // 状態が変わるときだけ記録 (R-01)
  if (next === d.r2Events[gi]) return d;
  return { ...d, r2Events: d.r2Events.map((e, i) => (i === gi ? next : e)) };
}
export function r2Undo(d: AppData, gi: number): AppData {
  return { ...d, r2Events: d.r2Events.map((e, i) => (i === gi ? undo(e) : e)) };
}
export function r2Unfinalize(d: AppData, gi: number): AppData {
  return { ...d, r2Events: d.r2Events.map((e, i) => (i === gi ? unfinalize(e) : e)) };
}
export { createRound };
