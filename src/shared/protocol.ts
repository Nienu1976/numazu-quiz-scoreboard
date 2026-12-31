// 操作画面 → 表示画面 の送信データ。本名・ふりがな・連絡先は型に存在しない（送れない）。
export const CHANNEL_NAME = 'numazu-quiz-display';

export type PlateKey = 'red' | 'blue' | 'yellow' | 'green';

export interface DisplaySeat {
  seatNo: number;
  displayName: string;
  /** 2行名の2行目（名前）。あるとき displayName は1行目（名字）。ハンドルネームは無し */
  displayName2?: string;
  plate: PlateKey | null;
  status: 'play' | 'win' | 'out';
  o: number;
  x: number;
  winOrder: number | null;
  isHolder: boolean; // 2R 連答権
}

/** 2R以外の早押しラウンド（3R-A/B/C・ExR phase2・SF・F）の座席。stage 'round' で送る */
export interface DisplayRoundSeat extends DisplaySeat { score: number; c: number; w: number; rest: number; isSelector: boolean }
export interface DisplayRound {
  kind: '3R-A' | '3R-B' | '3R-C' | 'ExR2' | 'SF' | 'F';
  unitKey: string; label: string; unitIndex: number; unitCount: number;
  phase: 'main' | 'needSD' | 'sd' | 'done';
  seatsToWin: number; winCount: number; questionCount: number; questionNo: number;
  /** 読んだ順の位置（封筒の問題でも進む）。スラッシュ帯の出し入れ用 */
  readSeq?: number;
  seats: DisplayRoundSeat[];
  sdPlayers: number[]; finalRanking: number[] | null;
  /** 操作画面でセット結果画面を閉じた（盤面に戻す） */
  resultClosed?: boolean;
  /** F の優勝演出の段（0=優勝発表の待機, 1=準優勝以下, 2=出航）。操作画面の「次へ」で進む */
  champStep?: number;
  /** サドンデス中の残り問題数（SD中のみ） */
  sdRemaining?: number;
  /**
   * SF: 「結果発表」を押した後だけ入る。無い間、表示画面は得点と順位を伏せる。
   * order は engine の順位（席番。1位→最下位）、winners は勝ち抜け、tied は勝ち抜け枠の同点（サドンデス待ち・実施中）。
   */
  sfReveal?: { order: number[]; winners: number[]; tied: number[] };
  /** 3R-C: 封筒（問題番号＋冒頭1単語）。used=出題済み、current=いま出題中 */
  envelopes?: { id: string; questionNo: number; initial: string; used: boolean; current: boolean }[];
  /** SF: 残り時間。表示側は remainingMs を sentAt 時点の値として、running の間ローカルで減らす */
  timer?: { started: boolean; running: boolean; timeUp: boolean; inputClosed: boolean; remainingMs: number; sentAt: number };
}
/** 3R コース選択の状態 */
export interface DisplayCourse {
  capacity: number; chosenCount: number; total: number;
  /** ルーレットで出て希望受付中のコース（無ければ null）。希望者名は確定まで出さない */
  current: 'A' | 'B' | 'C' | null;
  done: boolean;
  /** 最後のコースの自動割当で定員を超えたコース（警告用） */
  overflow: 'A' | 'B' | 'C' | null;
  courses: { id: 'A' | 'B' | 'C'; name: string; remaining: number; members: DisplayName[] }[];
}
export interface DisplayExr1 { finalized: boolean; advancers: DisplayName[] }
export interface DisplayName { displayName: string; displayName2?: string }
export interface IntroRow { rank: number; displayName: string; displayName2?: string; plate: PlateKey }

export interface DisplayR1Row { rank: number; displayName: string; displayName2?: string; plate: PlateKey }

export interface DisplayPayload {
  v: 1;
  at: number;
  stage: 'idle' | 'r1' | 'r2' | 'course' | 'exr1' | 'round' | 'intro';
  /** 1R 確定後のみ rows が入る（確定前に順位を漏らさない） */
  r1?: { finalized: boolean; rows: DisplayR1Row[] };
  round?: DisplayRound;
  course?: DisplayCourse;
  exr1?: DisplayExr1;
  /** 1R結果のターンオーバー発表（2Rの組ごと）。点数は含めない（非公表）。step は shared/intro.ts の introSteps の添字 */
  intro?: { groupIndex: number; groupCount: number; label: string; step: number; rows: IntroRow[] };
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
    readSeq?: number;
    seats: DisplaySeat[];
    sdPlayers: number[]; // SD 対象の席番
    sdRemaining?: number; // サドンデス中の残り問題数
    finalRanking: number[] | null; // 席番の順位並び
    resultClosed?: boolean; // 操作画面でセット結果画面を閉じた（盤面に戻す）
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
  | 'groupEnd'  // 組終了の帯
  | 'roulette'  // 3R コース選択: ルーレット演出を流す（中身は表示側）
  | 'timeUp'    // SF タイムアップ
  | 'introNext' // 1R結果発表を1段進める（step = 進んだ先の段）
  | 'sfReveal'  // SF 結果発表を押した（下位から順に得点を開ける）
  | 'sfOpen'    // 表示画面の内部用: SF の得点を1人分開けた
  | 'sfFinal'   // 表示画面の内部用: SF の発表が終わって勝ち抜けを強調
  | 'sfAfter'   // 表示画面の内部用: SF のタイムアップ表示を畳み終えて札を並べ直す
  | 'champNext'; // 優勝演出を1段進める（step: 1=準優勝以下, 2=出航）
export interface DisplayCue { id: string; group: number; kind: CueKind; seat?: number; step?: number; /** roulette: 止まるコース（0=A,1=B,2=C）。操作画面で指定 */ courseIndex?: number }

/**
 * state はスナップショット（描画の正）。cues が付いたときだけ演出を再生する。
 * cues が無い state（1手戻す・組切替・再接続・初回・手動の状態変更）は演出なしで即座に反映する。
 */
export type ChannelMessage = { type: 'state'; payload: DisplayPayload; cues?: DisplayCue[] } | { type: 'hello' } | { type: 'slash'; cue: SlashCue };

/**
 * スラッシュ（問題文の「読まれたところまで」）。中継 → 操作画面 → 表示画面。
 * 操作画面はその問題が判定（正解・誤答・スルー）されるまで表示画面へ転送しない。answer は解答（無ければ省略）。
 * id は一意（担当端末が付ける cid）。表示側は同じ id を二度出さない。qno は表示画面が「いまの問題か」を判定するのにだけ使い、画面には出さない。
 * pos は先頭から数えた文字数（コードポイント）。この直後にスラッシュを置く。
 * pos=-1 はスラッシュ無し（担当者が記録していない問題の、問題文と解答だけ）。
 */
export interface SlashCue { id: string; qno: number; text: string; pos: number; answer?: string; /** 読んだ順の位置（qno と違う時だけ）。表示画面の「いまの問題か」の判定に使う */ seq?: number }

/** 操作画面 → 中継に送る「いまの問題」。active=false はスラッシュ対象外（ペーパーの1R・ExR第1部・問題が出ていない時など） */
export interface SlashTarget { qno: number; active: boolean; label: string }
