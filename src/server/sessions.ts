import type { Socket } from 'node:net';
import { deadlines, type RemoteCommand, type Session, type Workspace } from '../shared';
import { allowedParts, composer, selection } from './composer';
import type { Sessions, WorkspaceEntry } from './context';
import { check } from './errors';
import { invoke } from './connection/gateway';
import { readSession } from './history';
import { changePlugin, listPlugins } from './plugins';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function validId(id: unknown) {
  return typeof id === 'string' && id.length > 0 && id.length <= 256;
}

async function catalog({ workspaceRegistry, sessionController }: Sessions, signal: AbortSignal): Promise<Workspace[]> {
  const { items } = await sessionController.list({}, signal);
  const archived = new Set(workspaceRegistry.archivedSessionIds);
  const sessions = new Map<string, Session>();
  for (const item of items) {
    const { sessionId, running, updatedAt } = item;
    if (item.parentSessionId || (item.blank && !running) || archived.has(sessionId)) continue;
    const title = item.projections?.values.title;
    sessions.set(sessionId, { id: sessionId, title: typeof title === 'string' ? title : '', updatedAt, running });
  }
  return workspaceRegistry.list().map(({ id, title, sessionIds }) => ({
    id,
    title,
    sessions: sessionIds.flatMap((id) => sessions.get(id) ?? []).sort((a, b) => b.updatedAt - a.updatedAt),
  }));
}

export function createSessionHandler(host: Sessions) {
  const { workspaceRegistry, sessionController } = host;
  const sending = new Set<string>();

  async function sessionForRequest(workspace: WorkspaceEntry, requestId: string) {
    // DSH deduplicates prompts within a session. Retries must use the same session ID.
    check(!workspaceRegistry.archivedSessionIds.includes(requestId), 'missing');
    if (workspace.sessionIds.includes(requestId)) return requestId;
    check(!workspaceRegistry.list().some((item) => item.sessionIds.includes(requestId)), 'invalid');
    const session = await sessionController.create({ workspaceId: workspace.id, sessionId: requestId });
    return session.sessionId;
  }

  return async (command: RemoteCommand, socket: Socket) => {
    const signal = AbortSignal.timeout(deadlines.remoteWork);
    check(command && typeof command === 'object');
    if (command.action === 'plugins' || command.action === 'pluginChange') {
      const manager = host.get('pluginManager');
      check(manager, 'unavailable');
      if (command.action === 'plugins') return listPlugins(manager);
      socket.setTimeout(deadlines.pluginSocket);
      return changePlugin(manager, command.change);
    }
    if (command.action === 'catalog') return catalog(host, signal);
    if (command.action === 'directory') {
      check(command.path === undefined || typeof command.path === 'string');
      if (host.directoryPicker.capability().kind !== 'browse') return null;
      return host.directoryPickerController.list(command.path, signal);
    }
    if (command.action === 'mkdir') {
      check(typeof command.path === 'string' && typeof command.name === 'string');
      return host.directoryPickerController.createDirectory(command.path, command.name);
    }
    if (command.action === 'workspace') {
      check(typeof command.path === 'string' && command.path.length > 0);
      const { workspace } = await host.workspaceController.create({ path: command.path });
      return { id: workspace.workspaceId, title: workspace.title };
    }
    check(validId(command.workspaceId));
    const workspace = workspaceRegistry.list().find((item) => item.id === command.workspaceId);
    check(workspace, 'missing');
    let id = command.sessionId;
    if (command.action === 'open' && command.create === true) {
      check(typeof id === 'string' && uuid.test(id));
      id = await sessionForRequest(workspace, id);
    } else if (id !== undefined) {
      check(
        validId(id) && workspace.sessionIds.includes(id) && !workspaceRegistry.archivedSessionIds.includes(id),
        'missing',
      );
    }
    if (command.action === 'send') {
      const { requestId, mode = 'queue' } = command;
      check(mode === 'queue' || mode === 'steer');
      const content = allowedParts(command.content);
      check(content.some((p) => p.type === 'file' || p.text?.trim()));
      check(typeof requestId === 'string' && uuid.test(requestId));
      check(!sending.has(requestId), 'busy');
      sending.add(requestId);
      try {
        const sessionId = id ?? (await sessionForRequest(workspace, requestId));
        await sessionController.prompt({ sessionId, requestId, mode, content }, signal);
        return { sessionId };
      } finally {
        sending.delete(requestId);
      }
    }
    check(id, 'missing');
    if (command.action === 'rpc') return invoke(host, command, signal);
    if (command.action === 'image' || command.action === 'read') {
      const history = await readSession(sessionController, id, signal, command.beforeSeq);
      if (command.action === 'read') {
        if (command.controls) history.selection = await selection(host, id, signal);
        return history;
      }
      const { events } = history;
      const attachment = events
        .flatMap((e) => e.data.content ?? [])
        .find((p) => p.type === 'image' && p.attachment?.attachmentId === command.attachmentId)?.attachment;
      check(attachment, 'missing');
      return sessionController.attachment({ sessionId: id, attachment });
    }
    if (command.action === 'cancel') {
      await sessionController.cancel({ sessionId: id });
      return { sessionId: id };
    }
    check(['model', 'permission', 'open', 'upload', 'command'].includes(command.action));
    return composer(host, command, id, signal, socket);
  };
}
