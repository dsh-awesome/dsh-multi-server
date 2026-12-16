import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { name, type Server, type SshLogin, type SshServer } from '../../shared';
import { checkLogin, isFingerprint, sshAddress } from './ssh';
import type { Credentials } from '../context';
import { check, ServerError } from '../errors';

type SavedServer = Omit<Server, 'status'> & { key: string };

export interface Settings {
  id: string;
  key: string | null;
  servers: SavedServer[];
  ssh: (SshServer & { login: SshLogin })[];
}

export function newKey() {
  return randomBytes(32).toString('base64url');
}

export function isKey(key: unknown): key is string {
  return typeof key === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key);
}

export function serverAddress(value: string) {
  check(typeof value === 'string' && value.length <= 2048, 'address');
  const input = value.trim();
  check(input && !/[\\?#\s]/.test(input), 'address');
  const explicit = input.includes('://');
  let url: URL;
  try {
    url = new URL(explicit ? input : 'https://' + input);
  } catch {
    throw new ServerError('address');
  }
  check(!url.username && !url.password && ['http:', 'https:'].includes(url.protocol), 'address');
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  check(local || url.protocol === 'https:', 'secure');
  if (!explicit && local) url.protocol = 'http:';
  return url.href.replace(/\/+$/, '');
}

function decode(value: unknown) {
  const data = value as Settings;
  check(
    data && typeof data.id === 'string' && (data.key === null || isKey(data.key)) && Array.isArray(data.servers),
    'storage',
  );
  for (const item of data.servers) {
    check(
      item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        isKey(item.key) &&
        serverAddress(item.address) === item.address,
      'storage',
    );
  }
  const ssh = data.ssh ?? [];
  check(Array.isArray(ssh), 'storage');
  for (const item of ssh) {
    check(item && typeof item.id === 'string' && isFingerprint(item.fingerprint), 'storage');
    check(sshAddress(item.address).address === item.address, 'storage');
    checkLogin(item.login);
  }
  return { ...data, ssh };
}

// Keep secrets in DSH's credential store, separate for each profile.
export async function openSettings(credentials: Credentials, directory: string) {
  const record = name + '/profile-' + createHash('sha256').update(directory).digest('hex').slice(0, 24);
  async function update(change?: (current: Settings) => Settings) {
    try {
      const grant = await credentials.modifyRecord(record, async (previous) => {
        const current = previous ? decode(previous.payload) : { id: randomUUID(), key: newKey(), servers: [], ssh: [] };
        if (previous && !change) return undefined;
        return { kind: 'grant', payload: change ? change(current) : current };
      });
      return decode(grant.payload);
    } catch {
      throw new ServerError('storage');
    }
  }
  let current = await update();
  return {
    get current() {
      return current;
    },
    async save(change: (data: Settings) => Settings) {
      current = await update(change);
    },
  };
}
