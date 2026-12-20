import { describe, expect, it } from 'vitest';
import { clampPos, insertSlash, lengthOf, splitAt } from '../text';

describe('スラッシュ位置', () => {
  it('位置の直後に「／」を入れる', () => {
    expect(insertSlash('あいうえお', 0)).toBe('／あいうえお');
    expect(insertSlash('あいうえお', 2)).toBe('あい／うえお');
    expect(insertSlash('あいうえお', 5)).toBe('あいうえお／'); // 読み切り
  });
  it('範囲外は丸める', () => {
    expect(insertSlash('あい', 99)).toBe('あい／');
    expect(insertSlash('あい', -3)).toBe('／あい');
    expect(clampPos('あい', 1.9)).toBe(1);
  });
  it('サロゲートペア（𠮷・絵文字）を1文字と数える', () => {
    expect(lengthOf('𠮷野家')).toBe(3);
    expect(insertSlash('𠮷野家', 1)).toBe('𠮷／野家');
    expect(splitAt('😀あ', 1)).toEqual(['😀', 'あ']);
  });
  it('splitAt', () => { expect(splitAt('あいうえ', 3)).toEqual(['あいう', 'え']); });
});
