import type { ComponentType, HTMLAttributes, ReactNode, RefObject } from 'react';

import type { ChatEvent, conversationSlot, Model, RpcReply, Selection } from '../shared';

interface Entry {
  type: 'event';
  event: ChatEvent;
}

export interface Reference {
  binding: {
    ctx: object;
    sessionId: string;
    session: {
      remote: object;
      projections: { seed(state: Selection): void };
      openState: string;
      handleRunning(running: boolean): void;
      handleBlank(blank: boolean): void;
      eventSource: { getSnapshot(): { entries: Entry[] } };
      events: {
        prepend(input: { beforeSeq: number }): Promise<void>;
        bufferOlder(): void;
        restart(): void;
        dispose(): void;
      };
      acceptEventChange(
        change: { type: 'prepend'; entries: Entry[]; hasMore: boolean } | { type: 'append'; entry: Entry },
      ): void;
      installWindow(entries: Entry[], hasMore: boolean): void;
    };
  };
  release(): void;
}

export interface PanelProps {
  SessionProvider: ComponentType<{ session: Reference; children: ReactNode }>;
  renderSlot(name: typeof conversationSlot, props: object): ReactNode;
}

export interface RightbarProps {
  SessionProvider: PanelProps['SessionProvider'];
  renderSlot(name: 'rightbar.session', props: object): ReactNode;
  width: number;
  viewportWidth: number;
  canShow: boolean;
}

export interface WorkspacePickerProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  useWorkspaces<T>(select: (snapshot: { items: { workspaceId: string; title: string; path: string }[] }) => T): T;
  onPick(id: string): void;
  onClose(): void;
  renderSlot(name: string, props: object): ReactNode;
}

export interface DirectoryFlowProps {
  open: boolean;
  anchorRef?: RefObject<HTMLElement | null>;
  onCancel(): void;
  renderFactorySlot(name: 'directory.browser.dialog', props: object): ReactNode;
}

interface Draft {
  id: string;
}
export interface Bar {
  keyboard: { addFiles(refs: never[], ids: string[]): boolean };
  addFiles(files: File[], directories?: Set<File>): string | null;
  retryFileUpload(id: string): void;
}

export type Payload = { args: Record<string, unknown> };

interface Source {
  name: string;
  trigger: string;
  candidates(...args: unknown[]): unknown;
  onPick(...args: unknown[]): unknown;
  matchSpace(...args: unknown[]): unknown;
  matchClaim(...args: unknown[]): unknown;
  matchEnter(...args: unknown[]): unknown;
}

export interface WorkspaceTarget {
  empty: boolean;
  rename(): void;
  archive(): void;
  remove(): void;
}

interface MenuTarget {
  kind: 'dsh-multi-server.workspace';
  value: WorkspaceTarget;
}

type Trigger = Pick<HTMLAttributes<HTMLElement>, 'onKeyDown' | 'onContextMenu' | 'tabIndex'>;

export interface WorkspaceMenu {
  useContextMenu(): { getTriggerProps(target: MenuTarget | undefined, handlers: Trigger, opener: string): Trigger };
  renderFactorySlot(
    name: 'contextMenu.button',
    props: {
      target: MenuTarget;
      label: string;
      size: 'row';
      opener: string;
    },
  ): ReactNode;
  t(key: string, params?: { name: string } | { n: number }): string;
  useContextMenuOpener(select: (opener: string | null) => boolean): boolean;
}

export interface ClientContext {
  contextMenus: {
    opener: unknown;
    notify(text: string, success?: boolean): void;
    register(contribution: {
      id: string;
      target: MenuTarget['kind'];
      order: number;
      resolve(value: WorkspaceTarget): {
        id: string;
        label: string;
        icon: { key: string };
        danger?: boolean;
        disabled?: boolean;
        separatorBefore?: boolean;
        run(): void;
      }[];
    }): () => void;
  };
  locale: {
    getSnapshot(): { active: string };
    subscribe(notify: () => void): () => void;
    bind(ns: string): unknown;
  };
  settingsSchema: unknown;
  configForms: { get(ns: string): unknown };
  effect(work: () => () => void): void;
  connection: {
    rpc: { call(channel: string, endpoint: string, payload: Payload, signal: AbortSignal): Promise<RpcReply> };
    openWebSocket(path: string): WebSocket;
  };
  remote: {
    openRemoteStream(
      endpoint: string,
      payload: Payload,
      signal: AbortSignal,
      uplink?: AsyncIterable<unknown>,
      ...options: unknown[]
    ): AsyncIterable<unknown>;
  };
  sidebarRight: {
    mounted: { set(id?: string): void; getSnapshot(): string | undefined; subscribe(fn: () => void): () => void };
  };
  conversation: {
    createDrafts(sessionId: string, files: File[], upload: boolean): Draft[];
    releaseDraftAttachments(drafts: Draft[]): void;
    retryFileUpload(sessionId: string, id: string): void;
  };
  fileUpload: object;
  commandUi: {
    live: { contributions: Map<string, object> };
    candidates: Source['candidates'];
    dispatch: Source['onPick'];
    matchSpace: Source['matchSpace'];
    matchClaim: Source['matchClaim'];
    matchEnter: Source['matchEnter'];
  };
  inputTriggers: {
    sessionOf(ctx: object): { deps: { roster: { all(): Source[]; sources(trigger: string): Source[] } } };
  };
  modelDirectories: {
    directoryFor(sessionId: string): {
      catalog: object;
      selectModel(selection: Model): Promise<unknown>;
      load(): Promise<unknown>;
    };
  };
  sessions: {
    retainAgentScope(id: string): Reference;
    retain(id: string, options: { source: string; facets: { conversation: true } }): Reference;
  };
  slots: {
    entries(name: 'main.conversation'): { component: ComponentType<{ renderSlot: () => ReactNode }> }[];
    entries<T = unknown, P = object>(name: string): { component: ComponentType<P>; inject: (sessionId: string) => T }[];
    inject(
      slot: 'main' | typeof conversationSlot | 'sidebar.footer.action' | 'sidebar.panellist',
      register: () => unknown,
    ): void;
    register<P>(
      options:
        | { name: 'sidebar.panellist'; id: string; order: number; label: () => string }
        | {
            name: 'sidebar.footer.action';
            id: string;
            order: number;
            locale: 'workspace';
            inject: () => { hooks: { contextMenuOpener: unknown } };
          }
        | {
            name: 'main';
            key: string;
            children?: Record<typeof conversationSlot, { kind: 'single'; scope: 'session' }>;
          }
        | { name: typeof conversationSlot },
      view: ComponentType<P>,
    ): unknown;
  };
  layout: {
    panelInfo: {
      getSnapshot(): { activePanelId: string | null };
      subscribe(notify: () => void): () => void;
    };
    selectPanel(id: string | null): void;
  };
}
