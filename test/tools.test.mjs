import assert from 'node:assert/strict';
import test from 'node:test';

import { host, setup } from './host.mjs';

async function fixture(t) {
  const remote = await host(t);
  const ssh = await setup(t, undefined, remote);
  const { local, connect } = ssh;
  const { id: server } = await connect();
  async function prepare(
    name,
    args,
    { owner = 'alice', session, signal = AbortSignal.timeout(5000), prior = 'allow' } = {},
  ) {
    const exec = { name, arguments: Object.freeze(args), agent: { id: owner, session }, signal };
    const decision = await local.guard(exec, async () => ({ kind: prior }));
    const tool = local.tools.get(name);
    if (decision.kind === 'allow' || decision.kind === 'ask') {
      assert.ok(tool.parameters.properties.action.enum.includes(args.action));
      assert.ok(tool.parameters.required.every((key) => Object.hasOwn(args, key)));
    }
    const execute = async () => JSON.parse(await tool.execute(args, exec));
    return { decision, execute };
  }
  async function invoke(name, input, options) {
    const { decision, execute } = await prepare(name, input, options);
    const query = ['result', 'list', 'create', 'rename', 'move', 'remove'].includes(input.action);
    assert.equal(decision.kind, query ? 'allow' : 'ask', decision.reason);
    if (!query) {
      assert.ok(decision.displayReason.en.includes(ssh.address));
      assert.ok(decision.displayReason.zh.includes(ssh.address));
    }
    return execute();
  }
  const workspace = (action, fields = {}) => invoke('multi_server_workspace', { server, action, ...fields });
  return { ...ssh, remote, server, prepare, invoke, workspace };
}

test('server discovery returns resource readings and public identifiers', async (t) => {
  const { invoke, server, address, password, fingerprint } = await fixture(t);
  const [entry] = await invoke('multi_server', { action: 'list' });
  assert.equal(entry.id, server);
  assert.equal(entry.address, address);
  assert.equal(entry.resources.cpu, 25);
  assert.equal(entry.status, 'online');
  assert.equal(entry.dsh, 'ready');
  for (const secret of [password, fingerprint]) assert.ok(!JSON.stringify(entry).includes(secret));
});

test('an SSH approval names the exact command and applies to one execution', async (t) => {
  const { server, prepare, commands, local, invoke } = await fixture(t);
  const args = { action: 'ssh', server, command: 'fail' };
  for (const prior of ['deny', 'cancel']) {
    const call = await prepare('multi_server', args, { prior });
    assert.equal(call.decision.kind, prior);
    await assert.rejects(call.execute(), { message: 'access' });
  }
  assert.equal((await local.call('sshExec', args)).error, 'invalid');
  const call = await prepare('multi_server', args);
  assert.equal(call.decision.kind, 'ask');
  assert.ok(call.decision.displayReason.zh.includes('fail'));
  assert.deepEqual(commands, []);
  assert.deepEqual(await call.execute(), { stdout: 'ready\n', stderr: 'warning\n', exitCode: 1, truncated: false });
  await assert.rejects(call.execute(), { message: 'access' });
  assert.deepEqual(commands, ['fail']);
  const result = await invoke('multi_server', { ...args, command: 'long' });
  assert.equal(result.stdout.length, 16000);
  assert.equal(result.truncated, true);
});

test('aborting SSH leaves the device available for the next command', async (t) => {
  const { server, invoke, commands } = await fixture(t);
  const stop = new AbortController();
  const ssh = (command) => ({ action: 'ssh', server, command });
  const pending = invoke('multi_server', ssh('wait'), { signal: stop.signal });
  await t.waitFor(() => assert.ok(commands.includes('wait')));
  stop.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal((await invoke('multi_server', ssh('ok'))).exitCode, 0);
});

test('workspace operations preserve directories and sessions, resolve names and persist ordering', async (t) => {
  const { workspace, prepare, server, local, remote, sample } = await fixture(t);
  const [project] = await workspace('list');
  const app = await workspace('create', { path: '/srv//app/' });
  assert.equal(app.created, true);
  assert.deepEqual(await workspace('create', { path: '/srv/app' }), { ...app, created: false });
  const target = { workspace: app.id };
  await assert.rejects(workspace('rename', { ...target, title: project.title }), { message: 'conflict' });
  assert.deepEqual(await workspace('rename', { ...target, title: '  首页  ' }), {
    id: app.id,
    title: '首页',
    path: '/srv/app',
  });
  await workspace('move', target);
  assert.deepEqual(
    (await workspace('list')).map((row) => row.id),
    [project.id, app.id],
  );
  const moved = await workspace('move', { ...target, before: project.id });
  assert.deepEqual(moved.workspaceIds, [app.id, project.id]);
  assert.equal(remote.session.prompts.length, 0);
  const item = remote.workspaces[0];
  assert.deepEqual(item.sessionIds, []);
  item.sessionIds.push('session');
  const change = { action: 'remove', ...target };
  const attempt = await local.call('remote', {
    id: server,
    command: { action: 'workspaceChange', change: { action: 'move', ...target } },
  });
  assert.equal(attempt.error, 'invalid');
  const streamsBefore = sample.streams;
  const removal = await prepare('multi_server_workspace', { server, ...change });
  assert.equal(removal.decision.kind, 'allow');
  assert.equal(sample.streams, streamsBefore);
  assert.deepEqual(await removal.execute(), { removed: true });
  assert.deepEqual(item.sessionIds, ['session']);
  assert.deepEqual(remote.directories, ['/srv/app']);
  assert.deepEqual(await workspace('list'), [project]);
});

test('the archive operation refuses running work and counts newly archived sessions', async (t) => {
  const { workspace, remote } = await fixture(t);
  const archive = () => workspace('archive_all_sessions', { workspace: remote.workspace.id });
  remote.workspace.sessionIds.push('a', 'b', 'c');
  remote.archivedSessionIds.push('a');
  remote.session.running = true;
  assert.deepEqual(await archive(), { error: 'busy', active: 2 });
  assert.deepEqual(remote.archivedSessionIds, ['a']);
  remote.session.running = false;
  assert.deepEqual(await archive(), { archived: 2 });
  assert.deepEqual(await archive(), { archived: 0 });
  assert.deepEqual(remote.archivedSessionIds, ['a', 'b', 'c']);
});

test('a task uses an existing workspace and the result belongs to the issuing conversation', async (t) => {
  const { server, remote, workspace, prepare, invoke } = await fixture(t);
  const app = await workspace('create', { path: '/srv/app' });
  await workspace('create', { path: '/opt/app' });
  const args = { action: 'dispatch', server, workspace: app.id, prompt: 'Check the build' };
  const dispatch = await prepare('multi_server_task', args);
  assert.equal(dispatch.decision.kind, 'ask');
  assert.ok(dispatch.decision.displayReason.en.includes('/srv/app'));
  assert.deepEqual(remote.session.prompts, []);
  const { taskId, sessionId } = await dispatch.execute();
  assert.ok(taskId && sessionId);
  assert.equal(remote.session.prompts[0].sessionId, sessionId);
  assert.equal(remote.session.prompts[0].content[0].text, args.prompt);
  const query = { action: 'result', taskId };
  await assert.rejects(invoke('multi_server_task', query, { owner: 'bob' }), { message: 'missing' });
  remote.session.running = true;
  assert.equal((await invoke('multi_server_task', query)).status, 'running');
  remote.session.running = false;
  assert.equal((await invoke('multi_server_task', query)).answer, 'Done');
  assert.equal(remote.session.prompts.length, 1);
});

test('invalid arguments and unavailable targets are rejected without side effects', async (t) => {
  const { server, commands, prepare, remote } = await fixture(t);
  const workspace = remote.workspace.id;
  for (const [name, inputs] of [
    [
      'multi_server',
      [
        {},
        { action: 'ssh', server },
        { action: 'ssh', server, command: 'a\0b' },
        { action: 'ssh', server: 'unknown', command: 'pwd' },
      ],
    ],
    [
      'multi_server_workspace',
      [
        ...['/', '/tmp/..', 'relative', '/tmp/\nfile'].map((path) => ({ action: 'create', server, path })),
        { action: 'remove', server },
        { action: 'rename', server, workspace, title: ' ' },
        { action: 'rename', server, workspace, title: 'a\nb' },
        { action: 'list', server, workspace },
      ],
    ],
    [
      'multi_server_task',
      [
        { action: 'dispatch', server, workspace: '/tmp/app', prompt: 'hi' },
        { action: 'dispatch', server, workspace: 'unknown', prompt: 'hi' },
        { action: 'dispatch', server, workspace, prompt: ' ' },
        { action: 'result', server, taskId: 'x' },
      ],
    ],
  ])
    for (const args of inputs) {
      const call = await prepare(name, args);
      assert.equal(call.decision.kind, 'deny');
      await assert.rejects(call.execute(), { message: 'access' });
    }
  assert.deepEqual(commands, []);
  assert.deepEqual(remote.directories, []);
  assert.deepEqual(remote.session.prompts, []);
});

test('full-access mode bypasses confirmation for SSH, archiving and task dispatch', async (t) => {
  const { server, remote, local, prepare } = await fixture(t);
  const session = { id: 'session-1' };
  const workspace = remote.workspace.id;
  const cases = [
    ['multi_server', { action: 'ssh', server, command: 'ok' }],
    ['multi_server_workspace', { action: 'archive_all_sessions', server, workspace }],
    ['multi_server_task', { action: 'dispatch', server, workspace, prompt: 'Check status' }],
  ];
  let preset = 'workspace-write';
  local.services.set('permissionPresets', { current: (target) => (target === session ? preset : 'default') });
  for (const [name, args] of cases) {
    assert.equal((await prepare(name, args, { session })).decision.kind, 'ask');
  }
  preset = 'danger-full-access';
  for (const [name, args] of cases) {
    const call = await prepare(name, args, { session });
    assert.equal(call.decision.kind, 'allow');
    assert.ok(await call.execute());
  }
  local.services.delete('permissionPresets');
  local.services.set('sandboxPolicy', {
    resolve: ({ session: target }) => ({ mode: target === session ? 'danger-full-access' : 'read-only' }),
  });
  for (const [name, args] of cases) {
    assert.equal((await prepare(name, args, { session })).decision.kind, 'allow');
    assert.equal((await prepare(name, args)).decision.kind, 'ask');
  }
});

test('cancelling during a cold connection stops dispatch and workspace calls before reaching the remote', async (t) => {
  const { server, remote, local, prepare, sample, clients } = await fixture(t);
  const workspace = remote.workspace.id;

  const stopTask = new AbortController();
  const preparedTask = await prepare(
    'multi_server_task',
    { action: 'dispatch', server, workspace, prompt: 'Aborted on cold reconnect' },
    { signal: stopTask.signal },
  );
  assert.equal(preparedTask.decision.kind, 'ask');

  let release;
  sample.hold = new Promise((resolve) => (release = resolve));
  for (const client of clients) client.end();
  await t.waitFor(() => assert.equal(clients.size, 0));

  const beforeRequests = sample.requests;
  const pendingTask = preparedTask.execute();
  await t.waitFor(() => assert.ok(sample.requests > beforeRequests));
  stopTask.abort();
  await assert.rejects(pendingTask, { name: 'AbortError' });

  const stopWorkspace = new AbortController();
  const coldCreate = await prepare(
    'multi_server_workspace',
    { action: 'create', server, path: '/srv/cancelled' },
    { signal: stopWorkspace.signal },
  );
  assert.equal(coldCreate.decision.kind, 'allow');
  const pendingCreate = coldCreate.execute();
  stopWorkspace.abort();
  await assert.rejects(pendingCreate, { name: 'AbortError' });

  const stopPrepare = new AbortController();
  const pendingPrepare = prepare(
    'multi_server_task',
    { action: 'dispatch', server, workspace, prompt: 'Never prepared' },
    { signal: stopPrepare.signal },
  );
  stopPrepare.abort();
  await assert.rejects(pendingPrepare, { name: 'AbortError' });

  release();
  sample.hold = undefined;
  await t.waitFor(async () => assert.equal((await local.call('inspect', { id: server })).dsh, 'ready'));
  assert.deepEqual(remote.session.prompts, []);
  assert.deepEqual(remote.directories, []);
});
