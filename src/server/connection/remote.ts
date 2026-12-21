import { pipeline } from 'node:stream/promises';
import type { Client, ClientChannel } from 'ssh2';
import { deadlines, isErrorCode, validVersion, type RemoteCommand, type RemoteReply } from '../../shared';
import { check, ServerError } from '../errors';
import { maxPayload, maxRequest, readFrame, socketName, validReply } from './protocol';
import { abortReason } from './ssh';

export type Route = string | ((client: Client) => Promise<ClientChannel>);

export interface Endpoint {
  path: Route;
  id: string;
}

export function openChannel(client: Client, path: Route, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise<ClientChannel>((resolve, reject) => {
    const abort = () => reject(abortReason(signal));
    signal.addEventListener('abort', abort, { once: true });
    function connected(channel: ClientChannel) {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) channel.close();
      else resolve(channel);
    }
    function failed(error: unknown) {
      signal.removeEventListener('abort', abort);
      reject(error);
    }
    if (typeof path === 'function') return void path(client).then(connected, failed);
    try {
      check(
        path.startsWith('/') &&
          path.endsWith('/' + socketName) &&
          !path.includes('\0') &&
          Buffer.byteLength(path) <= 107,
        'invalid',
      );
    } catch (error) {
      return failed(error);
    }
    client.openssh_forwardOutStreamLocal(path, (err, channel) => {
      if (err) failed(new ServerError('sshForward'));
      else connected(channel);
    });
  });
}

async function exchange(
  client: Client,
  path: Route,
  request: { action: 'hello' } | { target: string; command: RemoteCommand },
  timeout: number,
  data?: AsyncIterable<Uint8Array>,
  caller?: AbortSignal,
) {
  if (caller?.aborted) throw abortReason(caller);
  const body = JSON.stringify(request);
  check(Buffer.byteLength(body) <= maxRequest, 'limit');
  const timer = AbortSignal.timeout(timeout);
  const signal = caller ? AbortSignal.any([caller, timer]) : timer;
  const stream = await openChannel(client, path, signal);
  let onAbort: (() => void) | undefined;
  try {
    const reply = new Promise<Record<string, unknown>>((resolve, reject) => {
      onAbort = () => reject(abortReason(signal));
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      readFrame(stream, maxPayload('command' in request ? request.command.action : undefined)).then(resolve, reject);
      stream.write(body + '\n');
      if (data) void pipeline(data, stream, { end: false, signal }).catch(reject);
    });
    const result = await reply;
    if (isErrorCode(result.error)) throw new ServerError(result.error);
    return result;
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
    stream.resume();
    stream.close();
  }
}

export async function identify(client: Client, path: Route, localId: string) {
  const { version, id, name, plugins, release } = await exchange(
    client,
    path,
    { action: 'hello' },
    typeof path === 'string' ? 3500 : 15000,
  );
  check(
    version === 1 &&
      typeof id === 'string' &&
      !!id.trim() &&
      id.length <= 256 &&
      typeof name === 'string' &&
      name.length <= 255,
  );
  check(id !== localId, 'self');
  return {
    id,
    path,
    name,
    plugins: typeof plugins === 'boolean' ? plugins : undefined,
    release: validVersion(release) ? release : undefined,
  };
}

export async function call<C extends RemoteCommand>(
  client: Client,
  endpoint: Endpoint,
  command: C,
  data?: AsyncIterable<Uint8Array>,
  signal?: AbortSignal,
): Promise<RemoteReply[C['action']]> {
  check((command.action === 'upload') === !!data);
  const { value } = await exchange(
    client,
    endpoint.path,
    { target: endpoint.id, command },
    command.action === 'pluginChange' ? deadlines.pluginChange : data ? deadlines.upload : deadlines.remoteCall,
    data,
    signal,
  );
  check(validReply(command, value));
  return value;
}
