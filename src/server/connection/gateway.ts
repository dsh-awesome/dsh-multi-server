import type { Socket } from 'node:net';
import { once } from 'node:events';

import type { BridgeCall } from '../../shared';
import type { Sessions } from '../context';
import { check } from '../errors';
import { maxRequest } from './protocol';

const calls = new Set([
  'workspaceFiles/list',
  'workspaceFiles/search',
  'workspaceFiles/stat',
  'workspaceFiles/read',
  'workspaceFiles/readBytes',
  'terminal/environment',
  'terminal/shells',
  'terminal/list',
  'terminal/create',
  'terminal/rename',
  'terminal/close',
  'terminal/handBack',
]);
const streams = new Set(['workspaceFiles/changes', 'terminal/attach', 'terminal/retain', 'terminal/watch']);
// What the host's Models settings reads and writes.
const settingsCalls = new Set([
  'settings/describe',
  'settings/mutate',
  'credentials/describe',
  'credentials/set',
  'credentials/unset',
  'llm/listProviders',
  'llm/listConfigurableProviders',
  'llm/discoverModels',
  'models/catalog',
]);

export function streamCommand({ workspaceId, sessionId, endpoint, args }: BridgeCall): BridgeCall {
  check(streams.has(endpoint) && typeof sessionId === 'string' && typeof workspaceId === 'string');
  return { workspaceId, sessionId, endpoint, args };
}

// Rebuild the DSH lookup argument from the verified workspace: the forwarded payload could name another session.
function payload({ endpoint, sessionId, args }: BridgeCall) {
  check(args && typeof args === 'object' && !Array.isArray(args));
  const key = endpoint.startsWith('workspaceFiles/')
    ? 'workspaceFileScopeId'
    : ['terminal/list', 'terminal/watch', 'terminal/retain'].includes(endpoint)
      ? 'sessionId'
      : 'agentId';
  check(!('workspaceFileScopeId' in args || 'sessionId' in args || 'agentId' in args));
  return { args: { ...args, [key]: sessionId } };
}

export function invoke(host: Sessions, command: BridgeCall, signal: AbortSignal) {
  check(calls.has(command.endpoint));
  return host.typertGateway.invokeRpc(command.endpoint, payload(command), signal, host.connection.browserPeer);
}

export function settings(host: Sessions, { endpoint, args }: { endpoint: string; args: unknown }, signal: AbortSignal) {
  check(settingsCalls.has(endpoint) && args && typeof args === 'object' && !Array.isArray(args));
  return host.typertGateway.invokeRpc(endpoint, { args }, signal, host.connection.browserPeer);
}

async function* input(socket: Socket) {
  let pending = '';
  socket.setEncoding('utf8');
  for await (const chunk of socket.iterator({ destroyOnReturn: false })) {
    pending += chunk;
    let end;
    while ((end = pending.indexOf('\n')) >= 0) {
      check(end <= maxRequest, 'limit');
      const item = pending.slice(0, end);
      pending = pending.slice(end + 1);
      yield JSON.parse(item);
    }
    check(pending.length <= maxRequest, 'limit');
  }
}

export async function serveStream(host: Sessions, command: BridgeCall, socket: Socket) {
  const { workspaceId, sessionId, endpoint } = streamCommand(command);
  check(
    host.workspaceRegistry.list().some((item) => item.id === workspaceId && item.sessionIds.includes(sessionId)) &&
      !host.workspaceRegistry.archivedSessionIds.includes(sessionId),
    'missing',
  );
  socket.setTimeout(0);
  const controller = new AbortController();
  const abort = () => controller.abort();
  socket.once('close', abort).once('end', abort);
  if (endpoint !== 'terminal/attach') socket.resume();
  const { wireStream } = host.typertGateway;
  try {
    const frames = await wireStream.open(
      endpoint,
      payload(command),
      input(socket),
      host.connection.browserPeer,
      controller.signal,
    );
    for await (const value of frames) {
      if (controller.signal.aborted) break;
      if (!socket.write(JSON.stringify({ value }) + '\n')) await once(socket, 'drain', { signal: controller.signal });
    }
    socket.end('{"done":true}\n');
  } catch (error) {
    if (!controller.signal.aborted) socket.end(JSON.stringify({ error: wireStream.failure(error) }) + '\n');
  } finally {
    abort();
  }
}
