import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import test from 'node:test';
import { setup } from './host.mjs';

test('default keys require a trusted host and stay on disk', async (t) => {
  const home = mkdtempSync('/tmp/dsh-ssh-');
  const { HOME, SSH_AUTH_SOCK } = process.env;
  process.env.HOME = home;
  process.env.SSH_AUTH_SOCK = home + '/missing-agent';
  t.after(() => {
    if (HOME === undefined) delete process.env.HOME;
    else process.env.HOME = HOME;
    if (SSH_AUTH_SOCK === undefined) delete process.env.SSH_AUTH_SOCK;
    else process.env.SSH_AUTH_SOCK = SSH_AUTH_SOCK;
    rmSync(home, { recursive: true, force: true });
  });
  assert.equal(homedir(), home);
  const { local, connect, key, attempts } = await setup(t);
  for (const address of ['user@host;bad', 'ssh://user:pass@host', 'user@host:65536']) {
    assert.equal((await local.call('sshFingerprint', { address })).error, 'sshAddress');
  }
  const blank = { password: '' };
  const file = home + '/.ssh/id_ed25519';
  mkdirSync(home + '/.ssh', { mode: 0o700 });
  writeFileSync(file, key.private, { mode: 0o600 });
  assert.equal((await connect(blank, 'SHA256:' + 'A'.repeat(43))).error, 'sshHostKey');
  assert.deepEqual(attempts, []);
  assert.equal((await connect({ password: randomUUID() })).error, 'sshAuth');
  assert.ok(!attempts.includes('publickey'));
  assert.deepEqual((await local.call('list')).servers, []);
  const { id, error } = await connect(blank);
  assert.equal(error, undefined);
  assert.ok(id && attempts.includes('publickey'));
  delete process.env.SSH_AUTH_SOCK;
  await local.restart();
  assert.equal((await local.call('inspect', { id })).dsh, 'absent');
  unlinkSync(file);
  await local.restart();
  assert.equal((await local.call('inspect', { id })).error, 'sshDefaults');
  writeFileSync(file, key.private, { mode: 0o600 });
  assert.equal((await local.call('inspect', { id })).error, 'sshDefaults');
  assert.equal((await local.call('inspect', { id, retry: true })).dsh, 'absent');
});

test('SSH commands require approval and cannot run through HTTP', async (t) => {
  const { local, address, password, connect, commands, tool, context } = await setup(t);
  const { id } = await connect();
  await local.restart();
  const [server] = await tool('list');
  assert.equal(server.id, id);
  assert.equal(server.dsh, 'absent');
  assert.equal(server.resources.cpu, 25);
  assert.equal(server.resources.memory.used, 393216);
  assert.equal(server.resources.download, 1000);
  assert.equal(JSON.stringify(await local.call('list')).includes(password), false);
  const args = { server: id, command: 'fail' };
  const exec = { ...context, name: 'multi_server_ssh', arguments: args };
  const approve = () => local.guard(exec, async () => ({ kind: 'allow' }));
  const ask = await approve();
  assert.equal(ask.kind, 'ask');
  assert.ok(ask.displayReason.en.includes(address) && ask.displayReason.zh.includes(args.command));
  assert.equal((await local.guard(exec, async () => ({ kind: 'deny' }))).kind, 'deny');
  assert.equal((await local.call('sshExec', args)).error, 'invalid');
  assert.deepEqual(commands, []);
  assert.deepEqual(await tool('ssh', args), { stdout: 'ready\n', stderr: 'warning\n', exitCode: 1, truncated: false });
  const result = await tool('ssh', { server: id, command: 'long' });
  assert.equal(result.stdout.length, 16000);
  assert.equal(result.truncated, true);
  await local.call('remove', { id });
  assert.equal((await approve()).kind, 'deny');
  assert.equal((await tool('ssh', args)).error, 'missing');
});

test('cancelling a command leaves the SSH connection usable', async (t) => {
  const { connect, key, commands, tool } = await setup(t);
  const { id } = await connect({ privateKey: key.private, password: '' });
  const controller = new AbortController();
  const running = tool('ssh', { server: id, command: 'wait' }, controller.signal);
  await t.waitFor(() => assert.equal(commands.length, 1));
  controller.abort();
  await assert.rejects(running, { name: 'AbortError' });
  assert.equal((await tool('ssh', { server: id, command: 'ok' })).exitCode, 0);
});

test('host bridge reuses a saved connection without exposing credentials', async (t) => {
  const { local, connect, address, attempts } = await setup(t);
  const { id } = await connect();
  const bridge = local.services.get('dshMultiServer');
  assert.deepEqual(bridge.list(), [{ id, address }]);
  const count = attempts.length;
  const data = 'test input\n'.repeat(900);
  const result = await bridge.exec(id, 'cat', AbortSignal.timeout(3000), data);
  assert.equal(result.stdout, data);
  assert.equal(attempts.length, count);
  await local.call('remove', { id });
  assert.deepEqual(bridge.list(), []);
  assert.throws(() => bridge.exec(id, 'cat', AbortSignal.timeout(3000)), /missing/);
});
