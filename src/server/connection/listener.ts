import { hostname } from 'node:os';
import { WebSocketServer, type WebSocket } from 'ws';

import { socketPath, type RemoteCommand } from '../../shared';
import type { HostContext } from '../context';
import type { Settings } from '../config/settings';
import { check, errorCode } from '../errors';
import { frame, handshakeTimeout, heartbeat, maxRequest, nonce, proof, send, verify } from './protocol';

export function listen(
  host: HostContext['webServer'],
  settings: () => Settings,
  execute: (command: RemoteCommand) => Promise<unknown>,
) {
  const server = new WebSocketServer({ noServer: true, maxPayload: maxRequest, perMessageDeflate: false });
  // Only this upgrade uses the plugin challenge. Management remains on DSH's owner routes.
  const unregister = host.registerUpgrade({
    path: socketPath,
    auth: 'anonymous',
    handler(request, socket, head) {
      if (!settings().key || request.headers.origin !== undefined || server.clients.size >= 64) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      server.handleUpgrade(request, socket, head, accept);
    },
  });

  function accept(socket: WebSocket) {
    const challenge = nonce();
    const timer = setTimeout(() => socket.terminate(), handshakeTimeout);
    socket.once('close', () => clearTimeout(timer));
    socket.on('error', () => socket.terminate());
    socket.once('message', (data) => {
      try {
        const { reply, signature } = frame(data);
        const { key, id } = settings();
        check(key && typeof reply === 'string' && /^[a-f0-9]{64}$/.test(reply));
        verify(signature, proof(key, 'client', challenge, reply, id));
        clearTimeout(timer);
        send(socket, { signature: proof(key, 'server', challenge, reply, id), name: hostname() });
        heartbeat(socket);
        serve(socket);
      } catch {
        socket.close(4001, 'Unauthorized');
      }
    });
    send(socket, { version: 1, id: settings().id, challenge });
  }

  function serve(socket: WebSocket) {
    let active = 0;
    socket.on('message', async (data) => {
      let id;
      try {
        const input = frame(data);
        id = input.id;
        check(Number.isSafeInteger(id));
        check(active < 8, 'busy');
        active++;
        try {
          const value = await execute(input.command);
          send(socket, { id, value });
        } finally {
          active--;
        }
      } catch (error) {
        try {
          send(socket, { id, error: errorCode(error) });
        } catch {
          socket.terminate();
        }
      }
    });
  }

  function revoke() {
    for (const client of server.clients) client.terminate();
  }

  return {
    revoke,
    close() {
      unregister();
      revoke();
      server.close();
    },
  };
}
