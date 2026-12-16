import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import type { ToolContext } from './tools';

interface Grant {
  kind: 'grant';
  payload: unknown;
}

export interface Credentials {
  modifyRecord(key: string, mutate: (previous?: Grant) => Promise<Grant | undefined>): Promise<Grant>;
}

export interface WorkspaceEntry {
  id: string;
  title: string;
  sessionIds: readonly string[];
}

interface SessionSummary {
  sessionId: string;
  blank: boolean;
  parentSessionId?: string;
  updatedAt: number;
  running: boolean;
  projections?: { values: Record<string, unknown> };
}

type Content = { type: string; text?: string }[];

interface MessageEvent {
  seq: number;
  type: string;
  data: {
    source?: { kind: string };
    content?: Content;
    message?: { content?: Content };
    reason?: { kind?: string } | string;
  };
}

export interface Sessions {
  workspaceRegistry: { list(): WorkspaceEntry[]; archivedSessionIds: readonly string[] };
  sessionController: {
    list(input: object, signal: AbortSignal): Promise<{ items: SessionSummary[] }>;
    create(input: { workspaceId: string; sessionId: string }): Promise<{ sessionId: string }>;
    prompt(
      input: { sessionId: string; requestId: string; mode: 'queue'; content: [{ type: 'text'; text: string }] },
      signal: AbortSignal,
    ): Promise<unknown>;
    cancel(input: { sessionId: string }): unknown;
    events(
      input: { address: { kind: 'session'; sessionId: string }; maxMessages: number },
      signal: AbortSignal,
    ): Promise<{ records: { event: MessageEvent }[]; hasMore: boolean }>;
    state(
      input: { sessionId: string },
      signal: AbortSignal,
    ): Promise<{ running: boolean; pendingInput: unknown[]; queue: unknown[] | null }>;
  };
}

export interface HostContext extends Sessions, ToolContext {
  credentials: Credentials;
  profileContext: { dir: string };
  effect(register: () => () => void): void;
  webServer: {
    registerUpgrade(route: {
      path: string;
      auth: 'anonymous';
      handler(request: IncomingMessage, socket: Duplex, head: Buffer): void;
    }): () => void;
  };
  connection: {
    fetch: {
      register(route: {
        path: string;
        methods: string[];
        requestBody: 'buffered';
        fetch(request: Request): Promise<Response>;
      }): void;
    };
  };
}
