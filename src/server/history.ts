import type { ChatEvent, ContentPart, Conversation } from '../shared';
import { commands } from './composer';
import { maxPayload } from './connection/protocol';
import { check } from './errors';
import type { Sessions } from './context';

function reasoningText(text: string) {
  if ('<signature>'.startsWith(text)) return '';
  if (!text.startsWith('<signature>')) return text;
  const end = text.indexOf('</signature>');
  return end < 0 ? '' : text.slice(end + '</signature>'.length).trimStart();
}

function visibleContent(parts: ContentPart[] = [], assistant = false) {
  const content: ContentPart[] = [];
  for (const part of parts) {
    if (part.type === 'text' && part.text) content.push({ type: 'text', text: part.text });
    if (!assistant && (part.type === 'image' || part.type === 'file') && part.attachment)
      content.push({ type: part.type, attachment: part.attachment });
    if (assistant && part.type === 'reasoning' && part.text) {
      const text = reasoningText(part.text);
      if (text) content.push({ type: 'reasoning', text });
    }
    if (assistant && part.type === 'tool-call') {
      content.push({ type: 'tool-call', id: part.id, name: part.name, arguments: '' });
    }
  }
  return content;
}

function turnReason({ kind, reason, error }: NonNullable<ChatEvent['data']['reason']>) {
  if (kind === 'aborted') return { kind, reason: { kind: reason?.kind ?? 'legacy' } };
  if (kind === 'error')
    return { kind, error: { code: error?.code ?? 'UNKNOWN', message: error?.message?.slice(0, 1024) ?? '' } };
  return { kind };
}

// Send only the fields DSH displays. Tool arguments, output and injected context stay on the server.
function displayData({ type, data }: ChatEvent): ChatEvent['data'] | undefined {
  const { turn, step, message, source } = data;
  switch (type) {
    case 'command/run':
      return { commandId: data.commandId, name: data.name, args: data.args, source: { kind: 'user' } };
    case 'command/done':
      return { commandId: data.commandId, kind: data.kind, text: data.text?.slice(0, 4096) };
    case 'turn/start':
    case 'step/start':
    case 'step/end':
      return { turn, step };
    case 'turn/end':
      if (data.reason) return { turn, reason: turnReason(data.reason) };
      break;
    case 'user/message':
      if (source?.kind !== 'user') return;
      return {
        role: 'user',
        id: data.id,
        source: { kind: 'user', rpcId: source.rpcId },
        content: visibleContent(data.content),
      };
    case 'assistant/message': {
      if (!message) return;
      const { kind, provider = '', model = '' } = message.source ?? {};
      const usage =
        data.usage && Object.fromEntries(Object.entries(data.usage).filter(([, value]) => Number.isFinite(value)));
      return {
        turn,
        step,
        stream: [],
        usage,
        message: {
          id: message.id,
          role: 'assistant',
          source: { kind, provider, model },
          content: visibleContent(message.content, true),
        },
      };
    }
    case 'tool/call':
      return { turn, step, callId: data.callId, name: data.name, arguments: '' };
    case 'tool/result':
      if (!message) return;
      return {
        turn,
        step,
        message: {
          id: message.id,
          role: 'tool',
          toolCallId: message.toolCallId,
          source: { kind: message.source?.kind, callId: message.source?.callId },
          isError: message.isError,
          content: [],
        },
      };
  }
}

function displayPage(page: { records: { event: ChatEvent }[]; hasMore: boolean }) {
  const visibleCommands = new Set(
    page.records
      .filter(
        ({ event: e }) =>
          e.type === 'command/run' && e.data.source?.kind === 'user' && e.data.name && commands.has(e.data.name),
      )
      .map(({ event: e }) => e.data.commandId),
  );
  const events: ChatEvent[] = [];
  // Keep whole events so the next page can resume at an exclusive sequence number.
  let remaining = maxPayload('read') - 16384;
  let hasMore = page.hasMore;
  for (const { event } of page.records.sort((a, b) => b.event.seq - a.event.seq)) {
    if (event.type.startsWith('command/') && !visibleCommands.has(event.data.commandId)) continue;
    const data = displayData(event);
    if (!data) continue;
    const { seq, time, type, surfaceOp } = event;
    const entry = { seq, time, type, surfaceOp, data };
    remaining -= Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (remaining < 0) {
      check(events.length, 'limit');
      hasMore = true;
      break;
    }
    events.push(entry);
  }
  return { events, hasMore };
}

async function readPage(
  controller: Sessions['sessionController'],
  sessionId: string,
  signal: AbortSignal,
  beforeSeq?: number,
) {
  const address = { kind: 'session' as const, sessionId };
  const turnWindow = { minMessages: 50, minTurns: 2 };
  while (true) {
    const page = await controller.events({ address, beforeSeq, maxMessages: 500, turnWindow }, signal);
    const visible = displayPage(page);
    if (visible.events.length || !visible.hasMore) return visible;
    // Skip pages made entirely of hidden context.
    const first = page.records.at(-1)?.event.seq;
    check(first !== undefined && first > 0 && (beforeSeq === undefined || first < beforeSeq));
    beforeSeq = first;
  }
}

export async function readSession(
  controller: Sessions['sessionController'],
  sessionId: string,
  signal: AbortSignal,
  beforeSeq?: number,
): Promise<Conversation> {
  check(beforeSeq === undefined || (Number.isSafeInteger(beforeSeq) && beforeSeq > 0));
  const [state, { events, hasMore }] = await Promise.all([
    controller.state({ sessionId }, signal),
    readPage(controller, sessionId, signal, beforeSeq),
  ]);
  const kind = events.find((event) => event.type === 'turn/end')?.data.reason?.kind;
  let status: Conversation['status'] = 'idle';
  if (state.pendingInput.length) status = 'attention';
  else if (state.running || state.queue?.length) status = 'running';
  else if (kind === 'error' || kind === 'blocked') status = 'failed';
  else if (kind === 'aborted') status = 'cancelled';
  return { status, events: events.reverse(), hasMore };
}
