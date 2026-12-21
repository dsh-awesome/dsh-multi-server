import { apiPath, deadlines, isErrorCode, uploadPath, type ErrorCode } from '../../shared';

// HTTP-only DSH Web pages may not expose crypto.randomUUID.
export function newRequestId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes,
    (value, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + value.toString(16).padStart(2, '0'),
  ).join('');
}

export async function request<T>(body: string | File, signal: AbortSignal, upload?: URLSearchParams): Promise<T> {
  const timeout = AbortSignal.timeout(upload ? deadlines.uploadRequest : deadlines.request);
  const url = new URL((upload ? uploadPath : apiPath).slice(1), document.baseURI);
  if (upload) url.search = upload.toString();
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': upload ? 'application/octet-stream' : 'application/json', 'X-DSH-Multi-Server': '1' },
    body,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, timeout]),
  });
  const result = await response.json();
  // A successful reply can itself carry an error, such as a forwarded RPC result. Only HTTP failures throw.
  if (!response.ok) throw result;
  return result;
}

export function errorCode(error: unknown): ErrorCode {
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'timeout';
  const code = error && typeof error === 'object' && 'error' in error ? error.error : error;
  return isErrorCode(code) ? code : 'network';
}

export function errorDetail(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'detail' in error && typeof error.detail === 'string'
    ? error.detail
    : undefined;
}
