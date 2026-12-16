import { randomUUID } from 'node:crypto';

import type { SshLogin } from '../shared';
import type { openSettings } from './config/settings';
import { checkLogin, isFingerprint, sshAddress } from './config/ssh';
import { ssh } from './connection/ssh';
import { check } from './errors';

export function validCommand(command: unknown): command is string {
  return (
    typeof command === 'string' &&
    !!command.trim() &&
    command.length <= 4096 &&
    !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(command)
  );
}

export function createSshManager(
  settings: Awaited<ReturnType<typeof openSettings>>,
  serialize: <T>(work: () => Promise<T>) => Promise<T>,
) {
  const lifetime = new AbortController();
  const active = new Map<string, AbortController>();

  function revoke(id: string) {
    active.get(id)?.abort();
    active.delete(id);
  }

  function verify(address: string, fingerprint: string) {
    const target = address.split('@')[1];
    for (const item of settings.current.ssh) {
      if (item.address.split('@')[1] === target) check(item.fingerprint === fingerprint, 'sshHostKey');
    }
  }

  async function run(id: string, signal: AbortSignal, command?: string) {
    const server = settings.current.ssh.find((item) => item.id === id);
    check(server, 'missing');
    let controller = active.get(id);
    if (!controller) active.set(id, (controller = new AbortController()));
    const stop = AbortSignal.any([signal, lifetime.signal, controller.signal]);
    return ssh(server.address, stop, server, command);
  }

  return {
    list() {
      return settings.current.ssh.map(({ id, address, fingerprint }) => ({ id, address, fingerprint }));
    },
    async fingerprint(input: string) {
      const { address } = sshAddress(input);
      const result = await ssh(address, lifetime.signal);
      check('fingerprint' in result);
      verify(address, result.fingerprint);
      return result;
    },
    async connect(input: string, fingerprint: string, login: SshLogin) {
      const { address } = sshAddress(input);
      check(isFingerprint(fingerprint), 'sshHostKey');
      checkLogin(login);
      verify(address, fingerprint);
      const credentials = login.privateKey
        ? { password: login.password, privateKey: login.privateKey }
        : { password: login.password };
      await ssh(address, lifetime.signal, { fingerprint, login: credentials });
      return serialize(async () => {
        verify(address, fingerprint);
        const previous = settings.current.ssh.find((item) => item.address === address);
        const id = 'ssh-' + randomUUID();
        await settings.save((data) => ({
          ...data,
          ssh: [
            ...data.ssh.filter((item) => item.address !== address),
            { id, address, fingerprint, login: credentials },
          ],
        }));
        if (previous) revoke(previous.id);
        return { id };
      });
    },
    test(id: string) {
      return run(id, lifetime.signal);
    },
    exec(id: string, command: string, signal: AbortSignal) {
      check(validCommand(command));
      return run(id, signal, command);
    },
    remove(id: string) {
      return serialize(async () => {
        check(
          settings.current.ssh.some((item) => item.id === id),
          'missing',
        );
        await settings.save((data) => ({ ...data, ssh: data.ssh.filter((item) => item.id !== id) }));
        revoke(id);
        return { id };
      });
    },
    close() {
      lifetime.abort();
      active.clear();
    },
  };
}
