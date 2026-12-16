import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';

import { host, waitFor } from './host.mjs';

const workspaceId = 'workspace';
const task = () => ({ action: 'send', workspaceId, text: 'Hello', requestId: randomUUID() });

async function pair(t) {
  const [local, remote] = await Promise.all([host(t), host(t)]);
  return { local, remote };
}

test('key requests require the plugin header and are never cached', async (t) => {
  const local = await host(t);
  const request = { action: 'key' };
  const denied = await local.control(request, { 'Content-Type': 'application/json' });
  assert.equal(denied.status, 415);
  const response = await local.control(request);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('failed connections leave no saved device', async (t) => {
  const { local, remote } = await pair(t);
  const { key } = await local.call('key');
  for (const [address, error] of [
    ['https://user:password@example.org', 'address'],
    ['https://example.org/?token=test', 'address'],
    ['http://example.org:3080', 'secure'],
    [local.address, 'self'],
    [remote.address, 'unauthorized'],
  ]) {
    assert.equal((await local.call('connect', { key, address })).error, error);
  }
  assert.deepEqual((await local.call('list')).servers, []);
});

test('rejects browser connections and unauthenticated tasks', async (t) => {
  const remote = await host(t);
  const url = remote.address.replace('http:', 'ws:') + '/dsh-multi-server/connect';
  const browser = new WebSocket(url, { origin: 'https://example.org' });
  const [error] = await once(browser, 'error');
  assert.match(error.message, /403/);

  const client = new WebSocket(url);
  await once(client, 'message');
  client.send(JSON.stringify({ id: 1, command: task() }));
  const [code] = await once(client, 'close');
  assert.equal(code, 4001);
  assert.equal(remote.session.prompts.length, 0);
});

test('reconnects saved devices until removed', async (t) => {
  const { local, remote } = await pair(t);
  await local.connect(remote, new URL(remote.address).host);
  await local.connect(remote);
  const { servers } = await local.call('list');
  assert.equal(servers.length, 1);
  assert.equal(servers[0].address, remote.address);
  assert.ok(!JSON.stringify(servers).includes((await remote.call('key')).key));

  await local.restart();
  await waitFor(async () => (await local.status()) === 'online');
  await remote.restart();
  await waitFor(async () => (await local.status()) !== 'online');
  await waitFor(async () => (await local.status()) === 'online');
  await local.call('remove', { id: servers[0].id });
  await local.restart();
  assert.deepEqual((await local.call('list')).servers, []);
});

test('resetting or disabling a key revokes active connections', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  await remote.call('rotate');
  await waitFor(async () => (await local.status()) === 'unauthorized');
  assert.equal((await call({ action: 'catalog' })).error, 'unauthorized');

  await local.connect(remote);
  await remote.call('disable');
  await waitFor(async () => (await local.status()) !== 'online');
  await remote.restart();
  assert.equal((await remote.call('list')).enabled, false);
  assert.equal((await remote.call('key')).error, 'key');
});

test('only active workspace sessions expose chat messages', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  assert.equal((await call({ ...task(), workspaceId: '/tmp' })).error, 'missing');
  const { sessionId } = await call(task());
  const read = { action: 'read', workspaceId, sessionId };
  assert.deepEqual((await call(read)).messages, [
    { role: 'user', text: 'Hello' },
    { role: 'assistant', text: 'Done' },
  ]);
  remote.session.running = true;
  assert.equal((await call(read)).status, 'running');
  await call({ ...read, action: 'cancel' });
  assert.equal(remote.session.running, false);
  remote.archivedSessionIds.push(sessionId);
  assert.equal((await call(read)).error, 'missing');
  assert.equal((await call({ ...read, action: 'cancel' })).error, 'missing');
  assert.deepEqual((await call({ action: 'catalog' }))[0].sessions, []);
});

test('retries target the same session even when device names match', async (t) => {
  const { local, remote } = await pair(t);
  const other = await host(t);
  const first = await local.connect(remote);
  const second = await local.connect(other);
  const input = task();
  const { sessionId } = await first(input);
  assert.deepEqual(await first(input), { sessionId });
  assert.deepEqual(remote.workspace.sessionIds, [sessionId]);
  assert.ok(remote.session.prompts.length);
  for (const prompt of remote.session.prompts) {
    assert.equal(prompt.requestId, input.requestId);
    assert.equal(prompt.sessionId, sessionId);
  }

  assert.equal((await second({ action: 'read', workspaceId, sessionId })).error, 'missing');
  other.workspace.title = { malformed: true };
  assert.equal((await second({ action: 'catalog' })).error, 'invalid');
  assert.equal((await first({ action: 'catalog' }))[0].sessions[0].id, sessionId);
});

test('dispatch requires approval and only the issuing session can read results', async (t) => {
  const { local, remote } = await pair(t);
  await local.connect(remote);
  const context = { agent: { id: 'first' }, signal: new AbortController().signal };
  const execute = async (name, args = {}, ctx = context) =>
    JSON.parse(await local.tools.get('multi_server_' + name).execute(args, ctx));
  const [server] = await execute('list');
  const args = { server: server.id, workspace: server.workspaces[0].id, task: 'Hello' };
  const exec = { ...context, name: 'multi_server_dispatch', arguments: args };
  const approval = await local.guard(exec, async () => ({ kind: 'allow' }));
  assert.equal(approval.kind, 'ask');
  assert.ok(approval.displayReason.zh.includes(remote.address));
  assert.equal((await local.guard(exec, async () => ({ kind: 'deny' }))).kind, 'deny');
  const result = await execute('dispatch', args);
  const input = { task: result.task };
  assert.equal((await execute('result', input, { ...context, agent: { id: 'other' } })).error, 'missing');
  assert.equal((await execute('result', input)).answer, 'Done');
});
