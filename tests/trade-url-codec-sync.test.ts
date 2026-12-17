import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  decodeGzipBase64UrlToQuery,
  encodeQueryToGzipBase64UrlSync,
  isGzipHash,
  resetDecodedGzipQueryCacheForTests,
} from '../utils/trade-url-codec';

const toBuffer = (code: string) =>
  Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

describe('encodeQueryToGzipBase64UrlSync：同步產生官方市集搜尋代碼', () => {
  const query = {
    status: { option: 'securable' },
    type: '紫晶藥劑',
    stats: [{ type: 'and', filters: [{ id: 'explicit.stat_3299347043' }] }],
  };

  it('產生合法 gzip 的 Base64URL 代碼，zlib 與官方同款解碼都解得回同一個 query', async () => {
    resetDecodedGzipQueryCacheForTests();
    const code = encodeQueryToGzipBase64UrlSync(query);

    expect(code).toMatch(/^H4sI[A-Za-z0-9_-]+$/);
    expect(isGzipHash(code)).toBe(true);
    expect(JSON.parse(gunzipSync(toBuffer(code)).toString('utf8'))).toEqual(query);
    expect(await decodeGzipBase64UrlToQuery(code)).toEqual(query);
  });

  it('超過單一 stored block 上限（65535 bytes）時拆成多個區塊仍可解回', () => {
    const large = { stats: [{ type: 'and', filters: [{ id: 'x'.repeat(140_000) }] }] };
    const code = encodeQueryToGzipBase64UrlSync(large);
    expect(JSON.parse(gunzipSync(toBuffer(code)).toString('utf8'))).toEqual(large);
  });

  it('無法轉成 JSON 的值直接拋錯', () => {
    expect(() => encodeQueryToGzipBase64UrlSync(undefined)).toThrow(TypeError);
  });
});
