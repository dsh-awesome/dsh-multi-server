import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createConnection } from 'node:net';
import { randomUUID } from 'node:crypto';
import ssh2 from 'ssh2';

import { apply } from '../dist/index.js';

export async function host(t) {
  const base = mkdtempSync('/tmp/dsh-');
  const dir = base + '/profiles/web';
  let api, grant, guard;
  const disposers = [];
  const dispose = () => disposers.splice(0).forEach((stop) => stop());
  const tools = new Map();
  const workspace = { id: 'workspace', title: 'Project', path: '/project', sessionIds: [] };
  const workspaces = [workspace];
  const ungrouped = [];
  const session = { prompts: [], running: false };
  const archivedSessionIds = [];
  const directories = [];
  const text = (value) => ({ type: 'text', text: value });
  const record = (seq, type, data) => ({ event: { seq, time: seq * 1000, type, data } });

  const controller = {
    list: async () => ({
      items: workspaces
        .flatMap((item) => item.sessionIds)
        .map((sessionId) => ({
          sessionId,
          running: session.running,
          updatedAt: 42,
          projections: { values: { title: 'Test' } },
        }))
        .concat(ungrouped),
    }),
    resolveAgent: async () => ({ agent: {} }),
    projections: async () => ({ asOfSeq: 0, values: {} }),
    create: async ({ workspaceId, sessionId }) => {
      workspaces.find((item) => item.id === workspaceId).sessionIds.push(sessionId);
      return { sessionId };
    },
    prompt: async (input) => {
      session.prompts.push(input);
    },
    cancel: () => {
      session.running = false;
    },
    attachment: async ({ attachment }) => ({ attachment, data: 'AAAA' }),
    state: async () => ({ pendingInput: [], running: session.running, queue: [] }),
    events: async ({ beforeSeq }) => ({
      records: [
        ...(session.malformed ? [{ event: { seq: 7, time: NaN, type: 'turn/start', data: { turn: 2 } } }] : []),
        ...(session.image
          ? [
              record(7, 'user/message', {
                source: { kind: 'user' },
                content: [{ type: 'image', attachment: session.image }],
              }),
            ]
          : []),
        record(6, 'assistant/message', {
          message: { source: { kind: 'llm', provider: 'example', model: 'example' }, content: [text('Done')] },
        }),
        record(5, 'tool/result', { message: { source: { callId: 'cmd' }, content: [text('hidden')] } }),
        record(4, 'tool/call', { callId: 'cmd', name: 'shell', arguments: 'hidden' }),
        record(3, 'assistant/message', {
          message: {
            content: [
              { type: 'reasoning', text: '<signature>hidden</signature>\nCheck the service.' },
              { type: 'reasoning', text: '<signature>hidden' },
              { type: 'tool-call', id: 'cmd', name: 'shell', arguments: 'hidden' },
            ],
          },
        }),
        record(2, 'user/message', { source: { kind: 'runtime-context' }, content: [text('hidden')] }),
        record(1, 'user/message', { source: { kind: 'user' }, content: [text('Hello')] }),
      ].filter(({ event }) => beforeSeq === undefined || event.seq < beforeSeq),
      hasMore: false,
    }),
  };

  const services = new Map();
  const ctx = {
    get: (name) => services.get(name),
    provide(name, service) {
      services.set(name, service);
    },
    profileContext: { dir },
    webServer: { protocol: 'http:', host: '0.0.0.0', registerUpgrade: () => () => {} },
    credentials: {
      modifyRecord: async (_key, mutate) => {
        grant = (await mutate(grant)) ?? grant;
        assert.deepEqual(JSON.parse(JSON.stringify(grant)), grant);
        return grant;
      },
    },
    connection: {
      fetch: {
        register(value) {
          api = value;
        },
      },
    },
    directoryPicker: { capability: () => ({ kind: 'browse' }) },
    directoryPickerController: {
      list: async (path) => ({ path, entries: [], crumbs: [] }),
      async createDirectory(path, name) {
        const target = path + '/' + name;
        if (directories.includes(target) || workspaces.some((item) => item.path === target)) {
          throw { code: 'directory-picker/exists' };
        }
        directories.push(target);
        return target;
      },
    },
    workspaceController: {
      async create({ path }) {
        const existing = workspaces.find((item) => item.path === path);
        const item = existing ?? { id: randomUUID(), title: path.split('/').at(-1), path, sessionIds: [] };
        if (!existing) workspaces.unshift(item);
        return { workspace: { workspaceId: item.id, title: item.title, path }, created: !existing };
      },
      async rename({ workspaceId, title }) {
        const item = workspaces.find((row) => row.id === workspaceId);
        if (workspaces.some((row) => row !== item && row.title === title)) throw { code: 'workspace/name-conflict' };
        item.title = title;
        return { workspace: { workspaceId, title, path: item.path } };
      },
      async insertBefore({ workspaceId, beforeWorkspaceId }) {
        const item = workspaces.find((row) => row.id === workspaceId);
        const anchor = workspaces.find((row) => row.id === beforeWorkspaceId);
        if (!item || (beforeWorkspaceId && !anchor)) throw { code: 'workspace/not-found' };
        if (item !== anchor) {
          workspaces.splice(workspaces.indexOf(item), 1);
          workspaces.splice(anchor ? workspaces.indexOf(anchor) : workspaces.length, 0, item);
        }
        return { workspaceIds: workspaces.map((row) => row.id) };
      },
      async archiveAllSessions({ workspaceId }) {
        const item = workspaces.find((row) => row.id === workspaceId);
        const newlyArchivedSessionIds = item.sessionIds.filter((id) => !archivedSessionIds.includes(id));
        if (session.running && newlyArchivedSessionIds.length)
          throw { code: 'workspace/sessions-active', details: { sessions: newlyArchivedSessionIds } };
        archivedSessionIds.push(...newlyArchivedSessionIds);
        return { archivedSessionIds, newlyArchivedSessionIds };
      },
      async delete({ workspaceId }) {
        const index = workspaces.findIndex((row) => row.id === workspaceId);
        if (index < 0) throw { code: 'workspace/not-found' };
        const [removed] = workspaces.splice(index, 1);
        for (const sessionId of removed.sessionIds)
          ungrouped.push({ sessionId, running: session.running, updatedAt: 42 });
        return { deleted: true };
      },
    },
    typertGateway: { invokeRpc: async (endpoint, { args }) => ({ ok: true, value: { endpoint, args } }) },
    workspaceRegistry: { list: () => workspaces, archivedSessionIds },
    modelController: { catalog: async () => ({ groups: [] }) },
    permissionPresets: { catalog: () => ({ options: [] }) },
    commands: { list: () => [] },
    sessionController: controller,
    effect(callback) {
      disposers.push(callback());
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

  t.after(() => {
    dispose();
    rmSync(base, { recursive: true, force: true });
  });
  await apply(ctx);
  const address = 'http://127.0.0.1';

  function control(body, headers = { 'Content-Type': 'application/json', 'X-DSH-Multi-Server': '1' }) {
    return api.fetch(new Request(address + api.path, { method: 'POST', headers, body: JSON.stringify(body) }));
  }

  async function call(action, args = {}) {
    const response = await control({ action, ...args });
    return response.json();
  }

  return {
    get record() {
      return grant;
    },
    services,
    socket: dir + '/.dsh-multi-server/control.sock',
    call,
    async connect(target) {
      const { connect } = await setup(t, this, target);
      const { id } = await connect();
      assert.ok(id);
      return (command) => call('remote', { id, command });
    },
    session,
    workspace,
    workspaces,
    ungrouped,
    archivedSessionIds,
    directories,
    web: ctx.webServer,
    get guard() {
      return guard;
    },
    tools,
    control,
    close() {
      dispose();
    },
    async restart() {
      this.close();
      await apply(ctx);
    },
  };
}

const { Server, utils } = ssh2;

// ssh2 occasionally generates an ed25519 key it cannot parse back.
function keyPair() {
  for (;;) {
    const pair = utils.generateKeyPairSync('ed25519');
    if (!(utils.parseKey(pair.private) instanceof Error)) return pair;
  }
}

export async function setup(t, local, remote) {
  local ??= await host(t);
  const password = randomUUID();
  const key = keyPair();
  const userKey = utils.parseKey(key.public);
  const hostKey = keyPair();
  const commands = [];
  const attempts = [];
  const clients = new Set();
  const sample = { requests: 0, streams: 0, deny: false };
  const server = new Server({ ident: 'OpenSSH_9.6', hostKeys: [hostKey.private] }, (client) => {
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
    client.on('openssh.streamlocal', (accept, reject, { socketPath }) => {
      sample.streams++;
      if (sample.deny || !remote || String(socketPath) !== remote.socket) return reject();
      const upstream = createConnection(remote.socket);
      upstream.once('connect', () => {
        const stream = accept();
        stream.on('error', () => upstream.destroy());
        stream.on('close', () => upstream.destroy());
        stream.pipe(upstream).pipe(stream);
      });
      upstream.on('error', () => reject());
    });
    client.on('tcpip', (accept, reject, { destIP, destPort }) => {
      const upstream = createConnection(destPort, destIP);
      upstream.once('connect', () => {
        const stream = accept();
        stream.on('error', () => upstream.destroy());
        stream.on('close', () => upstream.destroy());
        stream.pipe(upstream).pipe(stream);
      });
      upstream.on('error', () => reject());
    });
    client.on('session', (accept) => {
      accept().on('exec', (open, deny, { command }) => {
        const monitoring = command.startsWith("sh -s <<'DSH_MONITOR'");
        if (monitoring) {
          sample.monitor = command;
          sample.requests++;
          if (sample.offline) return deny();
        }
        const channel = open();
        channel.on('error', () => {});
        if (monitoring) {
          const reply = () => {
            channel.write(
              (command.includes('sleep 0.3')
                ? 'cpu 20 0 10 70 0 0 0 0\nnet 500 50\nuptime 100\nbegin\ncpu 35 0 20 145 0 0 0 0\nnet 5500 1050\nuptime 105\n'
                : 'begin\ncpu 65 0 30 205 0 0 0 0\nnet 9500 1650\nuptime 107\n') +
                'memory 512 128\ndisk 100 50 50\ncores 2\n' +
                (sample.output ?? (remote ? 'socket ' + remote.socket + '\ndsh inactive\n' : 'dsh absent\n')),
            );
            channel.exit(0);
            channel.end();
          };
          if (sample.hold) {
            void sample.hold.then(reply);
            return;
          }
          return reply();
        }
        commands.push(command);
        if (command.includes('DSH_ROOT_READY') && sample.elevate) return sample.elevate(channel);
        if (command.includes('python3 -I -B -') && sample.install) {
          let input = '';
          channel.setEncoding('utf8').on('data', (chunk) => (input += chunk));
          channel.on('end', () => sample.install(input, channel));
          return;
        }
        if (command === 'wait') return;
        if (command === 'cat') {
          channel.on('data', (chunk) => channel.write(chunk));
          channel.on('end', () => {
            channel.exit(0);
            channel.end();
          });
          return;
        }
        channel.write(command === 'long' ? 'x'.repeat(20000) : command === 'huge' ? 'x'.repeat(600000) : 'ready\n');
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
  if (remote) remote.address = address;
  const { fingerprint } = await local.call('sshFingerprint', { address });
  assert.match(fingerprint, /^SHA256:/);
  const connect = (login = { password }, pin = fingerprint) =>
    local.call('sshConnect', { address, fingerprint: pin, login });
  return { clients, sample, local, address, fingerprint, key, password, connect, attempts, commands };
}
