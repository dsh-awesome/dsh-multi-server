import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { WebSocket, type RawData } from 'ws';

import { name, type RemoteReply } from '../../shared';
import { check } from '../errors';

export const maxPayload = 1024 * 1024;
export const maxRequest = 128 * 1024;
export const handshakeTimeout = 8000;

export function nonce() {
  return randomBytes(32).toString('hex');
}

export function proof(key: string, role: 'server' | 'client', challenge: string, reply: string, id: string) {
  return createHmac('sha256', key)
    .update(JSON.stringify([name, 1, role, challenge, reply, id]))
    .digest('hex');
}

export function verify(actual: unknown, expected: string) {
  check(
    typeof actual === 'string' &&
      /^[0-9a-f]{64}$/.test(actual) &&
      timingSafeEqual(Buffer.from(actual), Buffer.from(expected)),
    'unauthorized',
  );
}

export function frame(data: RawData) {
  const parsed = JSON.parse(data.toString());
  check(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
  return parsed;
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

function validMessage(value: unknown) {
  return record(value) && (value.role === 'assistant' || value.role === 'user') && typeof value.text === 'string';
}

export function validReply<A extends keyof RemoteReply>(action: A, value: unknown): value is RemoteReply[A] {
  switch (action) {
    case 'catalog':
      return Array.isArray(value) && value.every(validWorkspace);
    case 'read':
      return (
        record(value) &&
        typeof value.status === 'string' &&
        ['running', 'idle', 'attention', 'failed', 'cancelled'].includes(value.status) &&
        typeof value.hasMore === 'boolean' &&
        Array.isArray(value.messages) &&
        value.messages.every(validMessage)
      );
    case 'send':
    case 'cancel':
      return record(value) && typeof value.sessionId === 'string' && !!value.sessionId;
    default:
      return false;
  }
}

export function send(socket: WebSocket, data: unknown, limit = maxPayload) {
  check(socket.readyState === WebSocket.OPEN, 'offline');
  const message = JSON.stringify(data);
  check(Buffer.byteLength(message) <= limit, 'limit');
  check(socket.bufferedAmount < 2 * maxPayload, 'busy');
  socket.send(message);
}

// Both ends monitor the connection, including silent proxy disconnects.
export function heartbeat(socket: WebSocket) {
  let alive = true;
  socket.on('pong', () => {
    alive = true;
  });
  const timer = setInterval(() => {
    if (!alive) return socket.terminate();
    alive = false;
    if (socket.readyState === WebSocket.OPEN) socket.ping();
  }, 20000);
  timer.unref();
  socket.once('close', () => clearInterval(timer));
}
