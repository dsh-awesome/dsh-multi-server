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

function wallets(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length <= 8 &&
    value.every(
      (wallet) =>
        record(wallet) &&
        (wallet.currency === 'CNY' || wallet.currency === 'USD') &&
        typeof wallet.balance === 'string' &&
        /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(wallet.balance) &&
        wallet.balance.length <= 64,
    )
  );
}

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

function workspaceSummary(value: unknown) {
  return named(value) && typeof value.path === 'string';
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

export function validReply<C extends RemoteCommand>(command: C, value: unknown): value is RemoteReply[C['action']] {
  switch (command.action) {
    case 'plugins':
      return (
        Array.isArray(value) &&
        value.every(
          (item) =>
            record(item) &&
            typeof item.name === 'string' &&
            (item.version === undefined || typeof item.version === 'string') &&
            (item.icon === undefined || typeof item.icon === 'string') &&
            (item.settings === undefined ||
              (Array.isArray(item.settings) && item.settings.every((id) => typeof id === 'string'))) &&
            ['enabled', 'broken', 'locked', 'removable', 'updatable'].every((key) => typeof item[key] === 'boolean'),
        )
      );
    case 'pluginChange':
      return value === 'applied' || value === 'restart-required' || value === 'overridden';
    case 'account':
      return (
        record(value) &&
        typeof value.signedIn === 'boolean' &&
        (value.attempt === undefined ||
          (record(value.attempt) &&
            typeof value.attempt.phase === 'string' &&
            (value.attempt.authorizeUrl === undefined || page(value.attempt.authorizeUrl)))) &&
        (value.callback === undefined ||
          (record(value.callback) &&
            typeof value.callback.host === 'string' &&
            Number.isInteger(value.callback.port) &&
            Number(value.callback.port) > 0 &&
            Number(value.callback.port) < 65536)) &&
        (value.contact === undefined || (typeof value.contact === 'string' && value.contact.length <= 256)) &&
        (value.balance === undefined ||
          (record(value.balance) && wallets(value.balance.wallets) && wallets(value.balance.bonus))) &&
        (value.links === undefined || (record(value.links) && page(value.links.usage) && page(value.links.topUp)))
      );
    case 'directory':
      return (
        value === null ||
        (record(value) && typeof value.path === 'string' && Array.isArray(value.entries) && Array.isArray(value.crumbs))
      );
    case 'mkdir':
      return typeof value === 'string';
    case 'workspace':
      return named(value);
    case 'workspaceList':
      return Array.isArray(value) && value.every(workspaceSummary);
    case 'workspaceChange':
      if (!record(value)) return false;
      switch (command.change.action) {
        case 'create':
          return workspaceSummary(value) && typeof value.created === 'boolean';
        case 'rename':
          return workspaceSummary(value) && value.id === command.change.workspace;
        case 'move':
          return Array.isArray(value.workspaceIds) && value.workspaceIds.every((id) => typeof id === 'string' && id);
        case 'archive_all_sessions':
          if (value.error === 'busy')
            return typeof value.active === 'number' && Number.isSafeInteger(value.active) && value.active > 0;
          return typeof value.archived === 'number' && Number.isSafeInteger(value.archived) && value.archived >= 0;
        case 'remove':
          return value.removed === true;
        default:
          return false;
      }
    case 'rpc':
    case 'settings':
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
      if (
        !record(value) ||
        (value.selection && !selection(value.selection)) ||
        !['running', 'idle', 'attention', 'failed', 'cancelled'].includes(value.status as string) ||
        typeof value.hasMore !== 'boolean' ||
        !Array.isArray(value.events)
      )
        return false;
      // Skip an event this build cannot show instead of failing the whole page.
      value.events = value.events.filter(validEvent);
      return true;
    case 'send':
    case 'cancel':
      return record(value) && typeof value.sessionId === 'string' && !!value.sessionId;
    default:
      return false;
  }
}
