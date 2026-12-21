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
  validSettings,
  type BridgeCall,
  type Elevation,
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
import type { DshAccess, SavedServer } from '../config/settings';
import { check, errorCode, ServerError } from '../errors';
import { asRoot, fileReader, relay, RelayUnavailable } from './elevation';
import { install, readConfig } from './install';
import { monitorCommand, parseSample, type Counters } from './monitor';
import { call, identify } from './remote';
import { abortReason, dial, execute, tunnel } from './ssh';
import { forwardStream } from './streams';

function wait<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortReason(signal));
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}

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
  private server: Omit<SavedServer, 'access'>;
  private accessLifetime = new AbortController();
  private access?: DshAccess;
  private accessFailed = false;

  constructor(
    { access, ...server }: SavedServer,
    private localId: string,
    private saveAccess: (access?: DshAccess) => Promise<void>,
  ) {
    this.server = server;
    this.access = access;
  }

  private async remember(access?: DshAccess) {
    if (access?.elevation) {
      const { method, password } = access.elevation;
      access = { user: access.user, elevation: { method, password } };
    }
    await this.saveAccess(access);
    this.accessLifetime.abort();
    this.accessLifetime = new AbortController();
    this.closeCallback();
    this.access = access;
    this.accessFailed = false;
    this.endpoint = undefined;
    this.identified = 0;
    this.last = undefined;
  }

  private async authorized<T>(access: DshAccess | undefined, work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (
        !this.accessFailed &&
        access &&
        access === this.access &&
        ['sudo', 'sudoAuth', 'rootAuth'].includes(errorCode(error))
      ) {
        this.accessFailed = true;
        await this.remember();
      }
      throw error;
    }
  }

  private viaService = (client: Client) => {
    const access = this.access;
    check(access && !this.accessFailed, 'access');
    return this.authorized(access, () => relay(client, { ...access }, this.accessLifetime.signal));
  };

  private saved(user: Snapshot['runAs']) {
    return !this.accessFailed && user && this.access?.user === user ? this.access : undefined;
  }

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

  private async use<T>(work: (client: Client) => Promise<T>, signal?: AbortSignal) {
    this.lifetime.signal.throwIfAborted();
    if (signal?.aborted) throw abortReason(signal);
    const client = await wait(
      (this.connection ??= this.open().catch((error) => {
        this.reset();
        throw error;
      })),
      signal,
    );
    this.lifetime.signal.throwIfAborted();
    if (signal?.aborted) throw abortReason(signal);
    return work(client);
  }

  async verify() {
    await this.use(async () => {});
  }

  private async sample(client: Client): Promise<Snapshot> {
    const previous = this.last && Date.now() - this.last.at < 10000 ? this.previous : undefined;
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(6000)]);
    const result = await execute(client, monitorCommand(!previous), signal);
    const { dsh, next, path: direct, ...status } = parseSample(result.stdout, previous);
    this.previous = next;
    const path = direct ?? (dsh === 'denied' && this.saved(status.runAs) ? this.viaService : undefined);
    if (!path) {
      this.endpoint = undefined;
      return { ...status, dsh };
    }
    // Each hello opens another forwarded channel. Identity and plugin support rarely change between samples.
    if (this.endpoint?.path === path && Date.now() - this.identified < 30_000) {
      const { name, plugins, release } = this.endpoint;
      return { ...status, dsh: 'ready', name, plugins, release };
    }
    if (!direct && Date.now() - this.identified < 30_000 && this.last?.snapshot.runAs === status.runAs) {
      const state = this.last?.snapshot.dsh;
      if (state === 'inactive' || state === 'missing' || state === 'unknown') return { ...status, dsh: state };
    }
    const lifetime = this.accessLifetime;
    try {
      const endpoint = await identify(client, path, this.localId);
      if (!direct) check(lifetime === this.accessLifetime, 'access');
      this.endpoint = endpoint;
      this.identified = Date.now();
      const { name, plugins, release } = endpoint;
      return { ...status, dsh: 'ready', name, plugins, release };
    } catch (error) {
      this.endpoint = undefined;
      const code = errorCode(error);
      if (!direct && lifetime === this.accessLifetime) this.identified = Date.now();
      if (error instanceof RelayUnavailable) return { ...status, dsh: error.state };
      if (code === 'self') return { ...status, dsh: 'self' };
      if (!direct)
        return { ...status, dsh: ['sudo', 'sudoAuth', 'rootAuth', 'access'].includes(code) ? 'denied' : 'unknown' };
      return { ...status, dsh: code === 'sshForward' ? 'unknown' : 'inactive' };
    }
  }

  // Start only after the server has been verified and saved.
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

  private verified() {
    this.identified = 0;
    return this.snapshot(true);
  }

  async inspect({ history, retry }: InspectOptions = {}): Promise<Snapshot> {
    const snapshot = await (retry && this.failure ? this.verified() : this.snapshot());
    const job = this.job?.state === 'running' || Date.now() - this.finished <= 120000 ? this.job : undefined;
    return { ...snapshot, job, history: history ? this.history : undefined };
  }

  async dshConfig(elevation?: Elevation) {
    const snapshot = await this.verified();
    check(canConfigure(snapshot), 'configRead');
    check(this.job?.state !== 'running', 'busy');
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(15000)]);
    const saved = elevation ? undefined : this.saved(snapshot.runAs);
    const { config, authenticated } = await this.authorized(saved, () =>
      this.use((client) => readConfig(client, signal, elevation ?? saved?.elevation)),
    );
    if (!saved && (authenticated || snapshot.dsh === 'denied'))
      await this.remember(authenticated && elevation ? { user: config.user, elevation } : { user: config.user });
    return config;
  }

  // A download can outlive the settings page and the HTTP request. Keep one job per saved connection.
  async manage(intent: Maintenance, elevation?: Elevation) {
    check(intent && typeof intent === 'object');
    const plugin = 'name' in intent;
    if (elevation !== undefined) check(!plugin);
    if (plugin) check(validChange(intent));
    else if (intent.kind === 'installDsh' || intent.kind === 'configureDsh') {
      check(validSettings(intent.options));
      const { version } = intent.options;
      if (version !== undefined || intent.kind === 'installDsh') check(version && dshVersions.includes(version));
    }
    const snapshot = await this.verified();
    check(this.job?.state !== 'running', 'busy');
    if (plugin) check(snapshot.dsh === 'ready' && snapshot.plugins, 'unavailable');
    else if (intent.kind === 'configureDsh') check(canConfigure(snapshot), 'configRead');
    else {
      check(intent.kind && intent.kind === setupFor(snapshot));
    }

    const job: Job = { kind: intent.kind, state: 'running', started: Date.now() };
    this.job = job;
    const operation = plugin
      ? this.remote({
          action: 'pluginChange',
          change: { kind: intent.kind, name: intent.name, version: intent.version },
        })
      : this.setup(intent, snapshot, elevation);
    void operation.then(
      (state) => {
        this.finished = Date.now();
        this.job = { ...job, state };
      },
      (error) => {
        this.finished = Date.now();
        const detail = error instanceof ServerError ? error.detail : undefined;
        this.job = { ...job, state: 'failed', error: errorCode(error), ...(detail ? { detail } : {}) };
      },
    );
    return job;
  }

  private async setup(intent: SetupIntent, snapshot: Snapshot, elevation?: Elevation) {
    const { kind } = intent;
    const signal = AbortSignal.any([
      this.lifetime.signal,
      AbortSignal.timeout(kind === 'installDsh' || kind === 'configureDsh' ? 1200000 : 600000),
    ]);
    if (kind === 'grantAccess') {
      const access: DshAccess = { user: intent.user };
      if (elevation) access.elevation = elevation;
      try {
        await this.use((client) => identify(client, (ssh) => relay(ssh, access, this.lifetime.signal), this.localId));
      } catch (error) {
        if (!(error instanceof RelayUnavailable)) throw error;
      }
      await this.remember(access);
      return 'applied' as const;
    }
    const saved = elevation ? undefined : this.saved(snapshot.runAs);
    const credential = elevation ?? saved?.elevation;
    const authenticated = await this.authorized(saved, () =>
      this.use((client) => install(client, intent, snapshot.deployment, signal, credential, !!saved)),
    );
    const configuring = kind === 'installDsh' || kind === 'configureDsh';
    const user = configuring ? intent.options.user : snapshot.runAs;
    if (user && user !== saved?.user && (configuring || authenticated))
      await this.remember(authenticated && credential ? { user, elevation: credential } : { user });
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

  private async target(signal?: AbortSignal) {
    if (signal?.aborted) throw abortReason(signal);
    if (!this.endpoint) await wait(this.inspect(), signal);
    if (signal?.aborted) throw abortReason(signal);
    const endpoint = this.endpoint;
    check(endpoint, 'offline');
    return endpoint;
  }

  async stream(command: BridgeCall, socket: import('ws').WebSocket) {
    const endpoint = await this.target();
    return this.use((client) => forwardStream(client, endpoint, command, socket));
  }

  async remote<C extends RemoteCommand>(command: C, data?: AsyncIterable<Uint8Array>, signal?: AbortSignal) {
    const stop = signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal;
    const endpoint = await this.target(stop);
    if (command.action !== 'account') return this.use((client) => call(client, endpoint, command, data, stop), stop);
    return this.use(async (client) => {
      let next: RemoteCommand = command;
      // The browser returns to a loopback origin, which reaches the remote DSH through this tunnel.
      if ('change' in command && command.change === 'signIn') {
        const { callback } = await call(client, endpoint, { action: 'account' }, undefined, stop);
        check(callback, 'signIn');
        this.closeCallback();
        this.callback = await tunnel(client, callback);
        next = { ...command, origin: 'http://127.0.0.1:' + (this.callback.address() as AddressInfo).port };
      }
      const account = await call(
        client,
        endpoint,
        next as Extract<RemoteCommand, { action: 'account' }>,
        undefined,
        stop,
      );
      if (!signingIn(account)) this.closeCallback();
      return account as RemoteReply[C['action']];
    }, stop);
  }

  private closeCallback() {
    this.callback?.close();
    this.callback = undefined;
  }

  async readFile(file: string, signal: AbortSignal, elevation?: Elevation) {
    const saved = elevation || this.accessFailed || !this.access?.elevation ? undefined : this.access;
    const stop = AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(25000)]);
    const input = fileReader(file);
    const result = await this.authorized(saved, () =>
      this.use((client) => asRoot(client, stop, input, elevation ?? saved?.elevation), stop),
    );
    check(!result.truncated && result.exitCode !== 2, 'limit');
    check(result.exitCode === 0, 'operation');
    return result.stdout;
  }

  exec(command: string, signal: AbortSignal, input?: string) {
    const stop = AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(600000)]);
    return this.use((client) => execute(client, command, stop, input), stop);
  }

  close() {
    clearTimeout(this.timer);
    this.lifetime.abort(new ServerError('sshOffline'));
    this.accessLifetime.abort();
    this.history = [];
    this.reset();
  }
}
