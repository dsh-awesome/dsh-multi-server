export const name = 'dsh-multi-server';
export const apiPath = '/api/dsh-multi-server';
export const streamPath = apiPath + '/stream';
export const messageLimit = 16000;

export interface Server {
  id: string;
  address: string;
  fingerprint: string;
}

export type DshStatus = 'absent' | 'missing' | 'inactive' | 'denied' | 'ready' | 'self' | 'unknown';

export interface Resources {
  system?: string;
  cores?: number;
  cpu?: number;
  memory?: { total: number; used: number; available: number };
  disk?: { total: number; used: number; available: number };
  download?: number;
  upload?: number;
  uptime?: number;
  load?: string;
}

export interface Snapshot {
  dsh: DshStatus;
  resources: Resources;
  name?: string;
}

export interface SshLogin {
  password: string;
  privateKey?: string;
}

export interface Dashboard {
  servers: Server[];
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

export interface Attachment {
  attachmentId: string;
  name?: string;
  bytes: number;
  mediaType?: string;
}
export interface ContentPart {
  attachment?: Attachment;
  type: string;
  text?: string;
  id?: string;
  name?: string;
  arguments?: string;
}

export interface ChatEvent {
  seq: number;
  time: number;
  type: string;
  surfaceOp?: string;
  data: {
    turn?: number;
    step?: number;
    id?: string;
    role?: string;
    stream?: unknown[];
    usage?: Record<string, number>;
    source?: { kind: string; rpcId?: string };
    content?: ContentPart[];
    message?: {
      id?: string;
      role?: string;
      content?: ContentPart[];
      source?: { kind?: string; callId?: string; provider?: string; model?: string };
      isError?: boolean;
      toolCallId?: string;
    };
    name?: string;
    commandId?: string;
    kind?: string;
    args?: string;
    text?: string;
    callId?: string;
    arguments?: string;
    reason?: { kind: string; reason?: { kind: string }; error?: { code: string; message: string } };
  };
}

export type PromptPart = { type: 'text'; text: string } | { type: 'file'; receiptId: string };

export interface Model {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

export interface Selection {
  asOfSeq: number;
  values: { workingDirectory?: string; permissions?: { currentValue: string }; modelSelection?: { next?: Model } };
}

export interface Composer {
  sessionId: string;
  selection: Selection;
  models: { groups: { id: string; models: { id: string }[] }[] };
  permissions: { options: { value: string }[] };
  commands: { name: string; description: string }[];
}

export interface Conversation {
  selection?: Selection;
  events: ChatEvent[];
  status: 'running' | 'idle' | 'attention' | 'failed' | 'cancelled';
  hasMore: boolean;
}

type RemoteQuery =
  | { action: 'catalog' }
  | { action: 'read'; workspaceId: string; sessionId: string; controls?: boolean; beforeSeq?: number };

interface Address {
  workspaceId: string;
  sessionId: string;
}

export interface BridgeCall extends Address {
  endpoint: string;
  args: Record<string, unknown>;
}

export interface RpcReply {
  ok: boolean;
  value?: unknown;
  error?: { code: string; message: string; details?: object };
}

export type WorkspaceCommand =
  | { action: 'directory'; path?: string }
  | { action: 'mkdir'; path: string; name: string }
  | { action: 'workspace'; path: string };

export type RemoteCommand =
  | WorkspaceCommand
  | (BridgeCall & { action: 'rpc' })
  | RemoteQuery
  | (Address & { action: 'open'; create: boolean })
  | (Address & { action: 'model'; selection: Model })
  | (Address & { action: 'permission'; preset: string })
  | (Address & { action: 'command'; line: string; attachments: PromptPart[] })
  | (Address & { action: 'upload'; name: string; mediaType?: string; size: number })
  | (Address & { action: 'image'; attachmentId: string; beforeSeq?: number })
  | (Address & { action: 'cancel' })
  | {
      action: 'send';
      workspaceId: string;
      sessionId?: string;
      mode?: 'queue' | 'steer';
      requestId: string;
      content: PromptPart[];
    };

export interface RemoteReply {
  directory: { path: string; entries: unknown[] } | null;
  mkdir: string;
  workspace: { id: string; title: string };
  rpc: RpcReply;
  catalog: Workspace[];
  read: Conversation;
  open: Composer;
  image: { attachment: Attachment; data: string };
  permission: Selection;
  model: Selection;
  command: { kind: string; text?: string };
  upload: { receiptId: string; file?: object; image?: object };
  send: { sessionId: string };
  cancel: { sessionId: string };
}

export type Query =
  | { action: 'list' }
  | { action: 'inspect'; id: string }
  | { action: 'remote'; id: string; command: RemoteQuery };

export type Command =
  | Query
  | { action: 'remote'; id: string; command: RemoteCommand }
  | { action: 'sshFingerprint'; address: string }
  | { action: 'sshConnect'; address: string; fingerprint: string; login: SshLogin }
  | { action: 'remove'; id: string };

const errors = [
  'sshAddress',
  'sshAuth',
  'sshDefaults',
  'sshHostKey',
  'sshOffline',
  'sshKey',
  'sshSecure',
  'sshForward',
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
