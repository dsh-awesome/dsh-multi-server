export const name = 'dsh-multi-server';
export const apiPath = '/api/dsh-multi-server';
export const socketPath = '/dsh-multi-server/connect';
export const messageLimit = 16000;

export type Status = 'connecting' | 'online' | 'offline' | 'unauthorized';

export interface Server {
  id: string;
  name: string;
  address: string;
  status: Status;
}

export interface SshServer {
  id: string;
  address: string;
  fingerprint: string;
}

export interface SshLogin {
  password: string;
  privateKey?: string;
}

export interface Dashboard {
  servers: Server[];
  ssh: SshServer[];
  enabled: boolean;
  hostname: string;
}

export interface Workspace {
  id: string;
  title: string;
  sessions: Session[];
}

export interface Session {
  id: string;
  title: string;
  updatedAt: number;
  running: boolean;
}

export interface Conversation {
  messages: { role: 'user' | 'assistant'; text: string }[];
  status: 'running' | 'idle' | 'attention' | 'failed' | 'cancelled';
  hasMore: boolean;
}

type RemoteQuery = { action: 'catalog' } | { action: 'read'; workspaceId: string; sessionId: string };

export type RemoteCommand =
  | RemoteQuery
  | { action: 'cancel'; workspaceId: string; sessionId: string }
  | { action: 'send'; workspaceId: string; sessionId?: string; requestId: string; text: string };

export interface RemoteReply {
  catalog: Workspace[];
  read: Conversation;
  send: { sessionId: string };
  cancel: { sessionId: string };
}

export type Query = { action: 'list' } | { action: 'remote'; id: string; command: RemoteQuery };

export type Command =
  | { action: 'list' }
  | { action: 'connect'; address: string; key: string }
  | { action: 'retry' | 'remove'; id: string }
  | { action: 'remote'; id: string; command: RemoteCommand }
  | { action: 'sshFingerprint'; address: string }
  | { action: 'sshConnect'; address: string; fingerprint: string; login: SshLogin }
  | { action: 'sshTest' | 'sshRemove'; id: string }
  | { action: 'key' | 'rotate' | 'disable' };

const errors = [
  'address',
  'sshAddress',
  'sshAuth',
  'sshAgent',
  'sshHostKey',
  'sshOffline',
  'sshKey',
  'sshSecure',
  'secure',
  'key',
  'unauthorized',
  'self',
  'offline',
  'busy',
  'invalid',
  'missing',
  'timeout',
  'operation',
  'storage',
  'limit',
  'network',
] as const;
export type ErrorCode = (typeof errors)[number];

export function isErrorCode(value: unknown): value is ErrorCode {
  return errors.some((code) => code === value);
}
