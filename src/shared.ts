import { engines, version as release } from '../package.json';

export { release };
export const name = 'dsh-multi-server';
// A child slot of `main`. Other code renders into it by this name, so it is part of the plugin's contract.
export const conversationSlot = `${name}.conversation` as const;
// The sidebar entry and the `main` key of the server management page. The plain `name` key holds the remote session.
export const serversPanel = `${name}.servers`;
export const apiPath = '/api/dsh-multi-server';
export const streamPath = apiPath + '/stream';
export const uploadPath = apiPath + '/upload';
export const messageLimit = 16000;
export const sampleInterval = 2000;
export const historyWindow = 5 * 60_000;

// Each layer waits longer than the one it calls, so the inner error reaches the user instead of a bare timeout:
// remote handler < local SSH call < remote socket idle < browser request. Plugin changes and uploads follow the
// same order with longer budgets.
export const deadlines = {
  remoteWork: 18_000,
  remoteCall: 20_000,
  remoteSocket: 22_000,
  request: 25_000,
  upload: 120_000,
  uploadRequest: 125_000,
  pluginChange: 590_000,
  pluginSocket: 600_000,
};

export const noteLimit = 240;

export function validNote(note: unknown): note is string {
  return (
    typeof note === 'string' && note.length <= noteLimit && !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(note)
  );
}

export interface Server {
  id: string;
  address: string;
  fingerprint: string;
  note?: string;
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

export interface Sample {
  time: number;
  cpu?: number;
  memory?: number;
  download?: number;
  upload?: number;
}

export function share(part: number, whole: number) {
  return whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0;
}

export interface Snapshot {
  dsh: DshStatus;
  resources: Resources;
  history?: Sample[];
  name?: string;
  deployment?: 'oneclick' | 'cli' | 'desktop';
  runAs?: InstallOptions['user'];
  plugins?: boolean;
  // The Multi Server version the remote reports.
  release?: string;
  job?: Job;
}

export type Setup = 'installDsh' | 'installBridge' | 'updateBridge' | 'startDsh' | 'grantAccess';
export const dshVersions = engines.dsh.split(' || ').reverse();

export interface InstallOptions {
  user: 'root' | 'dsh-web';
  domain: string;
  https: boolean;
  version: string;
}
export interface DshConfig extends InstallOptions {
  revision: string;
}
export type SetupIntent =
  | { kind: 'installDsh'; options: InstallOptions }
  | { kind: 'configureDsh'; revision: string; options: Omit<InstallOptions, 'version'> & { version?: string } }
  | { kind: 'grantAccess'; user: InstallOptions['user'] }
  | { kind: 'installBridge' | 'updateBridge' | 'startDsh' };

export function canConfigure({ deployment, dsh }: Snapshot) {
  return deployment === 'oneclick' && ['ready', 'inactive', 'missing', 'denied'].includes(dsh);
}

export function validRevision(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function validDomain(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 253) return false;
  const labels = value.split('.');
  return (
    labels.length > 1 &&
    !/^\d+$/.test(labels.at(-1)!) &&
    labels.every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))
  );
}

export function validSettings(options: Omit<InstallOptions, 'version'>) {
  return (
    !!options &&
    (options.user === 'root' || options.user === 'dsh-web') &&
    typeof options.https === 'boolean' &&
    (options.domain === '' ? !options.https : validDomain(options.domain))
  );
}

export interface Account {
  signedIn: boolean;
  attempt?: { phase: string; authorizeUrl?: string };
  // The remote web server. Sign-in tunnels the browser callback to it over SSH.
  callback?: { host: string; port: number };
  // Read for a signed-in account when the query carries client metadata. A failed read is left out.
  contact?: string;
  balance?: { wallets: Wallet[]; bonus: Wallet[] };
  links?: { usage: string; topUp: string };
}

// Platform keeps balances as decimal strings, such as 0.90 or 0E-16.
export interface Wallet {
  currency: 'CNY' | 'USD';
  balance: string;
}

export function signingIn({ attempt }: Account) {
  return !!attempt && ['initializing', 'waiting-browser', 'exchanging', 'committing'].includes(attempt.phase);
}

export interface AccountClient {
  locale: string;
  timezoneOffsetSeconds: number;
}

export type PluginChange = {
  kind: 'install' | 'enable' | 'disable' | 'remove' | 'update';
  name: string;
  version?: string;
};
export type Maintenance = SetupIntent | PluginChange;
export interface Elevation {
  method: 'sudo' | 'su';
  password: string;
}
export type Application = 'applied' | 'restart-required' | 'overridden';
export interface Job {
  kind: Maintenance['kind'];
  state: 'running' | 'failed' | 'access-required' | Application;
  error?: ErrorCode;
  started: number;
}

export interface Plugin {
  name: string;
  version?: string;
  icon?: string;
  enabled: boolean;
  locked: boolean;
  removable: boolean;
  updatable: boolean;
  broken: boolean;
  settings?: string[];
}

interface SchemaNode {
  type: string;
  dict?: Record<string, number>;
  list?: number[];
  inner?: number;
  value?: string | number;
  meta?: { role?: string; hidden?: boolean; disabled?: boolean };
}

export interface PluginSection {
  ns: string;
  revision: number;
  autoGenerate: boolean;
  schema: { uid: number; refs: Record<number, SchemaNode> };
  value: unknown;
}

interface PluginField {
  path: string[];
  type: string;
  value: string;
  options?: string[];
}

export function pluginFields(section: PluginSection) {
  const fields: PluginField[] = [];
  const { uid, refs } = section.schema ?? {};
  if (!section.autoGenerate || !Number.isSafeInteger(section.revision) || !refs) return fields;
  const editable = (node?: SchemaNode) =>
    node &&
    !node.meta?.hidden &&
    !node.meta?.disabled &&
    !['secret', 'password', 'credential-ref'].includes(node.meta?.role ?? '');
  const scalar = (node: SchemaNode) => editable(node) && ['string', 'number', 'boolean'].includes(node.type);
  let remaining = 512;

  function visit(id: number, path: string[], value: unknown) {
    const node = refs[id];
    if (!editable(node) || path.length > 12) return;
    if (node.type === 'object') {
      for (const [key, child] of Object.entries(node.dict ?? {})) {
        if (--remaining < 0) break;
        const entry =
          value && typeof value === 'object' && Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
        visit(child, [...path, key], entry);
      }
    } else if (path.length && scalar(node)) {
      if (value == null || typeof value === node.type)
        fields.push({ path, type: node.type, value: String(value ?? '') });
    } else if (path.length && node.type === 'union' && Array.isArray(node.list) && node.list.length) {
      const choices = node.list.map((ref) => refs[ref]);
      const type = typeof choices[0]?.value;
      if (
        (value == null || typeof value === type) &&
        ['string', 'number'].includes(type) &&
        choices.every((item) => editable(item) && item.type === 'const' && typeof item.value === type)
      )
        fields.push({ path, type, value: String(value ?? ''), options: choices.map((item) => String(item.value)) });
    } else if (path.length && node.type === 'array' && node.inner !== undefined && scalar(refs[node.inner])) {
      const inner = refs[node.inner].type;
      if (value == null || (Array.isArray(value) && value.every((item) => typeof item === inner)))
        fields.push({ path, type: inner + '[]', value: JSON.stringify(value ?? []) });
    }
  }
  visit(uid, [], section.value);
  return fields;
}

// Jobs that change DSH itself. The DSH panel shows their progress in place of its status line.
export function changesDsh({ kind }: Job) {
  return ['installDsh', 'configureDsh', 'installBridge', 'updateBridge', 'startDsh', 'grantAccess'].includes(kind);
}

export function needsBridge({ dsh, plugins }: Snapshot) {
  return dsh === 'missing' || (dsh === 'ready' && plugins === undefined);
}

// The desktop app installs plugins itself, so a desktop device gets no remote setup action.
export function setupFor(snapshot: Snapshot): Setup | undefined {
  const { dsh, deployment } = snapshot;
  if (dsh === 'absent') return 'installDsh';
  if (deployment === 'desktop') return;
  if (dsh === 'denied' && snapshot.runAs) return 'grantAccess';
  if (dsh === 'inactive' && deployment === 'oneclick') return 'startDsh';
  if (needsBridge(snapshot)) return 'installBridge';
  if (dsh === 'ready' && outdated(snapshot.release)) return 'updateBridge';
}

// Compares the numeric parts only. A remote that reports no version is older than this build.
function outdated(remote: string | undefined) {
  if (!remote) return true;
  const parts = (version: string) => version.split('-')[0].split('.').map(Number);
  const [theirs, ours] = [parts(remote), parts(release)];
  for (let i = 0; i < 3; i++) if (theirs[i] !== ours[i]) return theirs[i] < ours[i];
  return false;
}

export function validPackage(name: unknown): name is string {
  return (
    typeof name === 'string' && name.length <= 214 && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)
  );
}

export function validVersion(version: unknown): version is string {
  return (
    typeof version === 'string' &&
    version.length <= 100 &&
    /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(version)
  );
}

export function validChange(change: Maintenance): change is PluginChange {
  if (!change || typeof change !== 'object' || !('name' in change) || !validPackage(change.name)) return false;
  if (change.kind === 'update') return validVersion(change.version);
  if (change.kind === 'install') return change.version === undefined || validVersion(change.version);
  return ['enable', 'disable', 'remove'].includes(change.kind) && change.version === undefined;
}

export interface SshLogin {
  password: string;
  privateKey?: string;
}

export interface Dashboard {
  servers: Server[];
}

// A slash cannot occur in a DSH workspace ID. This group never owns a directory.
export const ungroupedId = 'dsh-multi-server/ungrouped';

export interface Workspace {
  id: string;
  title: string;
  sessions: Session[];
}

export type WorkspaceSummary = { id: string; title: string; path: string };

export type WorkspaceChange =
  | { action: 'create'; path: string }
  | { action: 'rename'; workspace: string; title: string }
  | { action: 'move'; workspace: string; before?: string }
  | { action: 'archive_all_sessions' | 'remove'; workspace: string };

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
  | { action: 'plugins' }
  | { action: 'settings'; endpoint: 'settings/describe'; args: Record<string, never> }
  | { action: 'account'; client?: AccountClient }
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
  | { action: 'workspaceList' }
  | { action: 'workspaceChange'; change: WorkspaceChange }
  | { action: 'pluginChange'; change: PluginChange }
  // The local server sets origin to its end of the SSH tunnel.
  | { action: 'account'; change: 'signIn' | 'cancel' | 'signOut'; client: AccountClient; origin?: string }
  | (BridgeCall & { action: 'rpc' })
  | { action: 'settings'; endpoint: string; args: Record<string, unknown> }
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
      note?: string;
      workspaceId: string;
      sessionId?: string;
      mode?: 'queue' | 'steer';
      requestId: string;
      content: PromptPart[];
    };

export interface RemoteReply {
  plugins: Plugin[];
  pluginChange: Application;
  account: Account;
  directory: { path: string; entries: unknown[] } | null;
  mkdir: string;
  workspace: { id: string; title: string };
  workspaceList: WorkspaceSummary[];
  workspaceChange:
    | (WorkspaceSummary & { created?: boolean })
    | { workspaceIds: readonly string[] }
    | { archived: number }
    | { error: 'busy'; active: number }
    | { removed: true };
  rpc: RpcReply;
  settings: RpcReply;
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

export interface InspectOptions {
  history?: boolean;
  retry?: boolean;
}

export type Query =
  | { action: 'list' }
  | ({ action: 'inspect'; id: string } & InspectOptions)
  | { action: 'dshConfig'; id: string; elevation?: Elevation }
  | { action: 'remote'; id: string; command: RemoteQuery };

export type Command =
  | Query
  | { action: 'remote'; id: string; command: RemoteCommand }
  | { action: 'manage'; id: string; intent: Maintenance; elevation?: Elevation }
  | { action: 'sshFingerprint'; address: string }
  | { action: 'sshConnect'; address: string; fingerprint: string; login: SshLogin; note?: string }
  | { action: 'setNote'; id: string; note: string }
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
  'unsupported',
  'access',
  'conflict',
  'pluginInstalled',
  'oneclick',
  'oneclickDownload',
  'oneclickIntegrity',
  'configRead',
  'configSave',
  'staleConfig',
  'sudo',
  'sudoAuth',
  'rootAuth',
  'pnpm',
  'bridge',
  'service',
  'plugin',
  'incompatible',
  'protected',
  'unavailable',
  'signIn',
] as const;
export type ErrorCode = (typeof errors)[number];

export function isErrorCode(value: unknown): value is ErrorCode {
  return errors.some((code) => code === value);
}
