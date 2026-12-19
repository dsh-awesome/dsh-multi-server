import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Client, type AnyAuthMethod, type ClientChannel, type ConnectConfig } from 'ssh2';

import { messageLimit, type SshLogin } from '../../shared';
import { sshAddress } from '../config/ssh';
import { ServerError } from '../errors';

interface Access {
  fingerprint: string;
  login: SshLogin;
}

function defaultKey(name: string) {
  let fd: number | undefined;
  try {
    fd = openSync(join(homedir(), '.ssh', name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const file = fstatSync(fd);
    if (!file.isFile() || file.size > 65536) return;
    if (process.getuid && (file.uid !== process.getuid() || file.mode & 0o077)) return;
    return readFileSync(fd);
  } catch {
    return;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// ssh2 requests each method after host verification, stopping at the first success.
function* defaults(username: string): Generator<AnyAuthMethod, false> {
  const agent = process.env.SSH_AUTH_SOCK;
  if (agent) yield { type: 'agent', username, agent };
  for (const name of ['id_ed25519', 'id_ecdsa', 'id_rsa']) {
    const key = defaultKey(name);
    if (key) yield { type: 'publickey', username, key };
  }
  return false;
}

function authentication(username: string, { password, privateKey }: SshLogin): ConnectConfig {
  if (privateKey) return { privateKey, passphrase: password || undefined };
  if (password) return { password };
  const methods = defaults(username);
  return { authHandler: () => methods.next().value };
}

// Without saved access the connection stops at host verification and yields the server's fingerprint.
async function connect(address: string, signal: AbortSignal, access?: Access) {
  signal.throwIfAborted();
  const { host, port, username } = sshAddress(address);
  const auth = access && authentication(username, access.login);
  const client = new Client();
  const stop = () => client.destroy();
  signal.addEventListener('abort', stop, { once: true });
  client.once('close', () => signal.removeEventListener('abort', stop));
  try {
    return await new Promise<Client | string>((resolve, reject) => {
      client.on('error', (error: Error & { level?: string }) => {
        // ssh2 continues to the next key when the agent is unavailable.
        if (error.level === 'agent' && auth?.authHandler) return;
        if (error.level === 'client-authentication') {
          return reject(new ServerError(auth?.authHandler ? 'sshDefaults' : 'sshAuth'));
        }
        reject(new ServerError(error.level === 'client-timeout' ? 'timeout' : 'sshOffline'));
      });
      client.once('close', () => reject(new ServerError('sshOffline')));
      client.once('ready', () => resolve(client));
      client.connect({
        host,
        port,
        username,
        ...auth,
        readyTimeout: 12000,
        keepaliveInterval: 15000,
        hostVerifier(key: Buffer) {
          const fingerprint = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
          if (!access) resolve(fingerprint);
          else if (access.fingerprint === fingerprint) return true;
          else reject(new ServerError('sshHostKey'));
          return false;
        },
      });
    });
  } catch (error) {
    client.destroy();
    if (error instanceof ServerError) throw error;
    throw new ServerError(auth?.privateKey ? 'sshKey' : 'sshOffline');
  } finally {
    if (!access) client.destroy();
  }
}

export function hostKey(address: string, signal: AbortSignal) {
  return connect(address, signal) as Promise<string>;
}

export function dial(address: string, signal: AbortSignal, access: Access) {
  return connect(address, signal, access) as Promise<Client>;
}

export function execute(
  client: Client,
  command: string,
  signal: AbortSignal,
  input: string | ((stream: ClientChannel) => void) = '',
) {
  signal.throwIfAborted();
  return new Promise<{ exitCode: number | null; signal?: string; stdout: string; stderr: string; truncated: boolean }>(
    (resolve, reject) => {
      let close: (() => void) | undefined;
      const cancel = () => {
        cleanup();
        reject(new ServerError(signal.reason?.name === 'TimeoutError' ? 'timeout' : 'sshOffline'));
        close?.();
      };
      function cleanup() {
        signal.removeEventListener('abort', cancel);
        client.off('close', fail);
      }
      function fail() {
        cleanup();
        reject(new ServerError('operation'));
      }
      signal.addEventListener('abort', cancel, { once: true });
      client.once('close', fail);
      client.exec(command, (error, stream) => {
        if (error) return fail();
        stream.on('error', fail);
        stream.stderr.on('error', fail);
        close = () => stream.close();
        if (signal.aborted) {
          close();
          return;
        }
        let stdout = '',
          stderr = '',
          truncated = false;
        const limit = input ? 512 * 1024 : messageLimit;
        function append(previous: string, chunk: string) {
          const value = previous + chunk;
          if (value.length > limit) truncated = true;
          return value.slice(0, limit);
        }
        stream.setEncoding('utf8').on('data', (data: string) => {
          stdout = append(stdout, data);
        });
        stream.stderr.setEncoding('utf8').on('data', (data: string) => {
          stderr = append(stderr, data);
        });
        stream.once('close', (exitCode: number | null, signal?: string) => {
          cleanup();
          if (typeof exitCode === 'number' || signal) resolve({ exitCode, signal, stdout, stderr, truncated });
          else reject(new ServerError('operation'));
        });
        if (typeof input === 'string') stream.end(input);
        else input(stream);
      });
    },
  );
}

// Listens on a local loopback port and forwards each connection to host:port on the SSH server.
export function tunnel(client: Client, { host, port }: { host: string; port: number }) {
  const server = createServer((socket) => {
    client.forwardOut('127.0.0.1', 0, host, port, (error, channel) => {
      if (error) return socket.destroy();
      socket.pipe(channel).pipe(socket);
      socket.on('error', () => channel.close()).on('close', () => channel.close());
      channel.on('close', () => socket.destroy());
    });
  });
  server.unref();
  return new Promise<Server>((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', () => resolve(server));
  });
}
