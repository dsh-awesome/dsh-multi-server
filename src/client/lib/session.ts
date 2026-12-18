import { ungroupedId } from '../../shared';
import type { Attachment, ChatEvent, Conversation, PromptPart, RemoteCommand, RemoteReply } from '../../shared';
import type { ClientContext } from '../context';
import { text } from '../locale';
import { bindComposer } from './composer';
import type { Navigation, Target } from './navigation';
import { errorCode, newRequestId, request } from './request';

interface Prompt {
  content: PromptPart[];
  requestId: string;
  mode: 'queue' | 'steer';
}

function entry(event: ChatEvent) {
  return { type: 'event' as const, event };
}

// Retain an isolated DSH conversation without opening a local session or adding it to the catalog.
function retain(sessions: ClientContext['sessions']) {
  const id = 'dsh-multi-server-' + newRequestId();
  const scope = sessions.retainAgentScope(id);
  try {
    // Hold the remote window open while DSH mounts and releases child views.
    scope.binding.session.openState = 'open';
    return sessions.retain(id, { source: 'dsh-multi-server', facets: { conversation: true } });
  } finally {
    scope.release();
  }
}

export async function connectSession(
  ctx: ClientContext,
  target: Target,
  navigation: Navigation,
  refresh: () => void,
  signal: AbortSignal,
) {
  const { id, workspaceId } = target;
  async function call<C extends RemoteCommand>(command: C): Promise<RemoteReply[C['action']]> {
    const value = await request<RemoteReply[C['action']]>(JSON.stringify({ action: 'remote', id, command }), signal);
    signal.throwIfAborted();
    return value;
  }
  const composer = await call({
    action: 'open',
    workspaceId,
    sessionId: target.sessionId,
    create: target.create && workspaceId !== ungroupedId,
  });
  const { sessionId } = composer;
  const address = { workspaceId, sessionId };
  const ref = retain(ctx.sessions);
  const { session } = ref.binding;
  const route = { id, ...address, signal };
  const upload = new URLSearchParams({ id, ...address });
  navigation.route(ref.binding.sessionId, route);
  async function result<T>(work: () => Promise<T>) {
    try {
      return { ok: true, value: await work() };
    } catch (e) {
      const code = errorCode(e);
      return { ok: false, error: { code, message: text.errors[code] } };
    }
  }
  function select(command: Extract<RemoteCommand, { action: 'model' | 'permission' }>) {
    return result(async () => {
      session.projections.seed(await call(command));
      return {};
    });
  }
  const unavailable = async () => ({ ok: false, error: { code: 'operation', message: text.errors.operation } });
  session.remote = {
    session: {
      prompt: ({ content, requestId, mode }: Prompt) =>
        result(async () => {
          await call({ action: 'send', ...address, requestId, mode, content });
          const selected = navigation.selected();
          if (selected?.create && selected.id === id && selected.sessionId === target.sessionId) {
            const first = content.find((p) => p.type === 'text');
            const title = first?.text.trim().split('\n')[0] || selected.title;
            navigation.open({ ...selected, sessionId, title });
          }
          refresh();
          navigation.refresh();
          return { accepted: true };
        }),
      cancel: () =>
        result(async () => {
          await call({ action: 'cancel', ...address });
          refresh();
          return {};
        }),
      attachment: ({ attachment }: { attachment: Attachment }) =>
        result(() => {
          const { attachmentId } = attachment;
          const source = session.eventSource
            .getSnapshot()
            .entries.find(({ event }) =>
              event.data.content?.some((part) => part.attachment?.attachmentId === attachmentId),
            );
          return call({ action: 'image', ...address, attachmentId, beforeSeq: source && source.event.seq + 1 });
        }),
      updateQueue: unavailable,
      rename: unavailable,
    },
    commands: {
      execute: (_: string, line: string) => {
        const prefix = '/permission ';
        return line.startsWith(prefix)
          ? select({ action: 'permission', ...address, preset: line.slice(prefix.length) })
          : unavailable();
      },
    },
  };
  session.handleBlank(false);
  session.installWindow([], false);
  session.projections.seed(composer.selection);
  let dispose;
  try {
    dispose = bindComposer(ctx, ref, composer, {
      signal,
      upload,
      model: (selection) => select({ action: 'model', ...address, selection }),
      async command(line, attachments) {
        try {
          const result = await call({ action: 'command', ...address, line, attachments });
          refresh();
          return result;
        } catch (e) {
          return { kind: 'error', text: text.errors[errorCode(e)] };
        }
      },
    });
  } catch (e) {
    ref.release();
    throw e;
  }
  let seq = -1;
  let status: Conversation['status'] | undefined;
  session.events = {
    async prepend({ beforeSeq }) {
      const { events, hasMore } = await call({ action: 'read', ...address, beforeSeq });
      session.acceptEventChange({ type: 'prepend', entries: events.map(entry), hasMore });
    },
    restart() {
      seq = -1;
      refresh();
    },
    bufferOlder() {},
    dispose() {},
  };
  return {
    ref,
    sessionId,
    setWorkspace(id: string) {
      address.workspaceId = id;
      route.workspaceId = id;
      upload.set('workspaceId', id);
    },
    update({ status: next, events, selection, hasMore }: Conversation) {
      if (selection) session.projections.seed(selection);
      session.handleRunning(next === 'running' || next === 'attention');
      // The sidebar shows running state and order, which change with the status, not with every event.
      if (status !== undefined && next !== status) navigation.refresh();
      status = next;
      const last = events.at(-1)?.seq ?? -1;
      if (last === seq) return;
      const overlap = events.findIndex((event) => event.seq === seq);
      if (overlap < 0) {
        session.installWindow(events.map(entry), hasMore);
      } else {
        for (const event of events.slice(overlap + 1))
          session.acceptEventChange({ type: 'append', entry: entry(event) });
      }
      seq = last;
    },
    close() {
      dispose();
      ref.release();
    },
  };
}
