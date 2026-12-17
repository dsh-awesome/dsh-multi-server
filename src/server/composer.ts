import type { Socket } from 'node:net';
import { deadlines, messageLimit, type PromptPart, type RemoteCommand, type Selection } from '../shared';
import type { Sessions } from './context';
import { check } from './errors';

export const commands = new Set(['compact', 'goal', 'plan']);

export function allowedParts(parts: PromptPart[], attachments = false) {
  let length = 0;
  check(Array.isArray(parts) && parts.length <= 128);
  return parts.map((part) => {
    if (part?.type === 'file') {
      check(typeof part.receiptId === 'string' && part.receiptId.length > 0 && part.receiptId.length <= 256);
      return { type: part.type, receiptId: part.receiptId };
    }
    check(!attachments && part?.type === 'text' && typeof part.text === 'string');
    length += part.text.length;
    check(length <= messageLimit, 'limit');
    return { type: part.type, text: part.text };
  });
}

export async function selection(host: Sessions, sessionId: string, signal: AbortSignal): Promise<Selection> {
  const state = await host.sessionController.projections({ sessionId }, signal);
  check(state && Number.isSafeInteger(state.asOfSeq), 'missing');
  const { permissions, modelSelection, workingDirectory } = state.values;
  return { asOfSeq: state.asOfSeq, values: { permissions, modelSelection, workingDirectory } };
}

// The SSH channel carries one length-delimited file after its JSON header.
async function* bytes(socket: Socket, size: number) {
  check(Number.isSafeInteger(size) && size >= 0);
  if (size === 0) return;
  for await (const chunk of socket.iterator({ destroyOnReturn: false })) {
    size -= chunk.length;
    check(size >= 0);
    yield chunk;
    if (!size) return;
  }
  check(false, 'offline');
}

export async function composer(
  host: Sessions,
  command: Exclude<RemoteCommand, { action: 'read' | 'catalog' | 'cancel' | 'send' | 'image' }>,
  sessionId: string,
  signal: AbortSignal,
  socket: Socket,
) {
  const { sessionController, permissionPresets } = host;
  if (command.action === 'upload') {
    const { name, mediaType, size } = command;
    check(typeof name === 'string' && name.length <= 512 && !/[\\/\x00]/.test(name));
    const input = { sessionId, name, data: bytes(socket, size), signal: AbortSignal.timeout(deadlines.upload) };
    if (mediaType === undefined) return host.fileUploads.uploadStream(input);
    check(typeof mediaType === 'string' && mediaType.startsWith('image/'));
    return host.fileUploads.uploadImageStream({ ...input, mediaType });
  }
  const { agent } = await sessionController.resolveAgent(sessionId);
  check(agent, 'missing');
  switch (command.action) {
    case 'open': {
      const [models, current] = await Promise.all([host.modelController.catalog(), selection(host, sessionId, signal)]);
      return {
        sessionId,
        models,
        selection: current,
        permissions: permissionPresets.catalog(),
        commands: host.commands.list(agent).filter((c) => commands.has(c.name)),
      };
    }
    case 'command': {
      const { line, attachments } = command;
      check(
        typeof line === 'string' &&
          line.length <= messageLimit &&
          line.startsWith('/') &&
          commands.has(line.slice(1).split(/\s/, 1)[0]),
      );
      const run = await host.commands.execute(agent, line, allowedParts(attachments, true), signal);
      check(run);
      return { kind: run.result.kind, text: run.result.text };
    }
    case 'permission':
      check(permissionPresets.catalog().options.some((o) => o.value === command.preset));
      permissionPresets.setPreset({ sessionId, preset: command.preset });
      break;
    case 'model': {
      check(command.selection);
      const { provider, model, reasoningEffort } = command.selection;
      check(
        typeof provider === 'string' &&
          typeof model === 'string' &&
          (reasoningEffort === undefined || typeof reasoningEffort === 'string'),
      );
      await sessionController.selectModel({ sessionId, provider, model, reasoningEffort });
      break;
    }
  }
  return selection(host, sessionId, signal);
}
