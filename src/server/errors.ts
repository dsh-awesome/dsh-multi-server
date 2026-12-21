import type { ErrorCode } from '../shared';

export class ServerError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
  ) {
    super(code);
  }
}

export function errorCode(error: unknown): ErrorCode {
  return error instanceof ServerError ? error.code : 'operation';
}

export function check(valid: unknown, code: ErrorCode = 'invalid'): asserts valid {
  if (!valid) throw new ServerError(code);
}
