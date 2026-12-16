import type { Client } from 'ssh2';

import type { BridgeCall, RemoteCommand, Snapshot } from '../../shared';
import type { SavedServer } from '../config/settings';
import { check, errorCode } from '../errors';
import { monitorCommand, parseSample, type Counters } from './monitor';
import { call, identify } from './remote';
import { dial, execute } from './ssh';

import { forwardStream } from './streams';

export class Device {
  private readonly lifetime = new AbortController();
  private connection?: Promise<Client>;
  private idle?: NodeJS.Timeout;
  private users = 0;
  private previous?: Counters;
  private endpoint?: Awaited<ReturnType<typeof identify>>;
  private last?: { at: number; snapshot: Snapshot };
  private checking?: Promise<Snapshot>;

  constructor(
    private server: SavedServer,
    private localId: string,
  ) {}

  private async open() {
    const client = await dial(this.server.address, this.lifetime.signal, this.server);
    check(typeof client !== 'string', 'sshAuth');
    client.once('close', () => this.reset());
    return client;
  }

  private reset() {
    this.connection = undefined;
    this.endpoint = undefined;
    this.previous = undefined;
    this.last = undefined;
  }

  private async use<T>(work: (client: Client) => Promise<T>) {
    this.lifetime.signal.throwIfAborted();
    clearTimeout(this.idle);
    this.users++;
    try {
      const client = await (this.connection ??= this.open().catch((error) => {
        this.reset();
        throw error;
      }));
      return await work(client);
    } finally {
      this.users--;
      if (this.users === 0 && this.connection) {
        this.idle = setTimeout(() => {
          void this.connection?.then(
            (client) => client.end(),
            () => {},
          );
        }, 20000);
        this.idle.unref();
      }
    }
  }

  async verify() {
    await this.use(async () => {});
  }

  private async sample(client: Client): Promise<Snapshot> {
    const previous = this.last && Date.now() - this.last.at < 10000 ? this.previous : undefined;
    const result = await execute(client, monitorCommand(!previous), AbortSignal.timeout(6000));
    const { resources, dsh, next, path } = parseSample(result.stdout, previous);
    this.previous = next;
    if (!path) {
      this.endpoint = undefined;
      return { resources, dsh };
    }
    try {
      const endpoint = await identify(client, path, this.localId);
      this.endpoint = endpoint;
      return { resources, dsh: 'ready', name: endpoint.name };
    } catch (error) {
      this.endpoint = undefined;
      const code = errorCode(error);
      return { resources, dsh: code === 'self' ? 'self' : code === 'sshForward' ? 'denied' : 'inactive' };
    }
  }

  inspect() {
    if (this.last && Date.now() - this.last.at < 1000) return Promise.resolve(this.last.snapshot);
    this.checking ??= this.use((client) => this.sample(client))
      .then((snapshot) => {
        this.last = { at: Date.now(), snapshot };
        return snapshot;
      })
      .finally(() => {
        this.checking = undefined;
      });
    return this.checking;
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
    return this.use((client) => call(client, endpoint, command, data));
  }

  exec(command: string, signal: AbortSignal, input?: string) {
    const stop = AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(600000)]);
    return this.use((client) => execute(client, command, stop, input));
  }

  close() {
    clearTimeout(this.idle);
    this.lifetime.abort();
    this.reset();
  }
}
