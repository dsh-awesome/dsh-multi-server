import { apiPath, name, type Command } from '../shared';
import { maxRequest } from './connection/protocol';
import type { HostContext } from './context';
import { check, errorCode, ServerError } from './errors';
import { createManager, type Manager } from './manager';
import { registerTools } from './tools';

export { name };
export const inject = [
  'connection',
  'webServer',
  'credentials',
  'profileContext',
  'workspaceRegistry',
  'sessionController',
  'tools',
];

function run(manager: Manager, command: Command) {
  switch (command?.action) {
    case 'list':
      return manager.list();
    case 'connect':
      return manager.connect(command.address, command.key);
    case 'remove':
      return manager.remove(command.id);
    case 'retry':
      return manager.retry(command.id);
    case 'remote':
      return manager.remote(command.id, command.command);
    case 'sshFingerprint':
      return manager.ssh.fingerprint(command.address);
    case 'sshConnect':
      return manager.ssh.connect(command.address, command.fingerprint, command.login);
    case 'sshTest':
      return manager.ssh.test(command.id);
    case 'sshRemove':
      return manager.ssh.remove(command.id);
    case 'key':
      return manager.key();
    case 'rotate':
    case 'disable':
      return manager.changeKey(command.action === 'rotate');
    default:
      throw new ServerError('invalid');
  }
}

export async function apply(ctx: HostContext) {
  const manager = await createManager(ctx);
  ctx.effect(() => () => manager.close());
  registerTools(ctx, manager);
  ctx.connection.fetch.register({
    path: apiPath,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const headers = { 'Cache-Control': 'no-store' };
      if (
        request.method !== 'POST' ||
        request.headers.get('x-dsh-multi-server') !== '1' ||
        request.headers.get('content-type')?.split(';')[0] !== 'application/json'
      ) {
        return new Response(null, { status: 415 });
      }
      try {
        const body = await request.text();
        check(Buffer.byteLength(body) <= maxRequest, 'limit');
        const command = JSON.parse(body) as Command;
        const value = await run(manager, command);
        return Response.json(value, { headers });
      } catch (error) {
        const code = error instanceof SyntaxError ? 'invalid' : errorCode(error);
        return Response.json({ error: code }, { status: 400, headers });
      }
    },
  });
}
