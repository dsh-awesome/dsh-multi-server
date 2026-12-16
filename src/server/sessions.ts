import { messageLimit, type Conversation, type RemoteCommand, type Session, type Workspace } from '../shared';
import type { Sessions, WorkspaceEntry } from './context';
import { check, ServerError } from './errors';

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

async function readSession(
  controller: Sessions['sessionController'],
  sessionId: string,
  signal: AbortSignal,
): Promise<Conversation> {
  const [state, page] = await Promise.all([
    controller.state({ sessionId }, signal),
    controller.events({ address: { kind: 'session', sessionId }, maxMessages: 40 }, signal),
  ]);
  const events = page.records.map((record) => record.event).sort((a, b) => b.seq - a.seq);
  const messages: Conversation['messages'] = [];
  let remaining = 120000;
  let hasMore = page.hasMore;
  // Exclude tool calls, system prompts, reasoning and injected context.
  for (const { type, data } of events) {
    const user = type === 'user/message' && data.source?.kind === 'user';
    if (!user && type !== 'assistant/message') continue;
    const content = user ? data.content : data.message?.content;
    const text = content
      ?.filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n');
    if (!text) continue;
    if (remaining <= 0) {
      hasMore = true;
      break;
    }
    if (text.length > remaining) hasMore = true;
    messages.unshift({ role: user ? 'user' : 'assistant', text: text.slice(-remaining) });
    remaining -= text.length;
  }
  const reason = events.find((event) => event.type === 'turn/end')?.data.reason;
  const kind = typeof reason === 'string' ? reason : reason?.kind;
  let status: Conversation['status'] = 'idle';
  if (state.pendingInput.length) status = 'attention';
  else if (state.running || state.queue?.length) status = 'running';
  else if (kind === 'error' || kind === 'blocked') status = 'failed';
  else if (kind === 'aborted') status = 'cancelled';
  return { status, messages, hasMore };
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

  return async (command: RemoteCommand) => {
    const signal = AbortSignal.timeout(18000);
    check(command && typeof command === 'object');
    if (command.action === 'catalog') return catalog(host, signal);
    check(validId(command.workspaceId));
    const workspace = workspaceRegistry.list().find((item) => item.id === command.workspaceId);
    check(workspace, 'missing');
    const id = command.sessionId;
    if (id !== undefined) {
      check(
        validId(id) && workspace.sessionIds.includes(id) && !workspaceRegistry.archivedSessionIds.includes(id),
        'missing',
      );
    }
    if (command.action === 'send') {
      const { text, requestId } = command;
      check(typeof text === 'string' && text.trim() && text.length <= messageLimit);
      check(typeof requestId === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId));
      check(!sending.has(requestId), 'busy');
      sending.add(requestId);
      try {
        const sessionId = id ?? (await sessionForRequest(workspace, requestId));
        await sessionController.prompt(
          { sessionId, requestId, mode: 'queue', content: [{ type: 'text', text: text.trim() }] },
          signal,
        );
        return { sessionId };
      } finally {
        sending.delete(requestId);
      }
    }
    check(id, 'missing');
    if (command.action === 'read') return readSession(sessionController, id, signal);
    if (command.action === 'cancel') {
      await sessionController.cancel({ sessionId: id });
      return { sessionId: id };
    }
    throw new ServerError('invalid');
  };
}
