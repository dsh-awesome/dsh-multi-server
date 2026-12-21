import { randomUUID } from 'node:crypto';

import { messageLimit } from '../shared';
import { check } from './errors';
import type { Manager } from './manager';

interface Task {
  owner: string;
  server: string;
  workspaceId: string;
  sessionId: string;
}

export function createTasks(manager: Manager) {
  const tasks = new Map<string, Task>();

  async function dispatch(owner: string, server: string, workspaceId: string, prompt: string, signal?: AbortSignal) {
    const taskId = randomUUID();
    const { sessionId } = await manager.remote(
      server,
      {
        action: 'send',
        workspaceId,
        requestId: randomUUID(),
        content: [{ type: 'text', text: prompt }],
      },
      undefined,
      signal,
    );
    if (tasks.size >= 512) tasks.delete(tasks.keys().next().value!);
    tasks.set(taskId, { owner, server, workspaceId, sessionId });
    return { taskId, sessionId };
  }

  async function result(owner: string, taskId: string, signal?: AbortSignal) {
    const task = tasks.get(taskId);
    check(task?.owner === owner, 'missing');
    const { server, workspaceId, sessionId } = task;
    const { status, events } = await manager.remote(
      server,
      { action: 'read', workspaceId, sessionId },
      undefined,
      signal,
    );
    const message = events.reverse().find((event) => event.type === 'assistant/message')?.data.message;
    const text =
      message?.content
        ?.filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n') ?? '';
    return { status, answer: text.slice(0, messageLimit), truncated: text.length > messageLimit };
  }

  return { dispatch, result };
}
