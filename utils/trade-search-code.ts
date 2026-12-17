/**
 * 官方市集搜尋代碼（gzip 後的 Base64URL 查詢 JSON，ADR-0008）的解碼與產生。
 * 不依賴 UI 字典，Background 也能使用；`trade-url-codec.ts` 轉出同樣的函式。
 */
function decodeBase64UrlToBinary(hash: string): string | null {
  if (typeof hash !== 'string' || hash.length < 4) return null;
  try {
    let base64 = hash.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    return atob(base64);
  } catch {
    return null;
  }
}

function hasGzipMagicHeader(binary: string | null): binary is string {
  return (
    binary !== null &&
    binary.length >= 3 &&
    binary.charCodeAt(0) === 0x1f &&
    binary.charCodeAt(1) === 0x8b &&
    binary.charCodeAt(2) === 0x08
  );
}

/**
 * 檢查 Base64URL 字串是否為合法的 Gzip 格式（包含 0x1f, 0x8b, 0x08 magic header）
 */
export function isGzipHash(hash: string): boolean {
  return hasGzipMagicHeader(decodeBase64UrlToBinary(hash));
}

const DECODED_GZIP_QUERY_CACHE_LIMIT = 1024;
const decodedGzipTextCache = new Map<string, string | null>();
const inflightGzipDecode = new Map<string, Promise<string | null>>();

function getCachedDecodedGzipText(hash: string): string | null | undefined {
  if (!decodedGzipTextCache.has(hash)) return undefined;
  const value = decodedGzipTextCache.get(hash) ?? null;
  // LRU 更新：移至最新位置
  decodedGzipTextCache.delete(hash);
  decodedGzipTextCache.set(hash, value);
  return value;
}

function setCachedDecodedGzipText(hash: string, value: string | null): void {
  if (decodedGzipTextCache.has(hash)) {
    decodedGzipTextCache.delete(hash);
  } else if (decodedGzipTextCache.size >= DECODED_GZIP_QUERY_CACHE_LIMIT) {
    const oldestKey = decodedGzipTextCache.keys().next().value;
    if (oldestKey !== undefined) decodedGzipTextCache.delete(oldestKey);
  }
  decodedGzipTextCache.set(hash, value);
}

function parseDecodedQueryJson(text: string | null): any | null {
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

/** 測試用：清除 gzip 查詢解碼快取，避免不同測試之間互相影響 */
export function resetDecodedGzipQueryCacheForTests(): void {
  decodedGzipTextCache.clear();
  inflightGzipDecode.clear();
}

/**
 * 利用瀏覽器原生的 DecompressionStream('gzip') 將 Gzip-Base64URL 解碼為 query 物件
 * 若為舊版短網址（非 Gzip 格式）或解碼失敗，回傳 null（明確不支援舊版短網址）
 *
 * 解壓後的 JSON 原文以有上限的 LRU 快取並去重並發請求，避免同一搜尋 ID 在書籤比對、
 * 歷史副標與條件預覽之間重複建立 DecompressionStream；每次回傳皆提供獨立物件以防呼叫端原地修改。
 */
export async function decodeGzipBase64UrlToQuery(hash: string): Promise<any | null> {
  if (typeof hash !== 'string' || hash.length < 4) return null;
  const cached = getCachedDecodedGzipText(hash);
  if (cached !== undefined) return parseDecodedQueryJson(cached);

  const pending = inflightGzipDecode.get(hash);
  if (pending) return parseDecodedQueryJson(await pending);

  const binary = decodeBase64UrlToBinary(hash);
  if (!hasGzipMagicHeader(binary)) return null;

  let firstParsed: any | null = null;
  const task = (async (): Promise<string | null> => {
    try {
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const stream = new Blob([bytes]).stream();
      const decompressedStream = stream.pipeThrough(new DecompressionStream('gzip'));
      const response = new Response(decompressedStream);
      const text = await response.text();
      firstParsed = parseDecodedQueryJson(text);
      const validated = firstParsed ? text : null;
      setCachedDecodedGzipText(hash, validated);
      return validated;
    } catch {
      setCachedDecodedGzipText(hash, null);
      return null;
    } finally {
      inflightGzipDecode.delete(hash);
    }
  })();

  inflightGzipDecode.set(hash, task);
  await task;
  return firstParsed;
}

/**
 * decodeGzipBase64UrlToQuery 的反向：query 物件轉成官方市集的搜尋代碼（gzip 後的 Base64URL）。
 * 官網接受本機產生的代碼（國際服、台服、PoE 1 與 PoE 2 皆已實測），可直接放在搜尋網址路徑。
 */
export async function encodeQueryToGzipBase64Url(query: unknown): Promise<string> {
  const json = JSON.stringify(query);
  if (typeof json !== 'string') throw new TypeError('query 無法轉成 JSON');
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
