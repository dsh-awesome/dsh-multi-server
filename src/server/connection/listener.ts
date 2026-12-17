import { chmodSync, lstatSync, mkdirSync, unlinkSync } from 'node:fs';
import { createConnection, createServer, type Socket } from 'node:net';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';

import { deadlines, release, type BridgeCall, type RemoteCommand } from '../../shared';
import { check, errorCode } from '../errors';
import { maxPayload, maxRequest, readFrame, socketName } from './protocol';

async function stale(path: string) {
  return new Promise<boolean>((resolve) => {
    const socket = createConnection(path);
    socket.setTimeout(1000, () => socket.destroy());
    socket.on('connect', () => socket.destroy());
    socket.on('error', (error: NodeJS.ErrnoException) => resolve(error.code === 'ECONNREFUSED'));
    socket.on('close', () => resolve(false));
  });
}

// The SSH server opens this socket as the authenticated OS user. A TCP port would be open to every local user.
export async function listen(
  directory: string,
  id: string,
  hasPlugins: () => boolean,
  stream: (command: BridgeCall, socket: Socket) => Promise<void>,
  execute: (command: RemoteCommand, stream: Socket) => Promise<unknown>,
) {
  if (!process.getuid) return;
  const path = join(directory, socketName);
  if (Buffer.byteLength(path) > (process.platform === 'linux' ? 107 : 103)) return;
  const folder = dirname(path);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const owner = lstatSync(folder);
  if (!owner.isDirectory() || owner.uid !== process.getuid() || owner.mode & 0o077) return;
  const existing = lstatSync(path, { throwIfNoEntry: false });
  if (existing) {
    if (!existing.isSocket() || existing.uid !== owner.uid || !(await stale(path))) return;
    unlinkSync(path);
  }

  const sockets = new Set<Socket>();
  const server = createServer(async (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.setTimeout(deadlines.remoteSocket, () => socket.destroy());
    try {
      const request = await readFrame(socket, maxRequest);
      if (request.action === 'hello') {
        socket.end(JSON.stringify({ version: 1, id, name: hostname(), plugins: hasPlugins(), release }) + '\n');
        return;
      }
      check(request.target === id, 'missing');
      if (request.action === 'stream') {
        await stream(request.command as BridgeCall, socket);
        return;
      }
      const command = request.command as RemoteCommand;
      const value = await execute(command, socket);
      const response = JSON.stringify({ value });
      check(Buffer.byteLength(response) <= maxPayload(command.action), 'limit');
      socket.end(response + '\n');
    } catch (error) {
      if (!socket.destroyed) socket.end(JSON.stringify({ error: errorCode(error) }) + '\n');
    }
  });
  server.maxConnections = 32;
  await new Promise<void>((resolve, reject) => {
    server.on('error', reject);
    server.listen(path, resolve);
  });
  chmodSync(path, 0o600);
  return () => {
    server.close();
    for (const socket of sockets) socket.destroy();
  };
}
