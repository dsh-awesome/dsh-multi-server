import { isIPv6 } from 'node:net';

import type { SshLogin } from '../../shared';
import { check } from '../errors';

export function sshAddress(value: string) {
  check(typeof value === 'string' && value.length <= 350, 'sshAddress');
  const match = /^(?:ssh:\/\/)?([a-zA-Z0-9_][\w.-]{0,63})@(\[[\da-fA-F:.]+\]|[a-zA-Z0-9][\w.-]*)(?::(\d{1,5}))?$/.exec(
    value.trim(),
  );
  check(match, 'sshAddress');
  const [, username, rawHost] = match;
  const port = Number(match[3] ?? 22);
  const host = rawHost.toLowerCase();
  const ipv6 = host.startsWith('[');
  const hostname = ipv6 ? host.slice(1, -1) : host;
  check(port > 0 && port <= 65535 && hostname.length <= 253, 'sshAddress');
  check(ipv6 ? isIPv6(hostname) : hostname.split('.').every((part) => part && part.length <= 63), 'sshAddress');
  return { address: username + '@' + host + ':' + port, username, host: hostname, port };
}

export function isFingerprint(value: unknown): value is string {
  return typeof value === 'string' && /^SHA256:[A-Za-z0-9+/]{43}$/.test(value);
}

export function checkLogin(login: SshLogin) {
  check(login && typeof login.password === 'string' && login.password.length <= 4096, 'sshAuth');
  if (login.privateKey !== undefined) {
    check(
      typeof login.privateKey === 'string' && login.privateKey.length > 0 && login.privateKey.length <= 65536,
      'sshKey',
    );
  }
}
