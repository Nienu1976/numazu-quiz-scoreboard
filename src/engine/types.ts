// ルールエンジン共通型。rules_spec.md §2 準拠。UI/DOM 非依存。
export type Kind = '1R' | '2R' | '3R-A' | '3R-B' | '3R-C' | 'ExR1' | 'ExR2' | 'SF' | 'F';
export type PressKind = '2R' | '3R-A' | '3R-B' | '3R-C' | 'ExR2' | 'SF' | 'F';
export type Status = 'play' | 'win' | 'out';
export type Phase = 'main' | 'needSD' | 'sd' | 'done';
export type Plate = 'red' | 'blue' | 'yellow' | 'green';

export type Event =
  | { type: 'correct'; playerId: string }
  | { type: 'wrong'; playerId: string }
  | { type: 'through' }
  | { type: 'void' } // 問題の取り消し（読み間違い等）: 番号は欠番、得点・問題数は変えない §1.5
  | { type: 'selectEnvelope'; envelopeId: string }
  | { type: 'setScore'; playerId: string; score: number }
  | { type: 'courseRoll'; course: string } // 3R: ルーレットで出たコース（乱数・手動指定はエンジン外で決めて記録）
  | { type: 'courseWish'; playerId: string } // 3R: 出たコースの希望者トグル
  | { type: 'courseConfirm' } // 3R: 希望者を確定
  | { type: 'setTieOrder'; playerIds: string[] } // 1R同点ブロックの手動並べ替え
  | { type: 'setTieInput'; playerId: string; field: TieField; value: number | null } // 1R同点の追加入力（null=消去）
  | { type: 'abort' } // 打ち切り / SFの判定確定
  | { type: 'timeUp' } // SF: タイムアップ（以降は押し込み分1回のみ）
  | { type: 'withdraw'; playerId: string } // 途中棄権（N9暫定: 失格扱い）
  | { type: 'setConfig'; config: Partial<EngineConfig> } // 設定値の変更（以降の計算にのみ効く）
  | { type: 'sdStart'; playerIds?: string[]; slots?: number } // playerIds 指定=運営が任意の対象者でSD開始（本戦中でも可）
  | { type: 'finalize' };

/** 1R同点の決め手: 前半得点 → 第1連答 → 第2連答 → じゃんけん順位（小さいほど上位） */
export type TieField = 'half' | 'streak1' | 'streak2' | 'rps';

export interface Entry {
  playerId: string;
  r1Rank: number;
  initialO?: number; // 2R: プレート由来の初期○
}

export interface Seat {
  playerId: string;
  seatNo: number;
  r1Rank: number;
  status: Status;
  winOrder: number | null;
  outOrder: number | null;
  o: number;
  x: number;
  score: number; // 3R-A / SF
  c: number; // 3R-B 正解P
  w: number; // 3R-B 誤答P
  rest: number; // F 残り休み数
}

export interface Envelope {
  id: string;
  questionNo: number;
  initial: string;
  used: boolean;
}

export interface EnvelopeRead { at: number; qno: number }

export interface SdState {
  players: string[];
  slots: number;
  winners: string[];
  losers: string[];
  questionCount: number;
  maxQuestions: number;
  finished: boolean;
  /** 終了後の並び: 勝者(○順/1R順) → 残り在席(1R順) → SD失格(遅い順) */
  order: string[];
}

export interface RoundState {
  kind: PressKind;
  config: EngineConfig;
  seats: Seat[];
  seatsToWin: number;
  questionCount: number;
  phase: Phase;
  sd: SdState | null;
  /** needSD 時: 境界同点者と取り合う枠数 */
  sdPending: { players: string[]; slots: number } | null;
  /** 任意対象者のSD（本戦に戻る）か */
  sdVoluntary: boolean;
  /** 終了済みSDで消費した問題数の累計（通し問題番号用） */
  sdQuestionsDone: number;
  finalRanking: string[] | null;
  finalized: boolean;
  lastAction: string;
  holder: string | null; // 2R 連答権
  correctHistory: string[]; // 3R-C 選択者決定用
  /** 取り消して欠番にした通し問題番号 */
  voided: number[];
  /** 通し番号を使わない封筒の問題（3R-C）。at=その時点の通し番号、qno=封筒の問題番号（0=取り消し） */
  envelopeReads: EnvelopeRead[];
  /** このユニットより前に読んだ封筒の問題の数 */
  envelopeBase: number;
  envelopes: Envelope[];
  currentEnvelope: string | null;
  questionWrongBy: string[];
  timeUp: boolean; // SF
  inputClosed: boolean; // SF: タイムアップ後、最後の1問が終わって入力停止
  /** 通し問題番号: このユニット開始時点で消費済みの問題数（ペーパー100問を含む） */
  questionBase: number;
}

export interface EngineConfig {
  /** N1: 誤答で問題が終わるか */
  wrongEndsQuestion: boolean;
  /** 問題数上限の一括上書き（null=ラウンド別の既定 maxQuestionsByKind を使う） */
  maxQuestions: number | null;
  /** A1 確定: ラウンド別の問題数上限（null=なし） */
  maxQuestionsByKind: Partial<Record<PressKind, number | null>>;
  /** F: 60問で打ち切らず、決着まで読み切る（要確認） */
  fReadToEnd: boolean;
  /** A9: SD上限問題数 = 対象者数 + sdMaxOffset */
  sdMaxOffset: number;
  /** N2: 在席者数 ≤ 残り枠で自動勝ち抜け */
  autoAdvance: boolean;
  /** A6: 初期○で連答権が付くか */
  r2InitialHolder: boolean;
  /** design_system 暫定: 連答+2のあと連答権が続くか */
  r2BonusKeepsHolder: boolean;
  /** A5: 連答権保持者の×で権利が消えるか */
  r2WrongByHolderClears: boolean;
  /** 他人の×で連答権が消えるか */
  r2WrongByOthersClears: boolean;
  /** スルーで連答権が消えるか */
  r2ThroughClears: boolean;
  /** A15: 7by7 勝ち抜け条件 */
  sevenBySevenWin: 'product' | 'c7' | 'none';
  sevenBySevenTarget: number;
  /** N6: SFの得点がマイナスになるか */
  sfAllowNegative: boolean;
  /** ExR 進出定員 */
  exrCapacity: number;
  /** 3R コース定員 (A3) */
  courseCapacity: number;
}
