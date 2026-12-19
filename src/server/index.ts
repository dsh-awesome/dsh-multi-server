import { apiPath, name, uploadPath, type Command } from '../shared';
import { registerStreams } from './connection/streams';
import { maxRequest } from './connection/protocol';
import type { HostContext } from './context';
import { check, errorCode, ServerError } from './errors';
import { createManager, type Manager } from './manager';
import { registerTools } from './tools';

export { name };
export const inject = [
  'connection',
  'webServer',
  'typertGateway',
  'directoryPicker',
  'directoryPickerController',
  'workspaceController',
  'credentials',
  'profileContext',
  'workspaceRegistry',
  'sessionController',
  'tools',
  'permissionPresets',
  'commands',
  'modelController',
  'fileUploads',
];

function run(manager: Manager, command: Command) {
  switch (command?.action) {
    case 'list':
      return manager.list();
    case 'inspect':
      return manager.inspect(command.id, command);
    case 'remove':
      return manager.remove(command.id);
    case 'manage':
      return manager.manage(command.id, command.intent, command.elevation);
    case 'dshConfig':
      return manager.dshConfig(command.id, command.elevation);
    case 'remote':
      check(command.command && !['pluginChange', 'workspaceList'].includes(command.command.action));
      if (command.command.action === 'workspaceChange')
        check(['rename', 'archive_all_sessions', 'remove'].includes(command.command.change?.action));
      return manager.remote(command.id, command.command);
    case 'sshFingerprint':
      return manager.fingerprint(command.address);
    case 'sshConnect':
      return manager.connect(command.address, command.fingerprint, command.login, command.note);
    case 'setNote':
      return manager.setNote(command.id, command.note);
    default:
      throw new ServerError('invalid');
  }
}

export async function apply(ctx: HostContext) {
  const manager = await createManager(ctx);
  ctx.effect(() => () => manager.close());
  // Server-side plugins run shell commands through this service; the browser route has no command action.
  ctx.provide('dshMultiServer', {
    list: () => manager.list().servers.map(({ id, address }) => ({ id, address })),
    exec: manager.exec,
  });
  registerTools(ctx, manager);
  if (ctx.webServer) registerStreams(ctx, manager);
  function route(upload: boolean) {
    const type = upload ? 'application/octet-stream' : 'application/json';
    ctx.connection.fetch.register({
      path: upload ? uploadPath : apiPath,
      methods: ['POST'],
      requestBody: upload ? 'streaming' : 'buffered',
      async fetch(request) {
        const headers = { 'Cache-Control': 'no-store' };
        if (request.headers.get('x-dsh-multi-server') !== '1') return new Response(null, { status: 403 });
        if (request.headers.get('content-type')?.split(';')[0] !== type) return new Response(null, { status: 415 });
        try {
          if (upload) {
            check(request.body);
            const params = new URL(request.url).searchParams;
            const get = (key: string) => params.get(key) ?? '';
            const size = Number(get('size'));
            check(
              Number.isSafeInteger(size) &&
                size >= 0 &&
                (!request.headers.has('content-length') || Number(request.headers.get('content-length')) === size),
            );
            const value = await manager.remote(
              get('id'),
              {
                action: 'upload',
                workspaceId: get('workspaceId'),
                sessionId: get('sessionId'),
                name: get('name'),
                mediaType: get('mediaType') || undefined,
                size,
              },
              request.body,
            );
            return Response.json(value, { headers });
          }
          const body = await request.text();
          check(Buffer.byteLength(body) <= maxRequest, 'limit');
          const value = await run(manager, JSON.parse(body) as Command);
          return Response.json(value, { headers });
        } catch (error) {
          const code = error instanceof SyntaxError ? 'invalid' : errorCode(error);
          return Response.json({ error: code }, { status: 400, headers });
        }
      },
    });
  }
  route(true);
  route(false);
}
