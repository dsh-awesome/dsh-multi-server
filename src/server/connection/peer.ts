import { WebSocket } from 'ws';

import {
  isErrorCode,
  socketPath,
  type ErrorCode,
  type RemoteCommand,
  type RemoteReply,
  type Status,
} from '../../shared';
import { check, errorCode, ServerError } from '../errors';
import {
  frame,
  handshakeTimeout,
  heartbeat,
  maxPayload,
  maxRequest,
  nonce,
  proof,
  send,
  validReply,
  verify,
} from './protocol';

interface Identity {
  id: string;
  name: string;
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

export class Peer {
  status: Status = 'offline';
  private socket?: WebSocket;
  private timer?: NodeJS.Timeout;
  private delay = 1000;
  private sequence = 0;
  private readonly pending = new Map<number, Pending>();
  private disposed = false;
  private pinnedId?: string;

  constructor(
    readonly address: string,
    private readonly key: string,
    private readonly localId: string,
    expectedId?: string,
  ) {
    this.pinnedId = expectedId;
  }

  async connect(): Promise<Identity> {
    check(!this.disposed, 'offline');
    check(!this.socket, 'busy');
    clearTimeout(this.timer);
    this.status = 'connecting';
    const endpoint = this.address.replace(/^http/, 'ws') + socketPath;
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(endpoint, {
        handshakeTimeout,
        maxPayload,
        perMessageDeflate: false,
        followRedirects: false,
      });
      this.socket = socket;
      let failure: ErrorCode = 'offline';
      let remoteId = '';
      let challenge = '';
      const reply = nonce();
      const timeout = setTimeout(() => socket.terminate(), handshakeTimeout);
      socket.on('error', () => socket.terminate());
      socket.on('message', (data) => {
        try {
          const message = frame(data);
          if (this.status === 'online') return this.receive(message);
          if (!remoteId) {
            check(message.version === 1 && typeof message.id === 'string' && /^[0-9a-f-]{36}$/.test(message.id));
            check(typeof message.challenge === 'string' && /^[a-f0-9]{64}$/.test(message.challenge));
            check(message.id !== this.localId, 'self');
            check(!this.pinnedId || this.pinnedId === message.id, 'unauthorized');
            remoteId = message.id;
            challenge = message.challenge;
            send(socket, { reply, signature: proof(this.key, 'client', challenge, reply, remoteId) });
            return;
          }
          verify(message.signature, proof(this.key, 'server', challenge, reply, remoteId));
          check(typeof message.name === 'string' && message.name.length <= 255);
          clearTimeout(timeout);
          this.status = 'online';
          this.delay = 1000;
          this.pinnedId = remoteId;
          heartbeat(socket);
          resolve({ id: remoteId, name: message.name });
        } catch (error) {
          failure = errorCode(error);
          socket.terminate();
        }
      });
      socket.once('close', (code) => {
        clearTimeout(timeout);
        if (code === 4001) failure = 'unauthorized';
        this.socket = undefined;
        this.status = failure === 'unauthorized' ? 'unauthorized' : 'offline';
        reject(new ServerError(failure));
        for (const call of this.pending.values()) {
          clearTimeout(call.timer);
          call.reject(new ServerError('offline'));
        }
        this.pending.clear();
        if (!this.disposed && this.pinnedId && this.status !== 'unauthorized') {
          this.timer = setTimeout(() => this.start(), this.delay);
          this.timer.unref();
          this.delay = Math.min(30000, this.delay * 2);
        }
      });
    });
  }

  private receive({ id, error, value }: { id: number; error?: unknown; value?: unknown }) {
    const call = this.pending.get(id);
    if (!call) return;
    clearTimeout(call.timer);
    this.pending.delete(id);
    if (error) call.reject(new ServerError(isErrorCode(error) ? error : 'operation'));
    else call.resolve(value);
  }

  start() {
    void this.connect().catch(() => {
      /* The close handler schedules reconnection. */
    });
  }

  async call<C extends RemoteCommand>(command: C): Promise<RemoteReply[C['action']]> {
    const socket = this.socket;
    check(socket && this.status === 'online', this.status === 'unauthorized' ? 'unauthorized' : 'offline');
    check(command && ['catalog', 'read', 'send', 'cancel'].includes(command.action));
    check(this.pending.size < 8, 'busy');
    const id = ++this.sequence;
    send(socket, { id, command }, maxRequest);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ServerError('timeout'));
      }, 20000);
      this.pending.set(id, {
        timer,
        reject,
        resolve(value) {
          if (validReply<C['action']>(command.action, value)) resolve(value);
          else reject(new ServerError('invalid'));
        },
      });
    });
  }

  close() {
    this.disposed = true;
    clearTimeout(this.timer);
    this.socket?.terminate();
  }
}
