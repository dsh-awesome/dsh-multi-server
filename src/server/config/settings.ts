import { createHash, randomUUID } from 'node:crypto';

import { name, type Server, type SshLogin } from '../../shared';
import type { Credentials } from '../context';
import { check, ServerError } from '../errors';
import { checkLogin, isFingerprint, sshAddress } from './ssh';

export interface SavedServer extends Server {
  login: SshLogin;
}

interface Settings {
  id: string;
  servers: SavedServer[];
}

function decode(value: unknown): Settings {
  const data = value as Settings;
  check(data && typeof data.id === 'string' && Array.isArray(data.servers), 'storage');
  for (const server of data.servers) {
    check(server && typeof server.id === 'string' && isFingerprint(server.fingerprint), 'storage');
    check(sshAddress(server.address).address === server.address, 'storage');
    checkLogin(server.login);
  }
  return data;
}

export async function openSettings(credentials: Credentials, directory: string) {
  const record = name + '/ssh-' + createHash('sha256').update(directory).digest('hex').slice(0, 24);
  async function update(change?: (servers: SavedServer[]) => SavedServer[]) {
    try {
      const grant = await credentials.modifyRecord(record, async (previous) => {
        const data = previous ? decode(previous.payload) : { id: randomUUID(), servers: [] };
        if (previous && !change) return undefined;
        return { kind: 'grant', payload: change ? { ...data, servers: change(data.servers) } : data };
      });
      return decode(grant.payload);
    } catch (error) {
      if (error instanceof ServerError) throw error;
      throw new ServerError('storage');
    }
  }
  let current = await update();
  let writes = Promise.resolve();
  return {
    get current() {
      return current;
    },
    save(change: (servers: SavedServer[]) => SavedServer[]) {
      const done = writes.then(async () => {
        current = await update(change);
      });
      writes = done.catch(() => {});
      return done;
    },
  };
}
