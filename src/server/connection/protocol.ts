import type { Duplex } from 'node:stream';

import type { RemoteReply } from '../../shared';
import { check, ServerError } from '../errors';

export function maxPayload(action?: string) {
  // DSH accepts images up to 50 MiB. Only image reads need room for base64.
  return (action === 'image' ? 68 : action === 'rpc' ? 24 : 1) * 1024 * 1024;
}
export const maxRequest = 128 * 1024;

export const socketName = '.dsh-multi-server/control.sock';

// Each forwarded stream carries a single newline-delimited request and reply.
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

function named(value: unknown): value is Record<string, unknown> {
  return record(value) && typeof value.id === 'string' && !!value.id && typeof value.title === 'string';
}

function validSession(value: unknown) {
  return named(value) && Number.isFinite(value.updatedAt) && typeof value.running === 'boolean';
}

function validWorkspace(value: unknown) {
  return named(value) && Array.isArray(value.sessions) && value.sessions.every(validSession);
}

function validPart(part: unknown) {
  if (!record(part)) return false;
  if (part.type === 'tool-call')
    return typeof part.name === 'string' && typeof part.id === 'string' && part.arguments === '';
  return (part.type === 'text' || part.type === 'reasoning') && typeof part.text === 'string';
}

function validEvent(event: unknown) {
  if (!record(event) || !Number.isSafeInteger(event.seq) || !Number.isFinite(event.time) || !record(event.data))
    return false;
  const { source, content, message, reason } = event.data;
  switch (event.type) {
    case 'command/run':
      return typeof event.data.commandId === 'string' && typeof event.data.name === 'string';
    case 'command/done':
      return (
        typeof event.data.commandId === 'string' &&
        typeof event.data.kind === 'string' &&
        (event.data.text === undefined || typeof event.data.text === 'string')
      );
    case 'turn/start':
    case 'step/start':
    case 'step/end':
      return Number.isSafeInteger(event.data.turn);
    case 'turn/end':
      if (!record(reason) || typeof reason.kind !== 'string') return false;
      if (reason.kind === 'aborted') return record(reason.reason) && typeof reason.reason.kind === 'string';
      if (reason.kind === 'error') return record(reason.error) && typeof reason.error.message === 'string';
      return true;
    case 'user/message':
      return (
        record(source) &&
        source.kind === 'user' &&
        Array.isArray(content) &&
        content.every(
          (part) =>
            record(part) &&
            (part.type === 'text'
              ? typeof part.text === 'string'
              : record(part.attachment) &&
                typeof part.attachment.attachmentId === 'string' &&
                Number.isSafeInteger(part.attachment.bytes) &&
                (part.type === 'file'
                  ? typeof part.attachment.name === 'string'
                  : part.type === 'image' && /^image\/(png|jpeg|gif|webp)$/.test(String(part.attachment.mediaType)))),
        )
      );
    case 'assistant/message':
      return (
        record(message) &&
        record(message.source) &&
        typeof message.source.provider === 'string' &&
        typeof message.source.model === 'string' &&
        Array.isArray(message.content) &&
        message.content.every(validPart) &&
        Array.isArray(event.data.stream) &&
        !event.data.stream.length
      );
    case 'tool/call':
      return (
        typeof event.data.name === 'string' && typeof event.data.callId === 'string' && event.data.arguments === ''
      );
    case 'tool/result':
      return (
        record(message) &&
        record(message.source) &&
        typeof message.source.callId === 'string' &&
        Array.isArray(message.content) &&
        !message.content.length
      );
    default:
      return false;
  }
}

function selection(value: unknown) {
  return (
    record(value) &&
    Number.isSafeInteger(value.asOfSeq) &&
    record(value.values) &&
    (!value.values.permissions ||
      (record(value.values.permissions) && typeof value.values.permissions.currentValue === 'string')) &&
    (!value.values.modelSelection || record(value.values.modelSelection))
  );
}

export function validReply<A extends keyof RemoteReply>(action: A, value: unknown): value is RemoteReply[A] {
  switch (action) {
    case 'directory':
      return (
        value === null ||
        (record(value) && typeof value.path === 'string' && Array.isArray(value.entries) && Array.isArray(value.crumbs))
      );
    case 'mkdir':
      return typeof value === 'string';
    case 'workspace':
      return named(value);
    case 'rpc':
      return record(value) && typeof value.ok === 'boolean';
    case 'catalog':
      return Array.isArray(value) && value.every(validWorkspace);
    case 'permission':
    case 'model':
      return selection(value);
    case 'open':
      return (
        record(value) &&
        typeof value.sessionId === 'string' &&
        selection(value.selection) &&
        record(value.models) &&
        Array.isArray(value.models.groups) &&
        value.models.groups.every(
          (g) =>
            record(g) &&
            typeof g.id === 'string' &&
            Array.isArray(g.models) &&
            g.models.every((m) => record(m) && typeof m.id === 'string'),
        ) &&
        record(value.permissions) &&
        Array.isArray(value.permissions.options) &&
        value.permissions.options.every(
          (o) => record(o) && typeof o.value === 'string' && typeof o.name === 'string',
        ) &&
        Array.isArray(value.commands) &&
        value.commands.every((c) => record(c) && typeof c.name === 'string' && typeof c.description === 'string')
      );
    case 'command':
      return (
        record(value) &&
        ['success', 'error'].includes(String(value.kind)) &&
        (value.text === undefined || typeof value.text === 'string')
      );
    case 'image':
      return (
        record(value) &&
        record(value.attachment) &&
        typeof value.data === 'string' &&
        /^image\/(png|jpeg|gif|webp)$/.test(String(value.attachment.mediaType))
      );
    case 'upload':
      return record(value) && typeof value.receiptId === 'string' && (record(value.file) || record(value.image));
    case 'read':
      return (
        record(value) &&
        (!value.selection || selection(value.selection)) &&
        typeof value.status === 'string' &&
        ['running', 'idle', 'attention', 'failed', 'cancelled'].includes(value.status) &&
        typeof value.hasMore === 'boolean' &&
        Array.isArray(value.events) &&
        value.events.every(validEvent)
      );
    case 'send':
    case 'cancel':
      return record(value) && typeof value.sessionId === 'string' && !!value.sessionId;
    default:
      return false;
  }
}
