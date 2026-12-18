import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { createServer, get } from 'node:http';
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

test('ungrouped sessions remain accessible after removing and re-adding the directory', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  const { sessionId } = await call(task());
  const loose = { sessionId: 'loose', running: false, updatedAt: 10 };
  remote.ungrouped.push(
    loose,
    { ...loose, sessionId: 'child', parentSessionId: 'loose' },
    { ...loose, sessionId: 'draft', blank: true },
  );
  const catalog = () => call({ action: 'catalog' });
  const change = (action, title) =>
    call({ action: 'workspaceChange', change: { action, workspace: workspaceId, title } });
  await change('rename', '站点');
  const [project, group] = await catalog();
  assert.equal(project.title, '站点');
  assert.equal(local.workspace.title, 'Project');
  assert.equal((await call({ action: 'catalog', currentSessionId: 'draft' }))[1].sessions.length, 2);
  assert.deepEqual(
    group.sessions.map((item) => item.id),
    ['loose'],
  );
  const address = { workspaceId: group.id, sessionId };
  const read = { action: 'read', ...address };
  for (const id of [sessionId, 'child', 'unknown'])
    assert.equal((await call({ ...read, sessionId: id })).error, 'missing');
  assert.deepEqual(await change('remove'), { removed: true });
  assert.deepEqual(
    (await catalog())[0].sessions.map((item) => item.id),
    [sessionId, 'loose'],
  );
  assert.equal((await call({ ...read, workspaceId })).error, 'missing');
  assert.equal((await call({ action: 'open', ...address, create: false })).sessionId, sessionId);
  assert.equal((await call(read)).events[0].data.content[0].text, 'Hello');
  assert.equal((await call({ ...task(), ...address })).sessionId, sessionId);
  assert.equal(remote.session.prompts.at(-1).sessionId, sessionId);
  assert.equal((await call({ ...task(), workspaceId: group.id })).error, 'missing');
  assert.equal(
    (await call({ action: 'open', workspaceId: group.id, sessionId: randomUUID(), create: true })).error,
    'missing',
  );
  const files = { action: 'rpc', ...address, endpoint: 'workspaceFiles/list', args: {} };
  assert.equal((await call(files)).value.args.workspaceFileScopeId, sessionId);
  const added = await call({ action: 'workspace', path: '/project' });
  assert.notEqual(added.id, workspaceId);
  const [empty, remaining] = await catalog();
  assert.deepEqual(empty.sessions, []);
  assert.equal(remaining.id, group.id);
  assert.equal((await call({ ...read, workspaceId: empty.id })).error, 'missing');
  remote.archivedSessionIds.push(sessionId, 'loose');
  assert.deepEqual(await catalog(), [empty]);
  for (const command of [read, files, { ...task(), ...address }]) assert.equal((await call(command)).error, 'missing');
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

test('the host Models settings reach only their own calls on the remote DSH', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  const args = { ref: 'DEEPSEEK_API_KEY', value: 'sk-1' };
  assert.deepEqual(await call({ action: 'settings', endpoint: 'credentials/set', args }), {
    ok: true,
    value: { endpoint: 'credentials/set', args },
  });
  assert.equal((await call({ action: 'settings', endpoint: 'settings/describe', args: {} })).ok, true);
  for (const endpoint of ['settings/openSettingsDocument', 'terminal/create', 'workspaceFiles/read'])
    assert.equal((await call({ action: 'settings', endpoint, args: {} })).error, 'invalid');
  assert.equal((await call({ action: 'settings', endpoint: 'settings/describe', args: [] })).error, 'invalid');
});

const fetchText = (url) =>
  new Promise((resolve, reject) => {
    get(url, { agent: false }, (res) => {
      let body = '';
      res.setEncoding('utf8').on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve(body));
    }).on('error', reject);
  });

test('account sign-in tunnels the browser callback over SSH to the remote web server', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  const received = [];
  const web = createServer((req, res) => {
    received.push(req.headers.host + req.url);
    res.end('ok');
  });
  await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
  t.after(() => web.close());
  const started = [];
  let view = { status: 'signed-out', attempt: null };
  remote.services.set('pluginManager', {
    listBundles: async () => [{ name: '@deepseek-ai/dsh-base', version: '0.3.0-rc.3' }],
  });
  remote.services.set('deepseekAccount', {
    getState: async () => view,
    async startSignIn(client, origin, source) {
      started.push({ client, origin, source });
      const authorizeUrl = 'https://platform.deepseek.com/dsh/authorize?id=1';
      return (view = { status: 'signed-out', attempt: { id: 'a', phase: 'waiting-browser', authorizeUrl } });
    },
    cancelSignIn: async (id) => (view = { status: 'signed-out', attempt: { id, phase: 'cancelled' } }),
    signOut: async () => (view = { status: 'signed-out', attempt: null }),
  });
  const client = { locale: 'zh-CN', timezoneOffsetSeconds: 28800 };
  const signIn = { action: 'account', change: 'signIn', client, origin: 'http://127.0.0.1:1' };
  assert.equal((await call(signIn)).error, 'signIn');
  remote.web.port = web.address().port;
  assert.deepEqual(await call({ action: 'account' }), {
    signedIn: false,
    callback: { host: '127.0.0.1', port: remote.web.port },
  });
  assert.equal((await call(signIn)).attempt.phase, 'waiting-browser');
  const [{ origin, ...rest }] = started;
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.notEqual(origin, signIn.origin);
  assert.deepEqual(rest, { client: { version: '0.3.0-rc.3', ...client }, source: 'web' });
  assert.equal(await fetchText(origin + '/oauth/callback?code=c'), 'ok');
  assert.deepEqual(received, [origin.slice('http://'.length) + '/oauth/callback?code=c']);
  view = { ...view, attempt: { ...view.attempt, authorizeUrl: 'javascript:alert(1)' } };
  assert.equal((await call({ action: 'account' })).error, 'invalid');
  view = { ...view, attempt: { ...view.attempt, authorizeUrl: undefined } };
  assert.equal((await call({ action: 'account', change: 'cancel', client })).attempt.phase, 'cancelled');
  await assert.rejects(fetchText(origin));
});

test('a signed-in account reports its masked contact, balances and Platform links', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  const links = { usageUrl: 'https://platform.deepseek.com/usage', topUpUrl: 'https://platform.deepseek.com/top_up' };
  let balance = { status: 'ready', value: [{ currency: 'CNY', balance: '0.90' }], bonusWallets: [] };
  const clients = [];
  remote.services.set('pluginManager', {
    listBundles: async () => [{ name: '@deepseek-ai/dsh-base', version: '0.3.0-rc.3' }],
  });
  remote.services.set('deepseekAccount', {
    getState: async () => ({ status: 'credential-stored', attempt: null, links }),
    getProfile: async (client) => (clients.push(client), { status: 'ready', value: { contact: '131******98' } }),
    getBalance: async () => balance,
  });
  const client = { locale: 'en', timezoneOffsetSeconds: 0 };
  assert.deepEqual(await call({ action: 'account' }), { signedIn: true });
  assert.deepEqual(await call({ action: 'account', client }), {
    signedIn: true,
    contact: '131******98',
    balance: { wallets: [{ currency: 'CNY', balance: '0.90' }], bonus: [] },
    links: { usage: links.usageUrl, topUp: links.topUpUrl },
  });
  assert.deepEqual(clients, [{ version: '0.3.0-rc.3', ...client }]);
  balance = { status: 'failed' };
  assert.equal((await call({ action: 'account', client })).balance, undefined);
  balance = { status: 'ready', value: [{ currency: 'CNY', balance: 'NaN' }], bonusWallets: [] };
  assert.equal((await call({ action: 'account', client })).error, 'invalid');
});

test('the bridge binds native file and terminal calls to the selected remote session', async (t) => {
  const { local, remote } = await pair(t);
  const call = await local.connect(remote);
  assert.equal((await call({ action: 'directory', path: '/project' })).path, '/project');
  assert.deepEqual(await call({ action: 'workspace', path: '/project' }), { id: workspaceId, title: 'Project' });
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
  const change = { action: 'archive_all_sessions', workspace: workspaceId };
  assert.deepEqual(await call({ action: 'workspaceChange', change }), { archived: 1 });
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
