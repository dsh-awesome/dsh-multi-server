import type { Client, ClientChannel } from 'ssh2';
import { WebSocket, WebSocketServer } from 'ws';

import { streamPath, type BridgeCall } from '../../shared';
import type { HostContext } from '../context';
import type { Manager } from '../manager';
import { check, ServerError } from '../errors';
import { streamCommand } from './gateway';
import { maxRequest } from './protocol';

export function registerStreams(ctx: HostContext, manager: Manager) {
  const server = new WebSocketServer({ noServer: true, maxPayload: maxRequest });
  const dispose = ctx.webServer.registerUpgrade({
    path: streamPath,
    auth: 'required',
    handler(request, socket, head, peer) {
      if (peer?.principal.kind !== 'owner' || peer.signal.aborted) return void socket.destroy();
      server.handleUpgrade(request, socket, head, (ws) => {
        const close = () => ws.terminate();
        const timer = setTimeout(close, 10000);
        peer.signal.addEventListener('abort', close, { once: true });
        ws.on('error', close).once('close', () => {
          clearTimeout(timer);
          peer.signal.removeEventListener('abort', close);
        });
        ws.once('message', (raw) => {
          clearTimeout(timer);
          try {
            const { id, command } = JSON.parse(raw.toString());
            void manager.stream(id, streamCommand(command), ws).catch(() => ws.close(1011));
          } catch {
            ws.close(1008);
          }
        });
      });
    },
  });
  ctx.effect(() => () => {
    for (const ws of server.clients) ws.terminate();
    server.close();
    return dispose();
  });
}

export async function forwardStream(
  client: Client,
  endpoint: { id: string; path: string },
  command: BridgeCall,
  ws: WebSocket,
) {
  const header = JSON.stringify({ target: endpoint.id, action: 'stream', command });
  check(Buffer.byteLength(header) < maxRequest, 'limit');
  const channel = await new Promise<ClientChannel>((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.close(1011);
      reject(new ServerError('timeout'));
    }, 10000);
    client.openssh_forwardOutStreamLocal(endpoint.path, (err, channel) => {
      clearTimeout(timer);
      if (err) return reject(err);
      if (ws.readyState !== WebSocket.OPEN) {
        channel.close();
        reject(new ServerError('offline'));
        return;
      }
      resolve(channel);
    });
  });
  const close = () => channel.close();
  ws.once('close', close);
  try {
    channel.write(header + '\n');
    if (command.endpoint === 'terminal/attach')
      ws.on('message', (raw) => {
        if (!channel.write(raw.toString() + '\n')) {
          ws.pause();
          channel.once('drain', () => ws.resume());
        }
      });
    ws.send('{"ready":true}');
    channel.setEncoding('utf8');
    for await (const chunk of channel) {
      if (ws.readyState !== WebSocket.OPEN) break;
      await new Promise<void>((resolve, reject) =>
        ws.send(chunk, { binary: false }, (error) => (error ? reject(error) : resolve())),
      );
    }
  } finally {
    ws.off('close', close);
    channel.close();
    ws.close();
  }
}
