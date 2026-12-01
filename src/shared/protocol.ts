// 操作画面 → 表示画面 の送信データ。本名・ふりがな・連絡先は型に存在しない（送れない）。
export const CHANNEL_NAME = 'numazu-quiz-display';

export type PlateKey = 'red' | 'blue' | 'yellow' | 'green';

export interface DisplaySeat {
  seatNo: number;
  displayName: string;
  affiliation: string;
  plate: PlateKey | null;
  status: 'play' | 'win' | 'out';
  o: number;
  x: number;
  winOrder: number | null;
  isHolder: boolean; // 2R 連答権
}

export interface DisplayR1Row { rank: number; displayName: string; affiliation: string; plate: PlateKey }

export interface DisplayPayload {
  v: 1;
  at: number;
  stage: 'idle' | 'r1' | 'r2';
  /** 1R 確定後のみ rows が入る（確定前に順位を漏らさない） */
  r1?: { finalized: boolean; rows: DisplayR1Row[] };
  r2?: {
    groupIndex: number;
    groupCount: number;
    label: string;
    phase: 'main' | 'needSD' | 'sd' | 'done';
    seatsToWin: number;
    winCount: number;
    questionCount: number;
    /** 通し問題番号（いま出題中／次に出す問題。ペーパー100問の次の101番から） */
    questionNo?: number;
    seats: DisplaySeat[];
    sdPlayers: number[]; // SD 対象の席番
    finalRanking: number[] | null; // 席番の順位並び
  };
}

/**
 * 演出イベント。操作画面が「いまの操作1回」に対して明示的に作って送る。表示側は状態の差分から推測しない。
 * - id は一意。表示側は同じ id を二度再生しない（二重受信・再送対策）。
 * - seat は r2.seats の添字（0始まり）。group は発生した組。表示側は現在の組と違う演出を捨てる。
 */
export type CueKind =
  | 'correct'   // +1
  | 'rentou2'   // 連答 +2
  | 'reach'     // リーチになった（correct/rentou2 と同じ席に付く）
  | 'wrong'     // ×
  | 'lose'      // 失格（沈む）
  | 'win'       // 勝ち抜け（この操作で○を取って勝った）
  | 'autoWin'   // 残り枠以下で自動勝ち抜け
  | 'groupEnd'; // 組終了の帯
export interface DisplayCue { id: string; group: number; kind: CueKind; seat?: number }

/**
 * state はスナップショット（描画の正）。cues が付いたときだけ演出を再生する。
 * cues が無い state（1手戻す・組切替・再接続・初回・手動の状態変更）は演出なしで即座に反映する。
 */
export type ChannelMessage = { type: 'state'; payload: DisplayPayload; cues?: DisplayCue[] } | { type: 'hello' };
