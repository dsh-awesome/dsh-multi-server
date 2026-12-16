import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import ssh2 from 'ssh2';

import { host, waitFor } from './host.mjs';

const { Server, utils } = ssh2;

async function setup(t) {
  const local = await host(t);
  const password = randomUUID();
  const key = utils.generateKeyPairSync('ed25519');
  const userKey = utils.parseKey(key.public);
  const hostKey = utils.generateKeyPairSync('ed25519');
  const commands = [];
  const attempts = [];
  const clients = new Set();
  const server = new Server({ hostKeys: [hostKey.private] }, (client) => {
    clients.add(client);
    client.on('error', () => {});
    client.on('close', () => clients.delete(client));
    client.on('authentication', (auth) => {
      attempts.push(auth.method);
      if (auth.username !== 'deploy') return auth.reject();
      if (auth.method === 'password' && auth.password === password) return auth.accept();
      if (
        auth.method === 'publickey' &&
        auth.key.data.equals(userKey.getPublicSSH()) &&
        (!auth.signature || userKey.verify(auth.blob, auth.signature))
      )
        return auth.accept();
      auth.reject(['password', 'publickey']);
    });
    client.on('session', (accept) => {
      accept().on('exec', (open, _deny, { command }) => {
        commands.push(command);
        const channel = open();
        channel.on('error', () => {});
        if (command === 'wait') return;
        channel.write(command === 'long' ? 'x'.repeat(20000) : 'ready\n');
        channel.stderr.write('warning\n');
        channel.exit(command === 'fail' ? 1 : 0);
        channel.end();
      });
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    for (const client of clients) client.end();
    server.close();
  });
  const address = 'deploy@127.0.0.1:' + server.address().port;
  const { fingerprint } = await local.call('sshFingerprint', { address });
  assert.match(fingerprint, /^SHA256:/);
  const connect = (login = { password }, pin = fingerprint) =>
    local.call('sshConnect', { address, fingerprint: pin, login });
  const context = { agent: { id: 'test' }, signal: new AbortController().signal };
  const tool = async (name, args = {}, signal = context.signal) =>
    JSON.parse(await local.tools.get('multi_server_' + name).execute(args, { ...context, signal }));
  return { local, address, key, password, connect, attempts, commands, tool, context };
}

test('SSH verifies the host before login and saves only authenticated servers', async (t) => {
  const { local, connect, attempts, commands } = await setup(t);
  assert.equal((await connect(undefined, 'SHA256:' + 'A'.repeat(43))).error, 'sshHostKey');
  assert.deepEqual(attempts, []);
  assert.equal((await connect({ password: randomUUID() })).error, 'sshAuth');
  assert.deepEqual((await local.call('list')).ssh, []);
  for (const address of [
    'deploy@host:0',
    '-p@host:22',
    'user@host;bad',
    'ssh://user:pass@host',
    'user@host:65536',
    'ssh://host',
  ]) {
    assert.equal((await local.call('sshFingerprint', { address })).error, 'sshAddress');
  }
  assert.deepEqual(commands, []);
});

test('SSH targets survive restart, require approval and expose no credentials or HTTP shell', async (t) => {
  const { local, address, password, connect, commands, tool, context } = await setup(t);
  const { id } = await connect();
  assert.ok(id);
  await local.restart();
  const listing = await tool('list');
  assert.deepEqual(listing, [{ id, type: 'ssh', address }]);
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
  assert.deepEqual(commands, ['fail']);
  const result = await tool('ssh', { server: id, command: 'long' });
  assert.equal(result.stdout.length, 16000);
  assert.equal(result.truncated, true);
  await local.call('sshRemove', { id });
  assert.equal((await approve()).kind, 'deny');
  assert.equal((await tool('ssh', args)).error, 'missing');
  assert.deepEqual(await tool('list'), []);
});

test('private keys support reconnect and cancelling a command closes the channel', async (t) => {
  const { local, connect, key, commands, tool } = await setup(t);
  const { id } = await connect({ privateKey: key.private, password: '' });
  assert.ok(id);
  assert.ok((await local.call('sshTest', { id })).fingerprint);
  const controller = new AbortController();
  const running = tool('ssh', { server: id, command: 'wait' }, controller.signal);
  await waitFor(() => commands.length === 1);
  controller.abort();
  await assert.rejects(running, { name: 'AbortError' });
  assert.equal((await tool('ssh', { server: id, command: 'ok' })).exitCode, 0);
});
