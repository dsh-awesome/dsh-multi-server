import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import type { Client } from 'ssh2';
import {
  isErrorCode,
  validRevision,
  validSettings,
  validVersion,
  type DshConfig,
  type SetupIntent,
  type Snapshot,
} from '../../shared';
import { check, ServerError } from '../errors';
import installer from './install.py';
import { execute } from './ssh';

// Send the installed build itself, so private and unpublished builds work too. Profiles and credentials stay local.
const files = [
  'package.json',
  'cordis.patch.yml',
  'icon.png',
  'locale/en.json',
  'locale/zh.json',
  'dist/client.js',
  'dist/index.js',
  'dist/THIRD-PARTY-NOTICES.txt',
];

async function bundle() {
  const entries = await Promise.all(
    files.map(async (name) => {
      const data = await readFile(new URL('../' + name, import.meta.url));
      return [name, data.toString('base64')];
    }),
  );
  return Object.fromEntries(entries);
}

const privileged =
  'if [ "$(id -u)" = 0 ]; then exec python3 -I -B -; elif command -v sudo >/dev/null; then exec sudo -n -- /usr/bin/python3 -I -B -; else exit 126; fi';

async function worker(client: Client, task: object, elevated: boolean, signal: AbortSignal) {
  const payload = deflateSync(JSON.stringify(task)).toString('base64');
  const input = installer + "\nmain(json.loads(zlib.decompress(base64.b64decode('" + payload + "'))))\n";
  const result = await execute(client, elevated ? privileged : 'python3 -I -B -', signal, input);
  check(result.exitCode !== 127, 'unsupported');
  const reply = result.stdout.trim();
  if (isErrorCode(reply)) throw new ServerError(reply);
  if (elevated && !reply && result.exitCode) throw new ServerError('sudo');
  check(result.exitCode === 0 && !result.truncated, 'operation');
  return reply;
}

export async function readConfig(client: Client, signal: AbortSignal): Promise<DshConfig> {
  const reply = await worker(client, { kind: 'dshConfig' }, true, signal);
  try {
    const { user, domain, https, version, revision } = JSON.parse(reply);
    check(validSettings({ user, domain, https }) && validVersion(version) && validRevision(revision));
    return { user, domain, https, version, revision };
  } catch {
    throw new ServerError('configRead');
  }
}

export async function install(
  client: Client,
  intent: SetupIntent,
  deployment: Snapshot['deployment'],
  signal: AbortSignal,
) {
  const { kind } = intent;
  const task = {
    kind,
    deployment,
    files: kind === 'startDsh' || kind === 'configureDsh' ? undefined : await bundle(),
  };
  // Bridge installs and updates run as the SSH account. startDsh only applies to oneclick, whose system unit needs root.
  const elevated = kind !== 'installBridge' && kind !== 'updateBridge';
  if (kind === 'installDsh' || kind === 'configureDsh') {
    const { user, domain, https, version } = intent.options;
    const revision = kind === 'configureDsh' ? intent.revision : undefined;
    Object.assign(task, { options: { user, domain, https, version }, revision });
  }
  check((await worker(client, task, elevated, signal)) === 'ok', 'operation');
}
