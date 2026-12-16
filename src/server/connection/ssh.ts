import { createHash } from 'node:crypto';
import { Client, type ConnectConfig } from 'ssh2';

import { messageLimit, type SshLogin } from '../../shared';
import { sshAddress } from '../config/ssh';
import { check, ServerError } from '../errors';

interface Access {
  fingerprint: string;
  login: SshLogin;
}

function authentication({ password, privateKey }: SshLogin): ConnectConfig {
  if (privateKey) return { privateKey, passphrase: password || undefined };
  if (password) return { password };
  const agent = process.env.SSH_AUTH_SOCK;
  check(agent, 'sshAgent');
  return { agent };
}

function execute(client: Client, command: string) {
  return new Promise<{ exitCode: number | null; signal?: string; stdout: string; stderr: string; truncated: boolean }>(
    (resolve, reject) => {
      client.exec(command, (error, stream) => {
        const fail = () => reject(new ServerError('operation'));
        if (error) return fail();
        let stdout = '';
        let stderr = '';
        let truncated = false;
        function append(previous: string, chunk: string) {
          const value = previous + chunk;
          if (value.length > messageLimit) truncated = true;
          return value.slice(0, messageLimit);
        }
        stream.setEncoding('utf8').on('data', (data: string) => {
          stdout = append(stdout, data);
        });
        stream.stderr.setEncoding('utf8').on('data', (data: string) => {
          stderr = append(stderr, data);
        });
        stream.on('error', fail);
        stream.stderr.on('error', fail);
        stream.once('close', (exitCode: number | null, signal?: string) => {
          if (typeof exitCode !== 'number' && !signal) return fail();
          resolve({ exitCode, signal, stdout, stderr, truncated });
        });
        stream.end();
      });
    },
  );
}

export async function ssh(address: string, signal: AbortSignal, access?: Access, command?: string) {
  signal.throwIfAborted();
  const { host, port, username } = sshAddress(address);
  const auth = access && authentication(access.login);
  const client = new Client();
  const timeout = AbortSignal.timeout(command ? 600_000 : 15_000);
  const stop = AbortSignal.any([signal, timeout]);
  let cancel: () => void;
  try {
    return await new Promise<{ fingerprint: string } | Awaited<ReturnType<typeof execute>>>((resolve, reject) => {
      cancel = () => reject(new ServerError(timeout.aborted ? 'timeout' : 'sshOffline'));
      stop.addEventListener('abort', cancel, { once: true });
      client.on('error', (error: Error & { level?: string }) => {
        if (error.level === 'client-authentication') reject(new ServerError('sshAuth'));
        else if (error.level === 'agent') reject(new ServerError('sshAgent'));
        else if (error.level === 'client-timeout') reject(new ServerError('timeout'));
        else reject(new ServerError('sshOffline'));
      });
      client.once('close', () => reject(new ServerError('sshOffline')));
      client.once('ready', () => {
        if (!access || stop.aborted) return cancel();
        if (command) void execute(client, command).then(resolve, reject);
        else resolve({ fingerprint: access.fingerprint });
      });
      client.connect({
        host,
        port,
        username,
        ...auth,
        readyTimeout: 12000,
        keepaliveInterval: 15000,
        hostVerifier(key: Buffer) {
          const fingerprint = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
          // The first connection ends before authentication so the user can verify the key.
          if (!access) resolve({ fingerprint });
          else if (access.fingerprint === fingerprint) return true;
          else reject(new ServerError('sshHostKey'));
          return false;
        },
      });
    });
  } catch (error) {
    if (error instanceof ServerError) throw error;
    throw new ServerError(auth?.privateKey ? 'sshKey' : 'sshOffline');
  } finally {
    stop.removeEventListener('abort', cancel!);
    client.destroy();
  }
}
