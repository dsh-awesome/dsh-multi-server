import type { AddressInfo, Server } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from 'ssh2';

import {
  canConfigure,
  dshVersions,
  historyWindow,
  release,
  sampleInterval,
  setupFor,
  share,
  signingIn,
  validChange,
  validRevision,
  validSettings,
  type BridgeCall,
  type ErrorCode,
  type InspectOptions,
  type Job,
  type Maintenance,
  type RemoteCommand,
  type RemoteReply,
  type Sample,
  type SetupIntent,
  type Snapshot,
} from '../../shared';
import type { SavedServer } from '../config/settings';
import { check, errorCode, ServerError } from '../errors';
import { install, readConfig } from './install';
import { monitorCommand, parseSample, type Counters } from './monitor';
import { call, identify } from './remote';
import { dial, execute, tunnel } from './ssh';
import { forwardStream } from './streams';

export class Device {
  private readonly lifetime = new AbortController();
  private connection?: Promise<Client>;
  private timer?: NodeJS.Timeout;
  private retryDelay = sampleInterval;
  private failure?: ErrorCode;
  private history: Sample[] = [];
  private previous?: Counters;
  private endpoint?: Awaited<ReturnType<typeof identify>>;
  private identified = 0;
  private last?: { at: number; snapshot: Snapshot };
  private checking?: Promise<Snapshot>;
  private job?: Job;
  private finished = 0;
  private callback?: Server;

  constructor(
    private server: SavedServer,
    private localId: string,
  ) {}

  private async open() {
    const client = await dial(this.server.address, this.lifetime.signal, this.server);
    client.once('close', () => this.reset());
    return client;
  }

  private reset() {
    this.closeCallback();
    this.connection = undefined;
    this.endpoint = undefined;
    this.previous = undefined;
    this.last = undefined;
  }

  private async use<T>(work: (client: Client) => Promise<T>) {
    this.lifetime.signal.throwIfAborted();
    const client = await (this.connection ??= this.open().catch((error) => {
      this.reset();
      throw error;
    }));
    return work(client);
  }

  async verify() {
    await this.use(async () => {});
  }

  private async sample(client: Client): Promise<Snapshot> {
    const previous = this.last && Date.now() - this.last.at < 10000 ? this.previous : undefined;
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(6000)]);
    const result = await execute(client, monitorCommand(!previous), signal);
    const { resources, dsh, next, path, deployment } = parseSample(result.stdout, previous);
    this.previous = next;
    if (!path) {
      this.endpoint = undefined;
      return { resources, dsh, deployment };
    }
    // Each hello opens another forwarded channel. Identity and plugin support rarely change between samples.
    if (this.endpoint?.path === path && Date.now() - this.identified < 30_000) {
      const { name, plugins, release } = this.endpoint;
      return { resources, dsh: 'ready', name, plugins, release, deployment };
    }
    try {
      const endpoint = await identify(client, path, this.localId);
      this.endpoint = endpoint;
      this.identified = Date.now();
      const { name, plugins, release } = endpoint;
      return { resources, dsh: 'ready', name, plugins, release, deployment };
    } catch (error) {
      this.endpoint = undefined;
      const code = errorCode(error);
      return { resources, deployment, dsh: code === 'self' ? 'self' : code === 'sshForward' ? 'denied' : 'inactive' };
    }
  }

  // Start only after the server has been verified and saved. Readers share the same SSH request.
  monitor() {
    void this.snapshot(true).catch(() => {
      // inspect() reports the failure until the next successful poll.
    });
  }

  private record({ cpu, memory, download, upload }: Snapshot['resources'], time: number) {
    // Management operations can request a fresh check between two scheduled samples.
    this.history = this.history.filter(
      (row) => row.time > time - historyWindow && row.time <= time - sampleInterval / 2,
    );
    this.history.push({ time, cpu, memory: memory && share(memory.used, memory.total), download, upload });
    if (this.history.length > historyWindow / sampleInterval) this.history.shift();
  }

  private snapshot(force = false) {
    if (this.checking) return this.checking;
    const started = Date.now();
    if (!force) {
      if (this.failure) return Promise.reject(new ServerError(this.failure));
      if (this.last && started - this.last.at < sampleInterval) return Promise.resolve(this.last.snapshot);
    }
    clearTimeout(this.timer);
    this.checking = this.use((client) => this.sample(client))
      .then((snapshot) => {
        this.lifetime.signal.throwIfAborted();
        const at = Date.now();
        this.record(snapshot.resources, at);
        this.last = { at, snapshot };
        this.failure = undefined;
        this.retryDelay = sampleInterval;
        return snapshot;
      })
      .catch((error) => {
        this.last = undefined;
        this.failure = errorCode(error);
        this.retryDelay = Math.min(this.retryDelay * 2, 60_000);
        throw error;
      })
      .finally(() => {
        this.checking = undefined;
        if (this.lifetime.signal.aborted) return;
        // A saved login can be revoked. Do not keep submitting rejected credentials unattended.
        if (this.failure && ['sshAuth', 'sshDefaults', 'sshKey', 'sshHostKey'].includes(this.failure)) return;
        const wait = this.failure ? this.retryDelay : Math.max(1000, sampleInterval - (Date.now() - started));
        this.timer = setTimeout(() => this.monitor(), wait).unref();
      });
    return this.checking;
  }

  // Operations act on what the server reports now, including plugin support.
  private verified() {
    this.identified = 0;
    return this.snapshot(true);
  }

  async inspect({ history, retry }: InspectOptions = {}): Promise<Snapshot> {
    const snapshot = await (retry && this.failure ? this.verified() : this.snapshot());
    const job = this.job?.state === 'running' || Date.now() - this.finished <= 120000 ? this.job : undefined;
    return { ...snapshot, job, history: history ? this.history : undefined };
  }

  async dshConfig() {
    check(canConfigure(await this.verified()), 'configRead');
    check(this.job?.state !== 'running', 'busy');
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(15000)]);
    return this.use((client) => readConfig(client, signal));
  }

  // A download can outlive the settings page and the HTTP request. Keep one job per saved connection.
  async manage(intent: Maintenance) {
    check(intent && typeof intent === 'object');
    const plugin = 'name' in intent;
    if (plugin) check(validChange(intent));
    else if (intent.kind === 'installDsh' || intent.kind === 'configureDsh') {
      check(validSettings(intent.options));
      if (intent.kind === 'configureDsh') check(validRevision(intent.revision));
      const { version } = intent.options;
      if (version !== undefined || intent.kind === 'installDsh') check(version && dshVersions.includes(version));
    }
    const snapshot = await this.verified();
    check(this.job?.state !== 'running', 'busy');
    if (plugin) check(snapshot.dsh === 'ready' && snapshot.plugins, 'unavailable');
    else if (intent.kind === 'configureDsh') check(canConfigure(snapshot), 'configRead');
    else check(intent.kind && intent.kind === setupFor(snapshot));

    const job: Job = { kind: intent.kind, state: 'running', started: Date.now() };
    this.job = job;
    const operation = plugin
      ? this.remote({
          action: 'pluginChange',
          change: { kind: intent.kind, name: intent.name, version: intent.version },
        })
      : this.setup(intent, snapshot.deployment);
    void operation.then(
      (state) => {
        this.finished = Date.now();
        this.job = { ...job, state };
      },
      (error) => {
        this.finished = Date.now();
        this.job = { ...job, state: 'failed', error: errorCode(error) };
      },
    );
    return job;
  }

  private async setup(intent: SetupIntent, deployment: Snapshot['deployment']) {
    const { kind } = intent;
    const signal = AbortSignal.any([
      this.lifetime.signal,
      AbortSignal.timeout(kind === 'installDsh' || kind === 'configureDsh' ? 1200000 : 600000),
    ]);
    await this.use((client) => install(client, intent, deployment, signal));
    // oneclick checks service readiness and the worker verifies the saved settings even without a bridge.
    if (kind === 'configureDsh') return 'applied' as const;
    // Verify the actual SSH socket, not just a successful CLI exit or systemd start.
    for (let attempt = 0; attempt < 15; attempt++) {
      await delay(1000, undefined, { signal });
      const next = await this.verified();
      if (next.dsh === 'ready' && (kind === 'updateBridge' ? next.release === release : next.plugins !== undefined))
        return 'applied' as const;
      if (kind === 'installDsh' && next.dsh === 'denied') return 'access-required' as const;
      check(next.dsh !== 'denied', 'sshForward');
    }
    if (kind === 'installBridge' || kind === 'updateBridge') return 'restart-required' as const;
    throw new ServerError('service');
  }

  private async target() {
    if (!this.endpoint) await this.inspect();
    const endpoint = this.endpoint;
    check(endpoint, 'offline');
    return endpoint;
  }

  async stream(command: BridgeCall, socket: import('ws').WebSocket) {
    const endpoint = await this.target();
    return this.use((client) => forwardStream(client, endpoint, command, socket));
  }

  async remote<C extends RemoteCommand>(command: C, data?: AsyncIterable<Uint8Array>) {
    const endpoint = await this.target();
    if (command.action !== 'account') return this.use((client) => call(client, endpoint, command, data));
    return this.use(async (client) => {
      let next: RemoteCommand = command;
      // The browser returns to a loopback origin, which reaches the remote DSH through this tunnel.
      if ('change' in command && command.change === 'signIn') {
        const { callback } = await call(client, endpoint, { action: 'account' });
        check(callback, 'signIn');
        this.closeCallback();
        this.callback = await tunnel(client, callback);
        next = { ...command, origin: 'http://127.0.0.1:' + (this.callback.address() as AddressInfo).port };
      }
      const account = await call(client, endpoint, next as Extract<RemoteCommand, { action: 'account' }>);
      if (!signingIn(account)) this.closeCallback();
      return account as RemoteReply[C['action']];
    });
  }

  private closeCallback() {
    this.callback?.close();
    this.callback = undefined;
  }

  exec(command: string, signal: AbortSignal, input?: string) {
    const stop = AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(600000)]);
    return this.use((client) => execute(client, command, stop, input));
  }

  close() {
    clearTimeout(this.timer);
    this.lifetime.abort();
    this.history = [];
    this.reset();
  }
}
