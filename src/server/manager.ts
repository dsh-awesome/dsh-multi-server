import { randomUUID } from 'node:crypto';

import type { BridgeCall, Dashboard, InspectOptions, Maintenance, RemoteCommand, SshLogin } from '../shared';
import { openSettings } from './config/settings';
import { checkLogin, isFingerprint, sshAddress } from './config/ssh';
import { Device } from './connection/device';
import { serveStream } from './connection/gateway';
import { listen } from './connection/listener';
import { hostKey } from './connection/ssh';
import type { HostContext } from './context';
import { check } from './errors';
import { createSessionHandler } from './sessions';

export function validCommand(command: unknown): command is string {
  return (
    typeof command === 'string' &&
    !!command.trim() &&
    command.length <= 4096 &&
    !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(command)
  );
}

export async function createManager(ctx: HostContext) {
  const directory = ctx.profileContext.dir;
  const settings = await openSettings(ctx.credentials, directory);
  const localId = settings.current.id;
  const stop = await listen(
    directory,
    localId,
    () => !!ctx.get('pluginManager'),
    (command, socket) => serveStream(ctx, command, socket),
    createSessionHandler(ctx),
  );
  const lifetime = new AbortController();
  const devices = new Map(settings.current.servers.map((server) => [server.id, new Device(server, localId)]));
  const connecting = new Set<Device>();
  for (const device of devices.values()) device.monitor();

  function get(id: string) {
    const device = devices.get(id);
    check(device, 'missing');
    return device;
  }

  function verify(address: string, fingerprint: string) {
    const target = address.split('@')[1];
    for (const server of settings.current.servers) {
      if (server.address.split('@')[1] === target) check(server.fingerprint === fingerprint, 'sshHostKey');
    }
  }

  function remove(id: string) {
    devices.get(id)?.close();
    devices.delete(id);
  }

  return {
    list(): Dashboard {
      return {
        servers: settings.current.servers.map(({ id, address, fingerprint }) => ({ id, address, fingerprint })),
      };
    },
    async fingerprint(input: string) {
      const { address } = sshAddress(input);
      const fingerprint = await hostKey(address, lifetime.signal);
      verify(address, fingerprint);
      return { fingerprint };
    },
    async connect(input: string, fingerprint: string, login: SshLogin) {
      const { address } = sshAddress(input);
      check(isFingerprint(fingerprint), 'sshHostKey');
      verify(address, fingerprint);
      checkLogin(login);
      const id = 'ssh-' + randomUUID();
      const { password, privateKey } = login;
      const server = { id, address, fingerprint, login: privateKey ? { password, privateKey } : { password } };
      const device = new Device(server, localId);
      connecting.add(device);
      try {
        await device.verify();
        let replaced: string | undefined;
        await settings.save((servers) => {
          check(!lifetime.signal.aborted, 'offline');
          verify(address, fingerprint);
          replaced = servers.find((item) => item.address === address)?.id;
          return [...servers.filter((item) => item.address !== address), server];
        });
        check(!lifetime.signal.aborted, 'offline');
        if (replaced) remove(replaced);
        devices.set(id, device);
        device.monitor();
        return { id };
      } catch (error) {
        device.close();
        throw error;
      } finally {
        connecting.delete(device);
      }
    },
    async remove(id: string) {
      get(id);
      await settings.save((servers) => servers.filter((item) => item.id !== id));
      remove(id);
      return { id };
    },
    stream: (id: string, command: BridgeCall, socket: import('ws').WebSocket) => get(id).stream(command, socket),
    inspect: (id: string, options?: InspectOptions) => get(id).inspect(options),
    manage: (id: string, intent: Maintenance) => get(id).manage(intent),
    dshConfig: (id: string) => get(id).dshConfig(),
    remote: <C extends RemoteCommand>(id: string, command: C, data?: AsyncIterable<Uint8Array>) =>
      get(id).remote(command, data),
    exec(id: string, command: string, signal: AbortSignal, input = '') {
      check(validCommand(command));
      check(typeof input === 'string' && Buffer.byteLength(input) <= 65536, 'limit');
      return get(id).exec(command, signal, input);
    },
    close() {
      lifetime.abort();
      stop?.();
      for (const device of [...devices.values(), ...connecting]) device.close();
      devices.clear();
    },
  };
}

export type Manager = Awaited<ReturnType<typeof createManager>>;
