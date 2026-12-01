import type { EngineConfig } from './types';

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
