import { streamPath, type BridgeCall, type RpcReply } from '../../shared';
import type { ClientContext } from '../context';
import { request } from './request';

type Payload = { args: Record<string, unknown> };
type OpenStream = (
  endpoint: string,
  payload: Payload,
  signal: AbortSignal,
  uplink?: AsyncIterable<unknown>,
  ...options: unknown[]
) => AsyncIterable<unknown>;

export interface Transport {
  connection: {
    rpc: { call(channel: string, endpoint: string, payload: Payload, signal: AbortSignal): Promise<RpcReply> };
    openWebSocket(path: string): WebSocket;
  };
  remote: { openRemoteStream: OpenStream };
}

type Route = { id: string; workspaceId: string; sessionId: string; signal: AbortSignal };

async function* stream(
  ctx: ClientContext,
  id: string,
  command: BridgeCall,
  signal: AbortSignal,
  input?: AsyncIterable<unknown>,
) {
  signal.throwIfAborted();
  const ws = ctx.connection.openWebSocket(streamPath);
  const close = () => ws.close();
  const handshake = setTimeout(close, 25000);
  signal.addEventListener('abort', close, { once: true });
  const reader = new ReadableStream<string>({
    start(controller) {
      ws.addEventListener('open', () => ws.send(JSON.stringify({ id, command })));
      ws.addEventListener('message', (event) => controller.enqueue(event.data));
      ws.addEventListener('close', () => controller.close());
    },
  }).getReader();
  async function send() {
    if (!input || command.endpoint !== 'terminal/attach') return;
    for await (const item of input) {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify(item));
    }
  }
  let pending = '';
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) {
        if (signal.aborted) return;
        throw new Error('Disconnected');
      }
      if (value === '{"ready":true}') {
        clearTimeout(handshake);
        void send().catch(close);
        continue;
      }
      pending += value;
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const frame = JSON.parse(pending.slice(0, end));
        pending = pending.slice(end + 1);
        if (frame.done) return;
        if (frame.error) throw Object.assign(new Error(frame.error.message ?? 'Disconnected'), frame.error);
        yield frame.value;
      }
      if (pending.length > 8 * 1024 * 1024) throw new Error('Frame too large');
    }
  } finally {
    clearTimeout(handshake);
    signal.removeEventListener('abort', close);
    close();
  }
}

// Keep DSH's generated clients, codecs and stream handles. Only route our isolated session IDs.
export function createGateway(ctx: ClientContext) {
  const routes = new Map<string, Route>();
  function lookup(endpoint: string, payload: Payload) {
    if (!endpoint.startsWith('workspaceFiles/') && !endpoint.startsWith('terminal/')) return;
    const args = { ...payload.args };
    const key = 'workspaceFileScopeId' in args ? 'workspaceFileScopeId' : 'agentId' in args ? 'agentId' : 'sessionId';
    const alias = args[key];
    if (typeof alias !== 'string' || !alias.startsWith('dsh-multi-server-')) return;
    const target = routes.get(alias);
    if (!target) throw new DOMException('Session closed', 'AbortError');
    delete args[key];
    const { id, workspaceId, sessionId, signal } = target;
    return { id, signal, command: { endpoint, args, workspaceId, sessionId } };
  }

  const { rpc } = ctx.connection;
  const remote = ctx.remote;
  const call = rpc.call;
  const open = remote.openRemoteStream;
  ctx.effect(() => {
    rpc.call = function (channel, endpoint, payload, signal) {
      const route = channel === '/api' && lookup(endpoint, payload);
      if (!route) return call.call(this, channel, endpoint, payload, signal);
      const body = { action: 'remote', id: route.id, command: { action: 'rpc', ...route.command } };
      return request<RpcReply>(JSON.stringify(body), AbortSignal.any([signal, route.signal]));
    };
    remote.openRemoteStream = function (endpoint, payload, signal, input, ...options) {
      const route = lookup(endpoint, payload);
      if (!route) return open.call(this, endpoint, payload, signal, input, ...options);
      return stream(ctx, route.id, route.command, AbortSignal.any([signal, route.signal]), input);
    };
    return () => {
      rpc.call = call;
      remote.openRemoteStream = open;
      routes.clear();
    };
  });
  return (alias: string, route: Route) => {
    routes.set(alias, route);
    route.signal.addEventListener('abort', () => routes.delete(alias), { once: true });
  };
}
