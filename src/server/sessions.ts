import type { Socket } from 'node:net';
import {
  deadlines,
  signingIn,
  type Account,
  type AccountClient,
  type RemoteCommand,
  type Session,
  type Workspace,
} from '../shared';
import { allowedParts, composer, selection } from './composer';
import type { Sessions, WorkspaceEntry } from './context';
import { check } from './errors';
import { invoke, settings } from './connection/gateway';
import { readSession } from './history';
import { changePlugin, listPlugins } from './plugins';
import { changeWorkspace } from './workspaces';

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

// Platform requests carry the client's language and time zone, and the DSH version.
async function clientOf(host: Sessions, { locale, timezoneOffsetSeconds }: Partial<AccountClient>) {
  check(typeof locale === 'string' && locale.length <= 35 && Number.isSafeInteger(timezoneOffsetSeconds));
  // DSH packages share one version. The plugin manager lists bundles only, and every profile has dsh-base.
  const bundles = await host.get('pluginManager')?.listBundles();
  const version = bundles?.find((b) => b.name === '@deepseek-ai/dsh-base')?.version;
  check(version, 'signIn');
  return { version, locale, timezoneOffsetSeconds: timezoneOffsetSeconds! };
}

async function account(host: Sessions, command: Extract<RemoteCommand, { action: 'account' }>): Promise<Account> {
  const service = host.get('deepseekAccount');
  check(service, 'signIn');
  let view = await service.getState();
  if ('change' in command) {
    const client = await clientOf(host, command.client ?? {});
    if (command.change === 'signIn') view = await service.startSignIn(client, String(command.origin), 'web');
    else if (command.change === 'signOut') view = await service.signOut(client);
    else if (view.attempt) view = await service.cancelSignIn(view.attempt.id);
  }
  const { attempt } = view;
  const web = host.webServer;
  // A wildcard bind is reachable on loopback from the SSH server.
  const address = web?.host === '0.0.0.0' ? '127.0.0.1' : web?.host === '::' ? '::1' : web?.host;
  const result: Account = {
    signedIn: view.status === 'credential-stored',
    attempt: attempt ? { phase: attempt.phase, authorizeUrl: attempt.authorizeUrl } : undefined,
    callback: web?.protocol === 'http:' && address && web.port ? { host: address, port: web.port } : undefined,
  };
  if (!result.signedIn || signingIn(result) || 'change' in command || !command.client) return result;
  const client = await clientOf(host, command.client);
  const [profile, balance] = await Promise.all([service.getProfile(client), service.getBalance(client)]);
  if (profile?.status === 'ready' && profile.value.contact) result.contact = profile.value.contact;
  if (balance?.status === 'ready') result.balance = { wallets: balance.value, bonus: balance.bonusWallets ?? [] };
  result.links = { usage: view.links.usageUrl, topUp: view.links.topUpUrl };
  return result;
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
    if (command.action === 'account') return account(host, command);
    if (command.action === 'settings') return settings(host, command, signal);
    if (command.action === 'catalog') return catalog(host, signal);
    if (command.action === 'workspaceList') {
      return workspaceRegistry.list().map(({ id, title, path }) => ({ id, title, path }));
    }
    if (command.action === 'workspaceChange') return changeWorkspace(host, command.change);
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
