import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

import { apply } from '../dist/index.js';

export async function waitFor(predicate, timeout = 5000) {
  const end = Date.now() + timeout;
  do {
    if (await predicate()) return;
    await delay(35);
  } while (Date.now() < end);
  assert.fail('Timed out waiting for connection state');
}

export async function host(t) {
  const http = createServer();
  let route, api, dispose, grant, guard;
  const tools = new Map();
  const workspace = { id: 'workspace', title: 'Project', sessionIds: [] };
  const session = { prompts: [], running: false };
  const archivedSessionIds = [];
  const text = (value) => ({ type: 'text', text: value });
  const record = (seq, type, data) => ({ event: { seq, type, data } });

  const controller = {
    list: async () => ({
      items: workspace.sessionIds.map((sessionId) => ({
        sessionId,
        running: session.running,
        updatedAt: 42,
        projections: { values: { title: 'Test' } },
      })),
    }),
    create: async ({ sessionId }) => {
      workspace.sessionIds.push(sessionId);
      return { sessionId };
    },
    prompt: async (input) => {
      session.prompts.push(input);
    },
    cancel: () => {
      session.running = false;
    },
    state: async () => ({ pendingInput: [], running: session.running, queue: [] }),
    events: async () => ({
      records: [
        record(4, 'assistant/message', { message: { content: [{ type: 'thinking', text: 'hidden' }, text('Done')] } }),
        record(3, 'tool/result', { content: [text('hidden')] }),
        record(2, 'user/message', { source: { kind: 'runtime-context' }, content: [text('hidden')] }),
        record(1, 'user/message', { source: { kind: 'user' }, content: [text('Hello')] }),
      ],
      hasMore: false,
    }),
  };

  const ctx = {
    profileContext: { dir: '/profile' },
    credentials: {
      modifyRecord: async (_key, mutate) => {
        grant = (await mutate(grant)) ?? grant;
        return grant;
      },
    },
    webServer: {
      registerUpgrade(value) {
        route = value;
        return () => {
          route = undefined;
        };
      },
    },
    connection: {
      fetch: {
        register(value) {
          api = value;
        },
      },
    },
    workspaceRegistry: { list: () => [workspace], archivedSessionIds },
    sessionController: controller,
    effect(callback) {
      dispose = callback();
    },
    tools: {
      register(tool) {
        tools.set(tool.name, tool);
      },
    },
    on(event, listener) {
      assert.equal(event, 'tools/pre-execute');
      guard = listener;
    },
  };

  http.on('upgrade', (req, socket, head) => {
    if (req.url !== route?.path) socket.destroy();
    else route.handler(req, socket, head);
  });
  t.after(() => {
    dispose?.();
    http.close();
  });
  await apply(ctx);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const address = 'http://127.0.0.1:' + http.address().port;

  function control(body, headers = { 'Content-Type': 'application/json', 'X-DSH-Multi-Server': '1' }) {
    return api.fetch(new Request(address + api.path, { method: 'POST', headers, body: JSON.stringify(body) }));
  }

  async function call(action, args = {}) {
    const response = await control({ action, ...args });
    return response.json();
  }

  async function connect(target, address = target.address) {
    const { key } = await target.call('key');
    const { id } = await call('connect', { key, address });
    assert.ok(id);
    return (command) => call('remote', { id, command });
  }

  return {
    address,
    call,
    connect,
    session,
    workspace,
    archivedSessionIds,
    get guard() {
      return guard;
    },
    tools,
    control,
    async restart() {
      dispose();
      await apply(ctx);
    },
    async status() {
      return (await call('list')).servers[0]?.status;
    },
  };
}
