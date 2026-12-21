import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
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
  const noInput = await bridge.exec(id, 'long', AbortSignal.timeout(3000));
  assert.equal(noInput.stdout.length, 20000);
  assert.equal(noInput.truncated, false);
  const huge = await bridge.exec(id, 'huge', AbortSignal.timeout(3000));
  assert.equal(huge.stdout.length, 512 * 1024);
  assert.equal(huge.truncated, true);
  const stop = new AbortController();
  const pending = bridge.exec(id, 'wait', stop.signal);
  stop.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal((await bridge.exec(id, 'ok', AbortSignal.timeout(3000))).exitCode, 0);
  await local.call('remove', { id });
  assert.deepEqual(bridge.list(), []);
  assert.throws(() => bridge.exec(id, 'cat', AbortSignal.timeout(3000)), /missing/);
});

test('server-side file reads reuse saved sudo or su without exposing credentials to callers', async (t) => {
  const { local, connect, sample, commands } = await setup(t);
  const { id } = await connect();
  const secret = randomUUID();
  const path = '/srv/example/config.txt';
  const read = (elevation) =>
    local.services.get('dshMultiServer').readFile(id, path, AbortSignal.timeout(3000), elevation);
  assert.deepEqual(await local.call('readFile', { id, path }), { error: 'invalid' });
  for (const method of ['sudo', 'su']) {
    local.record.payload.servers[0].access = { user: 'dsh-web', elevation: { method, password: secret } };
    await local.restart();
    sample.elevate = (stream) => {
      stream.stderr.write(method === 'sudo' ? 'DSH_SUDO_PASSWORD:' : 'Password: ');
      stream.once('data', (chunk) => {
        assert.ok(chunk.toString() === secret + '\n');
        stream.write('DSH_ROOT_READY\n');
        let script = '';
        stream.on('data', (part) => (script += part));
        stream.on('end', () => {
          assert.ok(!script.includes(secret) && script.includes(path));
          stream.write('sample content\n');
          stream.exit(0);
          stream.end();
        });
      });
    };
    assert.equal(await read(), 'sample content\n');
    assert.ok(!commands.at(-1).includes(secret));
    assert.match(commands.at(-1), method === 'sudo' ? /sudo -S/ : /su --login/);
  }
});

test('privileged text reads refuse links, oversized files and failed authentication', async (t) => {
  const { local, connect, sample, commands } = await setup(t);
  const { id } = await connect();
  const dir = realpathSync(mkdtempSync('/tmp/dsh-read-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = dir + '/settings.conf';
  const read = (file, elevation) =>
    local.services.get('dshMultiServer').readFile(id, file, AbortSignal.timeout(3000), elevation);
  sample.elevate = (stream) => {
    stream.write('DSH_ROOT_READY\n');
    let input = '';
    stream.on('data', (chunk) => (input += chunk));
    stream.on('end', () => {
      const result = spawnSync('python3', ['-I', '-B', '-'], { input });
      stream.write(result.stdout);
      stream.exit(result.status);
      stream.end();
    });
  };
  await assert.rejects(read('relative.txt'), { code: 'invalid' });
  await assert.rejects(read(dir + '/../settings.conf'), { code: 'invalid' });
  writeFileSync(path, 'sample content\n');
  assert.equal(await read(path), 'sample content\n');
  assert.match(commands.at(-1), /sudo -n/);
  symlinkSync(path, dir + '/link.conf');
  await assert.rejects(read(dir + '/link.conf'), { code: 'operation' });
  symlinkSync(dir, dir + '/alias');
  await assert.rejects(read(dir + '/alias/settings.conf'), { code: 'operation' });
  writeFileSync(path, Buffer.from([0xff]));
  await assert.rejects(read(path), { code: 'operation' });
  writeFileSync(path, 'x'.repeat(262145));
  await assert.rejects(read(path), { code: 'limit' });
  sample.elevate = (stream) => {
    stream.exit(1);
    stream.end();
  };
  await assert.rejects(read(path), { code: 'sudo' });
  await assert.rejects(read(path, { method: 'su', password: randomUUID() }), { code: 'rootAuth' });
});
