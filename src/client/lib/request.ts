import { apiPath, isErrorCode, type ErrorCode } from '../../shared';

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

export async function request<T>(body: string, signal: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(25000);
  const response = await fetch(new URL(apiPath.slice(1), document.baseURI), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-DSH-Multi-Server': '1' },
    body,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, timeout]),
  });
  const result = await response.json();
  if (!response.ok || result?.error) throw result?.error;
  return result;
}

export function errorCode(error: unknown): ErrorCode {
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'timeout';
  return isErrorCode(error) ? error : 'network';
}
