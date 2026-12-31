import type { EngineConfig } from './types';

/**
 * 3R の問題番号（コースごとに固定。rules_spec §1.5）。変えるときはここだけ直す。
 * 3R は通し番号を使わず、4R以降の通し番号は 3R の前の続きになる。
 */
export const COURSE_QUESTION_NUMBERS = {
  '3R-A': 701,
  '3R-B': 801,
  '3R-C': { envelopeFirst: 901, envelopeLast: 950, suddenDeathFirst: 951 },
} as const;

/** 暫定値は rules_spec.md どおり。回答が来たらここだけ変える。 */
export const DEFAULT_CONFIG: EngineConfig = {
  wrongEndsQuestion: true,
  maxQuestions: null,
  maxQuestionsByKind: { '2R': 40, '3R-A': 50, '3R-B': 50, '3R-C': 50, ExR2: 30, F: 60 },
  fReadToEnd: false,
  sdMaxOffset: 1,
  autoAdvance: true,
  r2InitialHolder: false,
  r2BonusKeepsHolder: false,
  r2WrongByHolderClears: true,
  r2WrongByOthersClears: false,
  r2ThroughClears: false,
  sevenBySevenWin: 'product',
  sevenBySevenTarget: 49,
  sfAllowNegative: true,
  exrCapacity: 12,
  courseCapacity: 10,
};

export function mergeConfig(c?: Partial<EngineConfig>): EngineConfig {
  return { ...DEFAULT_CONFIG, ...(c ?? {}) };
}
