import { describe, expect, it, vi } from 'vitest';
import { normalizeRelayUrl, relayCall, sha256Hex } from '../slashClient';

describe('中継URL', () => {
  it('https のみ。末尾スラッシュ・/api/slash 付き・スキーム無しを正規化', () => {
    expect(normalizeRelayUrl('https://x.pages.dev/')).toBe('https://x.pages.dev');
    expect(normalizeRelayUrl('x.pages.dev')).toBe('https://x.pages.dev');
    expect(normalizeRelayUrl('https://x.pages.dev/api/slash/state')).toBe('https://x.pages.dev');
    expect(normalizeRelayUrl('http://x.pages.dev')).toBeNull();
    expect(normalizeRelayUrl('http://localhost:8788')).toBe('http://localhost:8788');
    expect(normalizeRelayUrl('')).toBeNull();
    expect(normalizeRelayUrl('javascript:alert(1)')).toBeNull();
  });
});
describe('relayCall', () => {
  it('例外を投げず、失敗は ok:false で返す／合言葉は encodeURIComponent でヘッダに入る', async () => {
    const f = vi.fn(async () => { throw new TypeError('x'); });
    const r = await relayCall({ url: 'https://x.test', key: '日本語' }, 'GET', 'state', {}, { fetch: f as unknown as typeof fetch });
    expect(r).toMatchObject({ ok: false, status: 0 });
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ 'x-slash-key': encodeURIComponent('日本語') });
    expect((await relayCall({ url: 'https://x.test', key: '' }, 'GET', 'state')).ok).toBe(false);
    expect((await relayCall({ url: 'ftp://x', key: 'k' }, 'GET', 'state')).ok).toBe(false);
  });
  it('sha256Hex は既知の値と一致（サーバーと同じ計算）', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
