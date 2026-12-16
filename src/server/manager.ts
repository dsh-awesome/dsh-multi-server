import { hostname } from 'node:os';

import type { Dashboard, RemoteCommand } from '../shared';
import { isKey, newKey, openSettings, serverAddress } from './config/settings';
import { listen } from './connection/listener';
import { Peer } from './connection/peer';
import type { HostContext } from './context';
import { check } from './errors';
import { createSessionHandler } from './sessions';
import { createSshManager } from './ssh';

export async function createManager(ctx: HostContext) {
  const settings = await openSettings(ctx.credentials, ctx.profileContext.dir);
  const listener = listen(ctx.webServer, () => settings.current, createSessionHandler(ctx));
  const peers = new Map<string, Peer>();
  const connecting = new Set<Peer>();
  let closed = false;
  for (const server of settings.current.servers) {
    const peer = new Peer(server.address, server.key, settings.current.id, server.id);
    peers.set(server.id, peer);
    peer.start();
  }

  function list(): Dashboard {
    return {
      servers: settings.current.servers.map(({ id, name, address }) => ({
        id,
        name,
        address,
        status: peers.get(id)?.status ?? 'offline',
      })),
      ssh: ssh.list(),
      enabled: !!settings.current.key,
      hostname: hostname(),
    };
  }

  function get(id: string) {
    const peer = peers.get(id);
    check(peer, 'missing');
    return peer;
  }

  let writes = Promise.resolve();
  function serialize<T>(work: () => Promise<T>) {
    const done = writes.then(() => {
      check(!closed, 'offline');
      return work();
    });
    writes = done.then(
      () => {},
      () => {},
    );
    return done;
  }

  async function connect(input: string, secret: string) {
    const address = serverAddress(input);
    check(typeof secret === 'string', 'key');
    const key = secret.trim();
    check(isKey(key), 'key');
    const peer = new Peer(address, key, settings.current.id);
    connecting.add(peer);
    try {
      const server = await peer.connect();
      return await serialize(async () => {
        check(peer.status === 'online', 'offline');
        const saved = { ...server, address, key };
        const replaced = settings.current.servers.filter((item) => item.id === saved.id || item.address === address);
        await settings.save((data) => ({
          ...data,
          servers: [...data.servers.filter((item) => item.id !== saved.id && item.address !== address), saved],
        }));
        check(!closed, 'offline');
        for (const item of replaced) {
          peers.get(item.id)?.close();
          peers.delete(item.id);
        }
        peers.set(server.id, peer);
        return server;
      });
    } catch (error) {
      peer.close();
      throw error;
    } finally {
      connecting.delete(peer);
    }
  }

  const ssh = createSshManager(settings, serialize);

  return {
    list,
    connect,
    remove(id: string) {
      return serialize(async () => {
        const peer = get(id);
        await settings.save((data) => ({ ...data, servers: data.servers.filter((server) => server.id !== id) }));
        peers.delete(id);
        peer.close();
        return list();
      });
    },
    async retry(id: string) {
      await get(id).connect();
      return list();
    },
    async remote<C extends RemoteCommand>(id: string, command: C) {
      return get(id).call(command);
    },
    ssh,
    key() {
      check(settings.current.key, 'key');
      return { key: settings.current.key };
    },
    changeKey(enabled: boolean) {
      return serialize(async () => {
        await settings.save((data) => ({ ...data, key: enabled ? newKey() : null }));
        listener.revoke();
        return list();
      });
    },
    close() {
      closed = true;
      listener.close();
      ssh.close();
      for (const peer of [...peers.values(), ...connecting]) peer.close();
      peers.clear();
    },
  };
}

export type Manager = Awaited<ReturnType<typeof createManager>>;
