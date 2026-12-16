import type { ComponentType, ReactNode } from 'react';

import type { ChatEvent, Model, Selection } from '../shared';

import type { Transport } from './lib/gateway';

type SettingsSlot = 'settings.section' | 'settings.section.icon';
type ConfigSlot = 'plugins.bundle.config' | 'plugins.row.config';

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
  renderSlot(name: 'dsh-multi-server.conversation', props: object): ReactNode;
}

interface Draft {
  id: string;
}
export interface Bar {
  keyboard: { addFiles(refs: never[], ids: string[]): boolean };
  addFiles(files: File[], directories?: Set<File>): string | null;
  retryFileUpload(id: string): void;
}

interface Source {
  name: string;
  trigger: string;
  candidates(...args: unknown[]): unknown;
  onPick(...args: unknown[]): unknown;
  matchSpace(...args: unknown[]): unknown;
  matchClaim(...args: unknown[]): unknown;
  matchEnter(...args: unknown[]): unknown;
}

export interface ClientContext extends Transport {
  effect(work: () => () => void): void;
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
      slot: SettingsSlot | ConfigSlot | 'main' | 'dsh-multi-server.conversation' | 'sidebar.footer.action',
      register: () => unknown,
    ): void;
    register<P>(
      options:
        | { name: SettingsSlot; id: string; order: number; label?: () => string }
        | { name: 'sidebar.footer.action'; id: string; order: number }
        | { name: ConfigSlot; key: string }
        | {
            name: 'main';
            key: string;
            children: { 'dsh-multi-server.conversation': { kind: 'single'; scope: 'session' } };
          }
        | { name: 'dsh-multi-server.conversation' },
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
