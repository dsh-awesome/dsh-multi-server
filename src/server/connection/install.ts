import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import type { Client } from 'ssh2';
import {
  isErrorCode,
  validSettings,
  validVersion,
  type Elevation,
  type InstallOptions,
  type SetupIntent,
  type Snapshot,
} from '../../shared';
import { check, ServerError } from '../errors';
import { asRoot } from './elevation';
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

async function worker(client: Client, task: object, elevated: boolean, signal: AbortSignal, elevation?: Elevation) {
  const payload = deflateSync(JSON.stringify(task)).toString('base64');
  const input = installer + "\nmain(json.loads(zlib.decompress(base64.b64decode('" + payload + "'))))\n";
  const result =
    elevated && elevation !== undefined
      ? await asRoot(client, signal, input, elevation)
      : await execute(client, elevated ? privileged : 'python3 -I -B -', signal, input);
  check(result.exitCode !== 127, 'unsupported');
  const reply = result.stdout.trim();
  if (isErrorCode(reply)) throw new ServerError(reply);
  if (result.exitCode !== 0 && reply.startsWith('{')) {
    try {
      const parsed = JSON.parse(reply) as { error?: unknown; detail?: unknown };
      if (isErrorCode(parsed.error)) {
        const detail =
          typeof parsed.detail === 'string' && parsed.detail.trim() ? parsed.detail.trim().slice(0, 300) : undefined;
        throw new ServerError(parsed.error, detail);
      }
    } catch (error) {
      if (error instanceof ServerError) throw error;
    }
  }
  if (
    elevated &&
    !elevation &&
    !reply &&
    (result.exitCode === 126 || (result.exitCode === 1 && result.stderr.includes('sudo:')))
  )
    throw new ServerError('sudo');
  check(result.exitCode === 0 && !result.truncated, 'operation');
  return { reply, authenticated: 'authenticated' in result && result.authenticated === true };
}

export async function readConfig(client: Client, signal: AbortSignal, elevation?: Elevation) {
  const { reply, authenticated } = await worker(client, { kind: 'dshConfig' }, true, signal, elevation);
  try {
    const { user, domain, https, version } = JSON.parse(reply);
    check(validSettings({ user, domain, https }) && validVersion(version));
    const config: InstallOptions = { user, domain, https, version };
    return { config, authenticated };
  } catch {
    throw new ServerError('configRead');
  }
}

export async function install(
  client: Client,
  intent: SetupIntent,
  deployment: Snapshot['deployment'],
  signal: AbortSignal,
  elevation: Elevation | undefined,
  authorized: boolean,
) {
  const { kind } = intent;
  const task = {
    kind,
    deployment,
    files: ['installDsh', 'installBridge', 'updateBridge'].includes(kind) ? await bundle() : undefined,
  };
  const elevated = (kind !== 'installBridge' && kind !== 'updateBridge') || (deployment === 'oneclick' && authorized);
  check(elevated || elevation === undefined);
  if (kind === 'installDsh' || kind === 'configureDsh') {
    const { user, domain, https, version } = intent.options;
    Object.assign(task, { options: { user, domain, https, version } });
  }
  const { reply, authenticated } = await worker(client, task, elevated, signal, elevation);
  check(reply === 'ok', 'operation');
  return authenticated;
}
