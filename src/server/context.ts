import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type {
  Application,
  Attachment,
  ChatEvent,
  Model,
  PluginSection,
  PromptPart,
  Composer,
  Selection,
  RemoteReply,
} from '../shared';

interface Grant {
  kind: 'grant';
  payload: unknown;
}

export interface Credentials {
  modifyRecord(key: string, mutate: (previous?: Grant) => Promise<Grant | undefined>): Promise<Grant>;
}

interface AccountView {
  status: 'signed-out' | 'credential-stored';
  attempt: { id: string; phase: string; authorizeUrl?: string } | null;
  links: { usageUrl: string; topUpUrl: string };
}

type Detail<T> = { status: 'ready'; value: T } | { status: 'failed' } | null;
type Wallets = { currency: 'CNY' | 'USD'; balance: string }[];

interface AccountClientMetadata {
  version: string;
  locale: string;
  timezoneOffsetSeconds: number;
}

export interface DeepSeekAccount {
  getState(): Promise<AccountView>;
  startSignIn(client: AccountClientMetadata, callbackOrigin: string, loginSource: 'web'): Promise<AccountView>;
  cancelSignIn(attemptId: string): Promise<AccountView>;
  signOut(client: AccountClientMetadata): Promise<AccountView>;
  getProfile(client: AccountClientMetadata): Promise<Detail<{ contact: string | null }>>;
  getBalance(client: AccountClientMetadata): Promise<(Detail<Wallets> & { bonusWallets?: Wallets }) | null>;
}

export interface WorkspaceEntry {
  id: string;
  title: string;
  path: string;
  sessionIds: readonly string[];
}

interface WorkspaceValue {
  workspace: { workspaceId: string; title: string; path: string };
}

export interface SessionSummary {
  sessionId: string;
  cwd?: string;
  blank: boolean;
  parentSessionId?: string;
  origin?: string;
  updatedAt: number;
  running: boolean;
  projections?: { values: Record<string, unknown> };
}

export interface Upload {
  sessionId: string;
  name: string;
  data: AsyncIterable<Uint8Array>;
  signal: AbortSignal;
}

interface Bundle {
  rows: { rowId: string }[];
  name: string;
  version?: string;
  enabled: boolean;
  installed: boolean;
  optional: boolean;
  removable: boolean;
  readOnlyReason?: string;
  error?: object;
  update?: 'registry' | 'git';
  // The host inlines the package icon as a data URL of at most 256 KiB.
  meta?: { icon?: string };
}

export interface ChangeResult {
  application: Application | 'failed' | 'cancelled';
  error?: { code: string };
  packageResult?: { kind?: string };
}

export interface PluginSettings {
  writable: boolean;
  describe(options: { redactSecrets: true }): PluginSection[];
}

export interface PluginManager {
  listBundles(): Promise<Bundle[]>;
  setBundleEnabled(name: string, enabled: boolean): Promise<ChangeResult>;
  installBundle(spec: string, options: { saveExact: boolean }): Promise<ChangeResult>;
  removeBundle(name: string): Promise<ChangeResult>;
  updateBundle(name: string, version: string): Promise<{ result: ChangeResult }>;
}

export interface Execution {
  name: string;
  arguments: unknown;
  agent?: { id: string; session?: object };
  signal: AbortSignal;
}

type Decision = {
  kind: 'allow' | 'deny' | 'cancel' | 'ask';
  reason?: string;
  displayReason?: { en: string; zh: string };
};

interface ToolServices {
  permissionPresets: { current(session: object): string };
  sandboxPolicy: { resolve(input: { session: object }): { mode: string } };
}

export interface ToolContext {
  get?<K extends keyof ToolServices>(name: K): ToolServices[K] | undefined;
  tools: { register(tool: object): () => void };
  on(
    event: 'tools/pre-execute',
    listener: (exec: Execution, next: () => Promise<Decision>) => Promise<Decision>,
    options: { prepend: boolean },
  ): void;
}

interface SessionServices {
  systemPrompt: {
    context(entry: {
      name: string;
      order: number;
      interpolate: boolean;
      text(context: { agent?: object }): string;
    }): () => void;
  };
  pluginManager: PluginManager;
  settings: PluginSettings;
  deepseekAccount: DeepSeekAccount;
}

export interface Sessions {
  get<K extends keyof SessionServices>(name: K): SessionServices[K] | undefined;
  webServer?: { protocol: 'http:' | 'https:'; host: string; port?: number };
  connection: {
    browserPeer: object;
  };
  workspaceController: {
    create(request: { path: string }): Promise<WorkspaceValue & { created: boolean }>;
    rename(request: { workspaceId: string; title: string }): Promise<WorkspaceValue>;
    insertBefore(request: {
      workspaceId: string;
      beforeWorkspaceId?: string;
    }): Promise<{ workspaceIds: readonly string[] }>;
    archiveAllSessions(request: { workspaceId: string }): Promise<{ newlyArchivedSessionIds: readonly string[] }>;
    delete(request: { workspaceId: string }): Promise<{ deleted: true }>;
  };
  directoryPicker: { capability(): { kind: string } };
  directoryPickerController: {
    list(path: string | undefined, signal: AbortSignal): Promise<RemoteReply['directory']>;
    createDirectory(path: string, name: string): Promise<string>;
  };
  typertGateway: {
    invokeRpc(endpoint: string, payload: object, signal: AbortSignal, peer: object): Promise<RemoteReply['rpc']>;
    wireStream: {
      open(
        endpoint: string,
        payload: object,
        input: AsyncIterable<unknown>,
        peer: object,
        signal: AbortSignal,
      ): Promise<AsyncIterable<unknown>>;
      failure(error: unknown): object;
    };
  };
  fileUploads: {
    uploadStream(input: Upload): Promise<RemoteReply['upload']>;
    uploadImageStream(input: Upload & { mediaType: string }): Promise<RemoteReply['upload']>;
  };
  permissionPresets: {
    catalog(): Composer['permissions'];
    setPreset(input: { sessionId: string; preset: string }): unknown;
  };
  modelController: { catalog(): Promise<Composer['models']> };
  commands: {
    list(agent: object): Composer['commands'];
    execute(
      agent: object,
      line: string,
      attachments: PromptPart[],
      signal: AbortSignal,
    ): Promise<{ result: RemoteReply['command'] } | undefined>;
  };
  workspaceRegistry: { list(): WorkspaceEntry[]; archivedSessionIds: readonly string[] };
  sessionController: {
    attachment(input: { sessionId: string; attachment: Attachment }): Promise<RemoteReply['image']>;
    resolveAgent(id: string): Promise<{ agent?: object }>;
    projections(input: { sessionId: string }, signal: AbortSignal): Promise<Selection | null>;
    selectModel(input: Model & { sessionId: string }): Promise<unknown>;
    list(input: object, signal: AbortSignal): Promise<{ items: SessionSummary[] }>;
    create(input: { workspaceId: string; sessionId: string }): Promise<{ sessionId: string }>;
    prompt(
      input: {
        sessionId: string;
        requestId: string;
        mode: 'queue' | 'steer';
        content: PromptPart[];
      },
      signal: AbortSignal,
    ): Promise<unknown>;
    cancel(input: { sessionId: string }): unknown;
    events(
      input: {
        address: { kind: 'session'; sessionId: string };
        maxMessages: number;
        beforeSeq?: number;
        turnWindow: { minMessages: number; minTurns: number };
      },
      signal: AbortSignal,
    ): Promise<{ records: { event: ChatEvent }[]; hasMore: boolean }>;
    state(
      input: { sessionId: string },
      signal: AbortSignal,
    ): Promise<{ running: boolean; pendingInput: unknown[]; queue: unknown[] | null }>;
  };
}

export interface HostContext extends Omit<Sessions, 'get'>, Omit<ToolContext, 'get'> {
  get<K extends keyof (SessionServices & ToolServices)>(name: K): (SessionServices & ToolServices)[K] | undefined;
  provide(
    name: 'dshMultiServer',
    value: {
      list(): { id: string; address: string }[];
      exec: import('./manager').Manager['exec'];
      readFile: import('./manager').Manager['readFile'];
    },
  ): void;
  profileContext: { dir: string };
  credentials: Credentials;
  effect(register: () => () => void): void;
  webServer: NonNullable<Sessions['webServer']> & {
    registerUpgrade(route: {
      path: string;
      auth: 'required';
      handler(
        request: IncomingMessage,
        socket: Duplex,
        head: Buffer,
        peer: { principal: { kind: string }; signal: AbortSignal },
      ): void;
    }): () => void;
  };
  connection: Sessions['connection'] & {
    fetch: {
      register(route: {
        path: string;
        methods: string[];
        requestBody: 'buffered' | 'streaming';
        fetch(request: Request): Promise<Response>;
      }): void;
    };
  };
}
