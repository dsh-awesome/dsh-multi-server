import type { Duplex } from 'node:stream';

import type { RemoteCommand, RemoteReply } from '../../shared';
import { check, ServerError } from '../errors';

export function maxPayload(action?: string) {
  // DSH accepts images up to 50 MiB. Only image reads need room for base64.
  return (action === 'image' ? 68 : action === 'rpc' || action === 'settings' ? 24 : 1) * 1024 * 1024;
}
export const maxRequest = 128 * 1024;

export const socketName = '.dsh-multi-server/control.sock';

// The page opens these links, so only an HTTPS page is accepted.
function page(value: unknown) {
  return typeof value === 'string' && value.length <= 4096 && value.startsWith('https://');
}

export function readFrame(stream: Duplex, limit: number) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    function read(chunk: Buffer) {
      const end = chunk.indexOf(10);
      size += end < 0 ? chunk.length : end;
      if (size > limit) {
        stream.off('data', read);
        reject(new ServerError('limit'));
        return;
      }
      chunks.push(end < 0 ? chunk : chunk.subarray(0, end));
      if (end < 0) return;
      stream.off('data', read);
      stream.pause();
      if (chunk.length > end + 1) stream.unshift(chunk.subarray(end + 1));
      try {
        const value: unknown = JSON.parse(Buffer.concat(chunks).toString());
        check(record(value));
        resolve(value);
      } catch {
        reject(new ServerError('invalid'));
      }
    }
    const closed = () => reject(new ServerError('offline'));
    stream.on('data', read).on('error', closed).once('end', closed).once('close', closed);
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const eventTypes = new Set([
  'command/run',
  'command/done',
  'turn/start',
  'step/start',
  'step/end',
  'turn/end',
  'user/message',
  'assistant/message',
  'tool/call',
  'tool/result',
]);

// The remote build shapes each event's data for display. Only check what the page and the host index by.
function validEvent(event: unknown) {
  return (
    record(event) &&
    Number.isSafeInteger(event.seq) &&
    Number.isFinite(event.time) &&
    eventTypes.has(event.type as string) &&
    record(event.data)
  );
}

export function validReply<C extends RemoteCommand>(command: C, value: unknown): value is RemoteReply[C['action']] {
  switch (command.action) {
    case 'account':
      return (
        record(value) &&
        (!record(value.attempt) || value.attempt.authorizeUrl === undefined || page(value.attempt.authorizeUrl)) &&
        (value.links === undefined || (record(value.links) && page(value.links.usage) && page(value.links.topUp)))
      );
    case 'image':
      return (
        record(value) &&
        record(value.attachment) &&
        typeof value.data === 'string' &&
        /^image\//.test(String(value.attachment.mediaType))
      );
    case 'read':
      if (!record(value) || !Array.isArray(value.events)) return false;
      // Skip an event this build cannot show instead of failing the whole page.
      value.events = value.events.filter(validEvent);
      return true;
    default:
      return value !== undefined;
  }
}
