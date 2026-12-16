import { pipeline } from 'node:stream/promises';
import type { Client, ClientChannel } from 'ssh2';
import { isErrorCode, type RemoteCommand, type RemoteReply } from '../../shared';
import { check, ServerError } from '../errors';
import { maxPayload, maxRequest, readFrame, socketName, validReply } from './protocol';

interface Endpoint {
  path: string;
  id: string;
}

async function exchange(
  client: Client,
  path: string,
  request: { action: 'hello' } | { target: string; command: RemoteCommand },
  timeout: number,
  data?: AsyncIterable<Uint8Array>,
) {
  check(
    path.startsWith('/') && path.endsWith('/' + socketName) && !path.includes('\0') && Buffer.byteLength(path) <= 107,
    'invalid',
  );
  const body = JSON.stringify(request);
  check(Buffer.byteLength(body) <= maxRequest, 'limit');
  const signal = AbortSignal.timeout(timeout);
  let stream: ClientChannel | undefined;
  const reply = new Promise<Record<string, unknown>>((resolve, reject) => {
    signal.onabort = () => reject(new ServerError('timeout'));
    client.openssh_forwardOutStreamLocal(path, (err, channel) => {
      if (err) return reject(new ServerError('sshForward'));
      if (signal.aborted) return channel.close();
      stream = channel;
      readFrame(channel, maxPayload('command' in request ? request.command.action : undefined)).then(resolve, reject);
      channel.write(body + '\n');
      if (data) void pipeline(data, channel, { end: false, signal }).catch(reject);
    });
  });
  try {
    const result = await reply;
    if (isErrorCode(result.error)) throw new ServerError(result.error);
    return result;
  } finally {
    signal.onabort = null;
    stream?.close();
  }
}

export async function identify(client: Client, path: string, localId: string) {
  const { version, id, name } = await exchange(client, path, { action: 'hello' }, 3500);
  check(
    version === 1 &&
      typeof id === 'string' &&
      /^[a-f0-9-]{36}$/.test(id) &&
      typeof name === 'string' &&
      name.length <= 255,
  );
  check(id !== localId, 'self');
  return { id, path, name };
}

export async function call<C extends RemoteCommand>(
  client: Client,
  endpoint: Endpoint,
  command: C,
  data?: AsyncIterable<Uint8Array>,
): Promise<RemoteReply[C['action']]> {
  check(
    command &&
      [
        'workspace',
        'directory',
        'mkdir',
        'rpc',
        'catalog',
        'read',
        'send',
        'cancel',
        'open',
        'permission',
        'model',
        'upload',
        'command',
        'image',
      ].includes(command.action),
  );
  check((command.action === 'upload') === !!data);
  const { value } = await exchange(
    client,
    endpoint.path,
    { target: endpoint.id, command },
    data ? 120000 : 20000,
    data,
  );
  check(validReply(command.action, value));
  return value as RemoteReply[C['action']];
}
