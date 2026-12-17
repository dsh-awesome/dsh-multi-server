import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import test from 'node:test';

import { host, setup } from './host.mjs';

const workspaceId = 'workspace';
const task = () => ({
  action: 'send',
  workspaceId,
  content: [{ type: 'text', text: 'Hello' }],
  requestId: randomUUID(),
});

async function pair(t) {
  const [local, remote] = await Promise.all([host(t), host(t)]);
  return { local, remote };
}

test('the control API and session socket are private', async (t) => {
  const local = await host(t);
  const denied = await local.control({ action: 'list' }, { 'Content-Type': 'application/json' });
  assert.equal(denied.status, 403);
  const plain = { 'Content-Type': 'text/plain', 'X-DSH-Multi-Server': '1' };
  assert.equal((await local.control({ action: 'list' }, plain)).status, 415);
  const response = await local.control({ action: 'list' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { servers: [] });
  assert.equal(statSync(local.socket).mode & 0o777, 0o600);
});

test('SSH shares one login, reconnects after transport loss and stops on removal', async (t) => {
  const { local, remote } = await pair(t);
  const { connect, clients, sample, attempts } = await setup(t, local, remote);
  const { id } = await connect();
  const inspect = () => local.call('inspect', { id });
  const [a, b] = await Promise.all([inspect(), inspect()]);
  assert.equal(a.dsh, 'ready');
  assert.deepEqual(a, b);
  assert.equal(sample.requests, 1);
  const logins = attempts.length;
  const catalog = () => local.call('remote', { id, command: { action: 'catalog' } });
  assert.equal((await catalog())[0].id, workspaceId);
  assert.equal(attempts.length, logins);
  for (const client of clients) client.end();
  await t.waitFor(() => assert.equal(clients.size, 0));
  await t.waitFor(async () => assert.equal((await catalog())[0]?.id, workspaceId));
  assert.ok(attempts.length > logins);
  await local.call('remove', { id });
  await t.waitFor(() => assert.equal(clients.size, 0));
  assert.equal((await catalog()).error, 'missing');
});

test('an unusable saved server does not hide the others', async (t) => {
  const { local, connect, address, fingerprint } = await setup(t);
  const { id } = await connect();
  assert.deepEqual((await local.call('list')).servers, [{ id, address, fingerprint }]);
  local.record.payload.servers.push({ id: 'broken', address: 'broken', fingerprint: '', login: {} });
  await local.restart();
  assert.deepEqual(
    (await local.call('list')).servers.map((server) => server.id),
    [id],
  );
});

test('SSH monitoring works without socket forwarding', async (t) => {
  const { local, remote } = await pair(t);
  const { connect, sample } = await setup(t, local, remote);
  sample.deny = true;
  const { id } = await connect();
  const info = await local.call('inspect', { id });
  assert.equal(info.dsh, 'denied');
  assert.equal(info.resources.cpu, 25);
  const next = Date.now() + 2000;
  t.mock.method(Date, 'now', () => next);
  const { resources } = await local.call('inspect', { id });
  assert.equal(resources.cpu, 40);
  assert.equal(resources.download, 2000);
  assert.equal(resources.upload, 300);
  assert.equal((await local.call('remote', { id, command: { action: 'catalog' } })).error, 'offline');
});

test('only active workspace sessions expose chat messages', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  assert.equal((await call({ ...task(), workspaceId: '/tmp' })).error, 'missing');
  const { sessionId } = await call(task());
  const read = { action: 'read', workspaceId, sessionId };
  const { events } = await call(read);
  assert.deepEqual(
    events.map((event) => event.seq),
    [1, 3, 4, 5, 6],
  );
  assert.deepEqual((await call({ ...read, beforeSeq: 4 })).events, events.slice(0, 2));
  assert.equal((await call({ ...read, beforeSeq: -1 })).error, 'invalid');
  assert.equal(events[0].data.content[0].text, 'Hello');
  assert.equal(events[1].data.message.content[0].text, 'Check the service.');
  assert.equal(events[2].data.name, 'shell');
  assert.equal(events.at(-1).data.message.content[0].text, 'Done');
  assert.ok(!JSON.stringify(events).includes('hidden'));
  remote.session.malformed = true;
  assert.deepEqual((await call(read)).events, events);
  remote.session.malformed = false;
  remote.session.running = true;
  assert.equal((await call(read)).status, 'running');
  await call({ ...read, action: 'cancel' });
  assert.equal(remote.session.running, false);
  remote.archivedSessionIds.push(sessionId);
  assert.equal((await call(read)).error, 'missing');
  assert.equal((await call({ ...read, action: 'cancel' })).error, 'missing');
  assert.deepEqual((await call({ action: 'catalog' }))[0].sessions, []);
});

test('the bridge binds native file and terminal calls to the selected remote session', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  assert.equal((await call({ action: 'directory', path: '/project' })).path, '/project');
  assert.deepEqual(await call({ action: 'workspace', path: '/project' }), { id: workspaceId, title: '/project' });
  const { sessionId } = await call(task());
  const rpc = (endpoint, args = {}) => call({ action: 'rpc', workspaceId, sessionId, endpoint, args });
  assert.deepEqual((await rpc('workspaceFiles/list', { path: '.' })).value.args, {
    workspaceFileScopeId: sessionId,
    path: '.',
  });
  assert.deepEqual((await rpc('terminal/list')).value.args, { sessionId });
  assert.deepEqual((await rpc('terminal/environment')).value.args, { agentId: sessionId });
  assert.equal((await rpc('terminal/create', { agentId: 'other' })).error, 'invalid');
  assert.equal((await rpc('session/prompt')).error, 'invalid');
  remote.archivedSessionIds.push(sessionId);
  assert.equal((await rpc('workspaceFiles/list')).error, 'missing');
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
  assert.ok(approval.displayReason.zh.includes(remote.address) && approval.displayReason.en.includes(remote.address));
  assert.equal((await local.guard(exec, async () => ({ kind: 'deny' }))).kind, 'deny');
  const result = await execute('dispatch', args);
  assert.equal(remote.session.prompts.length, 1);
  const input = { task: result.task };
  assert.equal((await execute('result', input, { ...context, agent: { id: 'other' } })).error, 'missing');
  assert.equal((await execute('result', input)).answer, 'Done');
});
