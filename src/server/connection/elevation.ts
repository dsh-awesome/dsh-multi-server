import type { Client, ClientChannel } from 'ssh2';
import type { Elevation } from '../../shared';
import type { DshAccess } from '../config/settings';
import { check, ServerError } from '../errors';
import installer from './install.py';
import { readFrame } from './protocol';
import { execute } from './ssh';

const marker = 'DSH_ROOT_READY\n';

function command(elevation?: Elevation, relay = false) {
  const python = relay
    ? '/usr/bin/python3 -I -B -c "import sys; exec(sys.stdin.readline())"'
    : '/usr/bin/python3 -I -B -';
  const worker = "'echo DSH_ROOT_READY; exec " + python + "'";
  if (elevation === undefined) return 'exec /usr/bin/sudo -n -- /bin/sh -c ' + worker;
  check(elevation && (elevation.method === 'sudo' || elevation.method === 'su'));
  const { method, password } = elevation;
  check(
    typeof password === 'string' && password.length && Buffer.byteLength(password) <= 510 && !/[\0\r\n]/.test(password),
  );
  return method === 'sudo'
    ? 'LC_ALL=C exec /usr/bin/sudo -S -k -p DSH_SUDO_PASSWORD: -- /bin/sh -c ' + worker
    : 'LC_ALL=C exec /usr/bin/su --login -c ' + worker + ' root';
}

function handshake(stream: ClientChannel, elevation: Elevation | undefined, complete: (sent: boolean) => void) {
  const timer = setTimeout(() => stream.close(), 12000);
  stream.once('close', () => clearTimeout(timer));
  let prompt = '',
    reply = '';
  let sent = false;
  function authenticate(data: string) {
    if (!elevation) return;
    prompt = (prompt + data).slice(-64);
    if (
      elevation.method === 'sudo'
        ? !prompt.trimEnd().endsWith('DSH_SUDO_PASSWORD:')
        : !/(^|\n)Password:\s*$/.test(prompt)
    )
      return;
    prompt = '';
    if (sent) {
      stream.stderr.off('data', authenticate);
      stream.end();
      return;
    }
    sent = true;
    stream.write(elevation.password + '\n');
  }
  function ready(data: string) {
    reply = (reply + data).slice(-marker.length);
    if (reply !== marker) return;
    clearTimeout(timer);
    stream.stderr.off('data', authenticate);
    stream.off('data', ready);
    complete(sent);
  }
  stream.stderr.on('data', authenticate);
  stream.on('data', ready);
}

function authError(elevation?: Elevation) {
  return !elevation ? 'sudo' : elevation.method === 'sudo' ? 'sudoAuth' : 'rootAuth';
}

export async function asRoot(client: Client, signal: AbortSignal, input: string, elevation?: Elevation) {
  let authenticated = false;
  const result = await execute(client, command(elevation), signal, (stream) => {
    handshake(stream, elevation, (sent) => {
      authenticated = sent;
      stream.end(input);
    });
  });
  const start = result.stdout.indexOf(marker);
  check(start >= 0, authError(elevation));
  return { ...result, stdout: result.stdout.slice(start + marker.length), authenticated };
}

// Open every component without following symlinks, including parent directories.
export function fileReader(file: string) {
  check(typeof file === 'string' && file.startsWith('/') && !file.split('/').includes('..'));
  return `import os, stat, sys
from pathlib import Path
path = Path(${JSON.stringify(file)})
fd = os.open("/", os.O_RDONLY | os.O_DIRECTORY)
for part in path.parts[1:-1]:
    child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
    os.close(fd)
    fd = child
with os.fdopen(os.open(path.name, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=fd), "rb") as f:
    if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
        sys.exit(1)
    data = f.read(262145)
    if len(data) > 262144:
        sys.exit(2)
    data.decode("utf-8")
    sys.stdout.buffer.write(data)
`;
}

export class RelayUnavailable extends ServerError {
  constructor(readonly state: 'inactive' | 'missing') {
    super('service');
  }
}

export function relay(client: Client, access: DshAccess, signal: AbortSignal) {
  const { user, elevation } = access;
  check(user === 'root' || user === 'dsh-web', 'access');
  signal.throwIfAborted();
  return new Promise<ClientChannel>((resolve, reject) => {
    client.exec(command(elevation, true), (err, channel) => {
      if (err) return reject(new ServerError('sshForward'));
      const close = () => {
        channel.resume();
        channel.close();
      };
      if (signal.aborted) {
        close();
        return reject(new ServerError('access'));
      }
      signal.addEventListener('abort', close, { once: true });
      let ready = false;
      const fail = () => reject(new ServerError(ready ? 'service' : 'sshOffline'));
      channel.on('error', fail);
      channel.stderr.on('error', fail);
      channel.once('close', (code: number | null) => {
        signal.removeEventListener('abort', close);
        if (!ready && typeof code === 'number') reject(new ServerError(authError(elevation)));
        else fail();
      });
      handshake(channel, elevation, (sent) => {
        ready = true;
        if (!sent) delete access.elevation;
        const script = installer + '\nrelay("' + user + '")';
        const timer = setTimeout(close, 3000);
        const reply = readFrame(channel, 128).finally(() => clearTimeout(timer));
        channel.write('exec(' + JSON.stringify(script) + ')\n');
        void reply.then(
          ({ state }) => {
            if (state === 'ready') {
              channel.resume();
              resolve(channel);
            } else {
              reject(
                state === 'missing' || state === 'inactive' ? new RelayUnavailable(state) : new ServerError('access'),
              );
              close();
            }
          },
          (error) => {
            close();
            reject(error);
          },
        );
      });
    });
  });
}
