import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { inflateSync } from 'node:zlib';
import test from 'node:test';
import { host, setup } from './host.mjs';

const options = { user: 'dsh-web', domain: 'dsh.example.org', https: true, version: '0.3.0-rc.3' };

async function pair(t) {
  const remote = await host(t);
  const ssh = await setup(t, undefined, remote);
  const { id } = await ssh.connect();
  const inspect = () => ssh.local.call('inspect', { id });
  const start = (intent) => ssh.local.call('manage', { id, intent });
  async function finish() {
    let job;
    await t.waitFor(
      async () => {
        job = (await inspect()).job;
        assert.ok(job && job.state !== 'running');
      },
      { timeout: 5000 },
    );
    return job;
  }
  return { ...ssh, remote, id, inspect, start, finish };
}

test('the monitor distinguishes existing Web and Desktop profiles', async (t) => {
  const { sample, inspect, remote } = await pair(t);
  await inspect();
  const home = dirname(dirname(dirname(dirname(remote.socket))));
  const env = { HOME: home, PATH: '/usr/bin:/bin', DSH_HOME: home };
  const monitor = () => execFileSync('/bin/sh', ['-c', sample.monitor], { encoding: 'utf8', env });
  assert.match(monitor(), /dsh inactive\ndeployment cli/);
  env.DSH_HOME = home + '/other';
  mkdirSync(env.DSH_HOME + '/profiles/desktop', { recursive: true });
  assert.match(monitor(), /dsh missing\ndeployment desktop/);
});

test('an explicit, validated oneclick configuration is required before running a privileged command', async (t) => {
  const { commands, sample, start } = await pair(t);
  sample.output = 'dsh absent\n';
  for (const input of [
    undefined,
    null,
    {},
    { ...options, user: 'admin' },
    { ...options, https: 'false' },
    { ...options, https: undefined },
    { ...options, domain: '', https: true },
    { ...options, version: 'latest' },
    { ...options, version: '1.0.0' },
    { ...options, domain: '127.0.0.1' },
    { ...options, domain: 'https://example.org' },
    { ...options, domain: 'test.com;id' },
    { ...options, domain: '--local' },
    { ...options, domain: null },
  ]) {
    assert.equal((await start({ kind: 'installDsh', options: input })).error, 'invalid');
  }
  assert.deepEqual(commands, []);
});

test('bootstrap sends only this build via stdin, excludes concurrent changes and verifies the socket', async (t) => {
  const { commands, sample, start, finish, inspect, password } = await pair(t);
  sample.output = 'dsh absent\n';
  let worker;
  sample.install = (input, channel) => {
    worker = { input, channel };
  };
  const job = await start({ kind: 'installDsh', options: { ...options, extra: 'ignored' } });
  assert.equal(job.state, 'running');
  await t.waitFor(() => assert.ok(worker));
  assert.equal(commands.length, 1);
  assert.match(commands[0], /sudo -n/);
  assert.ok(!commands[0].includes(options.domain));
  assert.equal((await start({ kind: 'installDsh', options })).error, 'busy');
  assert.deepEqual((await inspect()).job, job);
  const payload = worker.input.match(/base64\.b64decode\('([A-Za-z0-9+/=]+)'\)/)[1];
  const task = JSON.parse(inflateSync(Buffer.from(payload, 'base64')));
  assert.equal(task.kind, 'installDsh');
  assert.deepEqual(task.options, options);
  assert.match(worker.input, /raw\.githubusercontent\.com\/dsh-awesome\/dsh-oneclick\//);
  assert.ok(!JSON.stringify(task).includes(password));
  for (const [path, data] of Object.entries(task.files)) {
    assert.deepEqual(Buffer.from(data, 'base64'), readFileSync(path));
  }
  sample.output = undefined;
  worker.channel.write('ok\n');
  worker.channel.exit(0);
  worker.channel.end();
  assert.equal((await finish()).state, 'applied');
  assert.equal((await inspect()).dsh, 'ready');
  assert.equal((await start({ kind: 'installDsh', options })).error, 'invalid');
});

test('sudo rejection and a private socket after a successful installation have different outcomes', async (t) => {
  const { sample, start, finish } = await pair(t);
  sample.output = 'dsh absent\n';
  sample.install = (_input, channel) => {
    channel.stderr.write('sudo: a password is required');
    channel.exit(1);
    channel.end();
  };
  await start({ kind: 'installDsh', options });
  assert.equal((await finish()).error, 'sudo');
  sample.install = (_input, channel) => {
    sample.output = 'dsh denied\ndeployment oneclick\n';
    channel.write('ok\n');
    channel.exit(0);
    channel.end();
  };
  await start({ kind: 'installDsh', options });
  assert.equal((await finish()).state, 'access-required');
});

test('only a compatible installation mode runs, and diagnostics never echo raw SSH output', async (t) => {
  const { commands, sample, start, finish } = await pair(t);
  for (const output of [
    'dsh denied',
    'dsh unknown',
    'dsh missing\ndeployment desktop',
    'dsh inactive\ndeployment cli',
  ]) {
    sample.output = output + '\n';
    for (const kind of ['installDsh', 'installBridge', 'updateBridge', 'startDsh']) {
      assert.equal((await start({ kind, options })).error, 'invalid');
    }
  }
  assert.deepEqual(commands, []);
  sample.output = 'dsh missing\ndeployment oneclick\n';
  sample.install = (_input, channel) => {
    channel.stderr.write('secret');
    channel.write('incompatible\n');
    channel.exit(1);
    channel.end();
  };
  assert.equal((await start({ kind: 'installBridge' })).state, 'running');
  const job = await finish();
  assert.equal(job.error, 'incompatible');
  assert.ok(!JSON.stringify(job).includes('secret'));
  assert.deepEqual(commands, ['python3 -I -B -']);
  sample.output = 'dsh inactive\ndeployment oneclick\n';
  assert.equal((await start({ kind: 'startDsh' })).state, 'running');
  await finish();
  assert.match(commands[1], /sudo -n/);
});

test('a remote that reports no Multi Server version gets this build over SSH', async (t) => {
  const { commands, sample, start, finish, inspect, remote } = await pair(t);
  const current = remote.socket;
  const folder = mkdtempSync('/tmp/dsh-old-');
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const old = createServer((socket) =>
    socket.once('data', () =>
      socket.end(JSON.stringify({ version: 1, id: randomUUID(), name: 'old', plugins: true }) + '\n'),
    ),
  );
  t.after(() => old.close());
  remote.socket = folder + '/.dsh-multi-server/control.sock';
  mkdirSync(dirname(remote.socket));
  await new Promise((resolve) => old.listen(remote.socket, resolve));
  sample.output = 'socket ' + remote.socket + '\ndeployment oneclick\n';
  const before = await inspect();
  assert.equal(before.dsh, 'ready');
  assert.equal(before.release, undefined);
  let worker;
  sample.install = (input, channel) => {
    worker = { input, channel };
  };
  assert.equal((await start({ kind: 'updateBridge' })).state, 'running');
  await t.waitFor(() => assert.ok(worker));
  assert.deepEqual(commands, ['python3 -I -B -']);
  const payload = worker.input.match(/base64\.b64decode\('([A-Za-z0-9+/=]+)'\)/)[1];
  const task = JSON.parse(inflateSync(Buffer.from(payload, 'base64')));
  assert.equal(task.kind, 'updateBridge');
  assert.deepEqual(Buffer.from(task.files['dist/index.js'], 'base64'), readFileSync('dist/index.js'));
  remote.socket = current;
  sample.output = undefined;
  worker.channel.write('ok\n');
  worker.channel.exit(0);
  worker.channel.end();
  assert.equal((await finish()).state, 'applied');
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal((await inspect()).release, version);
  assert.equal((await start({ kind: 'updateBridge' })).error, 'invalid');
});

test('plugin management is scoped to the remote manager and only returns display fields', async (t) => {
  const { start, finish, remote, local, id, commands } = await pair(t);
  const calls = [];
  const name = '@example/dsh-tool';
  const installed = {
    name,
    installed: true,
    enabled: true,
    version: '1.0.0',
    removable: true,
    update: 'registry',
    source: 'file:/private/secret',
    rows: [{ meta: 'secret' }],
    meta: { icon: 'data:image/png;base64,AAAA', title: 'secret' },
  };
  const list = () => local.call('remote', { id, command: { action: 'plugins' } });
  assert.equal((await list()).error, 'unavailable');
  const success = { application: 'applied', packageResult: { output: 'private' } };
  remote.services.set('pluginManager', {
    listBundles: async () => [
      installed,
      { ...installed, name: '@dsh-awesome/dsh-multi-server' },
      { name: 'internal', enabled: true },
    ],
    installBundle: async (...args) => {
      calls.push(args);
      return success;
    },
    setBundleEnabled: async (...args) => {
      calls.push(args);
      return { application: 'restart-required' };
    },
    updateBundle: async (...args) => {
      calls.push(args);
      return { result: success };
    },
    removeBundle: async (...args) => {
      calls.push(args);
      return success;
    },
  });
  const plugins = await list();
  assert.equal(plugins.length, 2);
  assert.ok(!JSON.stringify(plugins).includes('secret'));
  assert.equal(plugins[1].locked, true);
  assert.equal(plugins[0].icon, 'data:image/png;base64,AAAA');
  await start({ kind: 'install', name });
  assert.equal((await finish()).error, 'pluginInstalled');
  assert.deepEqual(calls, []);
  for (const [intent, state] of [
    [{ kind: 'install', name: '@example/new', version: '1.0.0-rc.1' }, 'applied'],
    [{ kind: 'disable', name }, 'restart-required'],
    [{ kind: 'enable', name }, 'restart-required'],
    [{ kind: 'update', name, version: '1.2.0' }, 'applied'],
    [{ kind: 'remove', name }, 'applied'],
  ]) {
    assert.equal((await start(intent)).state, 'running');
    const result = await finish();
    assert.equal(result.state, state);
    assert.ok(!JSON.stringify(result).includes('private'));
  }
  assert.deepEqual(calls, [
    ['@example/new@1.0.0-rc.1', { saveExact: true }],
    [name, false],
    [name, true],
    [name, '1.2.0'],
    [name],
  ]);
  assert.deepEqual(commands, []);
});

test('invalid specs and protected plugin changes fail closed', async (t) => {
  const { start, finish, remote, local, id, commands } = await pair(t);
  const calls = [];
  remote.services.set('pluginManager', {
    listBundles: async () => [
      { name: 'managed', installed: true, enabled: true, readOnlyReason: 'management-required' },
    ],
    installBundle: async (...args) => {
      calls.push(args);
    },
    removeBundle: async (...args) => {
      calls.push(args);
    },
  });
  for (const name of ['-r', 'foo;id', 'foo\n', 'file:../pkg', '/tmp/a', 'git+ssh://host/p', 'user/repo', {}, null]) {
    assert.equal((await start({ kind: 'install', name })).error, 'invalid');
  }
  for (const version of ['1.2.3; echo', 'latest', 'file:x', '1.0', '']) {
    assert.equal((await start({ kind: 'update', name: 'example', version })).error, 'invalid');
  }
  for (const name of ['@dsh-awesome/dsh-multi-server', '@dsh-awesome/dsh-sso-login', 'managed']) {
    assert.equal((await start({ kind: 'remove', name })).state, 'running');
    assert.equal((await finish()).error, 'protected');
  }
  const command = { action: 'pluginChange', change: { kind: 'install', name: 'foo' } };
  assert.equal((await local.call('remote', { id, command })).error, 'invalid');
  assert.deepEqual(commands, []);
  assert.deepEqual(calls, []);
});

test('oneclick settings load only on request, filter private fields and surface sanitized failures', async (t) => {
  const { commands, sample, local, id, inspect, start, finish } = await pair(t);
  const settings = { ...options, version: '0.3.1' };
  const load = () => local.call('dshConfig', { id });
  const change = { kind: 'configureDsh', options: { user: 'root', domain: '', https: false } };
  for (const mode of ['cli', 'desktop']) {
    sample.output = 'dsh missing\ndeployment ' + mode + '\n';
    assert.equal((await load()).error, 'configRead');
    assert.equal((await start(change)).error, 'configRead');
  }
  sample.output = 'dsh denied\ndeployment oneclick\n';
  await inspect();
  for (const invalid of [
    { ...change, options: null },
    { ...change, options: { ...options, version: '0.3.1' } },
  ])
    assert.equal((await start(invalid)).error, 'invalid');
  assert.deepEqual(commands, []);
  const tasks = [];
  let reply = JSON.stringify({ ...settings, revision: 'a'.repeat(64), token: 'private' });
  let exitCode = 0;
  sample.install = (input, channel) => {
    const payload = input.match(/base64\.b64decode\('([A-Za-z0-9+/=]+)'\)/)[1];
    tasks.push(JSON.parse(inflateSync(Buffer.from(payload, 'base64'))));
    channel.write(reply + '\n');
    channel.exit(exitCode);
    channel.end();
  };
  assert.deepEqual(await load(), settings);
  assert.deepEqual(tasks[0], { kind: 'dshConfig' });
  reply = JSON.stringify({ ...settings, domain: 'https://invalid' });
  assert.equal((await load()).error, 'configRead');
  reply = JSON.stringify({ error: 'configRead', detail: '已有一个管理进程正在运行' });
  exitCode = 1;
  assert.deepEqual(await load(), { error: 'configRead', detail: '已有一个管理进程正在运行' });
  exitCode = 0;
  reply = 'ok';
  assert.equal(
    (await start({ ...change, options: { ...change.options, extra: 'ignored' }, files: {}, oneclick: 'ignored' }))
      .state,
    'running',
  );
  assert.equal((await finish()).state, 'applied');
  assert.deepEqual(tasks.at(-1), { ...change, deployment: 'oneclick' });
  reply = JSON.stringify({ error: 'configSave', detail: '操作未完成。端口 80 已被占用。' });
  exitCode = 1;
  await start({ ...change, options });
  const failed = await finish();
  assert.equal(failed.error, 'configSave');
  assert.equal(failed.detail, '操作未完成。端口 80 已被占用。');
  assert.ok(commands.every((c) => c.includes('sudo -n') && !c.includes(options.domain)));
});

test('grantAccess defers service-account verification to the remote relay layer', async (t) => {
  const { sample, start, finish } = await pair(t);
  sample.output = 'dsh denied\ndeployment oneclick\nrunAs dsh-web\n';
  let relayed = false;
  sample.elevate = (channel) => {
    relayed = true;
    channel.exit(1);
    channel.end();
  };
  const job = await start({ kind: 'grantAccess', user: 'root' });
  assert.equal(job.state, 'running');
  assert.equal((await finish()).error, 'sudo');
  assert.equal(relayed, true);
});
