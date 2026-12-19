import { createHash, randomUUID } from 'node:crypto';

import { name, type Elevation, type InstallOptions, type Server, type SshLogin } from '../../shared';
import type { Credentials } from '../context';
import { check, ServerError } from '../errors';
import { checkLogin, isFingerprint, sshAddress } from './ssh';

export interface DshAccess {
  user: InstallOptions['user'];
  elevation?: Elevation;
}

export interface SavedServer extends Server {
  access?: DshAccess;
  login: SshLogin;
}

interface Settings {
  id: string;
  servers: SavedServer[];
}

function usable(server: SavedServer) {
  try {
    checkLogin(server.login);
    return (
      typeof server.id === 'string' &&
      isFingerprint(server.fingerprint) &&
      sshAddress(server.address).address === server.address
    );
  } catch {
    return false;
  }
}

function decode(value: unknown): Settings {
  const data = value as Settings;
  check(data && typeof data.id === 'string' && Array.isArray(data.servers), 'storage');
  // Drop an unusable entry instead of losing every other saved server.
  return { id: data.id, servers: data.servers.filter(usable) };
}

export async function openSettings(credentials: Credentials, directory: string) {
  const record = name + '/ssh-' + createHash('sha256').update(directory).digest('hex').slice(0, 24);
  let current: Settings | undefined;
  // The host serializes writers of a record, so each change sees the previous one.
  async function update(change?: (servers: SavedServer[]) => SavedServer[]) {
    let next: Settings | undefined;
    try {
      await credentials.modifyRecord(record, async (previous) => {
        const data = previous ? decode(previous.payload) : { id: randomUUID(), servers: [] };
        next = change ? { ...data, servers: change(data.servers) } : data;
        return previous && !change ? undefined : { kind: 'grant', payload: next };
      });
    } catch (error) {
      if (error instanceof ServerError) throw error;
      throw new ServerError('storage');
    }
    current = next;
  }
  await update();
  return {
    get current() {
      return current!;
    },
    save: update,
  };
}
