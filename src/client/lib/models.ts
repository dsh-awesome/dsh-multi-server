import { useRef, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { apply } from '@deepseek-ai/dsh-client-ui-settings-models/client';

import type { RpcReply } from '../../shared';
import type { ClientContext } from '../context';
import { text } from '../locale';
import { errorCode, request } from './request';

// The host's Models settings run a second time against a server's DSH. Only the remote calls they make change.
// Endpoint arguments follow DSH's generated clients.
const methods: Record<string, Record<string, string[]>> = {
  settings: { describe: [], mutate: ['ns', 'ops', 'expectedRevision'] },
  credentials: { describe: ['refs'], set: ['ref', 'value'], unset: ['ref'] },
  llm: { listProviders: [], listConfigurableProviders: [], discoverModels: ['settingsNs', 'request'] },
  models: { catalog: [] },
};

// DSH announces these writes to the page that made them. A server's DSH cannot reach this page, so announce them here.
const announced: Record<string, string> = {
  'settings/mutate': 'settings/document-updated',
  'credentials/set': 'credentials/record-updated',
  'credentials/unset': 'credentials/record-updated',
};

interface Observable<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

export interface ModelsSection {
  Section: ComponentType<Record<string, unknown>>;
  props: Record<string, unknown>;
  dispose(): void;
}

let host: ClientContext | undefined;

export function bindModels(ctx: ClientContext) {
  host = ctx;
}

// The settings document, as the host's own Settings keep it, read from the server.
function mirror(call: (endpoint: string, args: object) => Promise<RpcReply>) {
  type View = { namespaces: { ns: string }[]; writable: boolean; hasDocument: boolean };
  let snapshot: { status: 'idle' | 'loading' | 'ready'; view?: View; error: string | null } = {
    status: 'idle',
    error: null,
  };
  let pending: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const set = (next: typeof snapshot) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  const load = () =>
    (pending ??= (async () => {
      if (snapshot.status === 'idle') set({ ...snapshot, status: 'loading' });
      const reply = await call('settings/describe', {});
      if (reply.ok) set({ status: 'ready', view: reply.value as View, error: null });
      else set({ ...snapshot, status: snapshot.view ? 'ready' : 'idle', error: reply.error?.message ?? '' });
    })().finally(() => (pending = undefined)));
  return {
    load,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    ensure: () => pending ?? (snapshot.status === 'idle' ? load() : Promise.resolve()),
    acceptView(view: { ns: string }) {
      if (!snapshot.view) return;
      const { namespaces } = snapshot.view;
      const next = namespaces.some((row) => row.ns === view.ns)
        ? namespaces.map((row) => (row.ns === view.ns ? view : row))
        : [...namespaces, view];
      set({ ...snapshot, view: { ...snapshot.view, namespaces: next } });
    },
  };
}

// The host binds each observable in a section's hooks to a use<Name> selector hook.
function selector<T>(source: Observable<T>) {
  return function useSelector<S>(select: (value: T) => S = (value) => value as unknown as S, equal = Object.is) {
    const memo = useRef<{ value: T; select: typeof select; selected: S }>(undefined);
    const read = () => {
      const value = source.getSnapshot();
      const last = memo.current;
      if (last && last.value === value && last.select === select) return last.selected;
      const selected = select(value);
      if (last && equal(last.selected, selected)) {
        memo.current = { value, select, selected: last.selected };
        return last.selected;
      }
      memo.current = { value, select, selected };
      return selected;
    };
    return useSyncExternalStore((listener) => source.subscribe(listener), read);
  };
}

interface Snapshot {
  rows?: { entry: { provider: string } }[];
}

// Never shown and always usable. The host opens a provider straight into its editor while no provider on that
// DSH is usable yet; here every provider stays a row with Edit, as the host lists them once one works.
const usable = {
  entry: { provider: '\u0000multi-server', displayName: '', settingsNs: '\u0000', settingsPath: [], active: true },
  configured: false,
  removable: false,
  adapterNs: '\u0000',
  apiKeyEnv: undefined,
  credential: undefined,
};

// The section's view of its state. The account card above the section stands for the host's account row.
function listed<T extends Snapshot>(source: Observable<T>): Observable<T> {
  const views = new WeakMap<object, T>();
  return {
    subscribe: (listener) => source.subscribe(listener),
    getSnapshot() {
      const snapshot = source.getSnapshot();
      if (!Array.isArray(snapshot.rows)) return snapshot;
      let view = views.get(snapshot);
      if (!view) {
        const rows = snapshot.rows.filter((row) => row.entry.provider !== 'deepseek-account');
        view = { ...snapshot, rows: [...rows, usable] };
        views.set(snapshot, view);
      }
      return view;
    },
  };
}

export function createModels(id: string): ModelsSection {
  const ctx = host!;
  const listeners = new Map<string, Set<() => void>>();
  // Closing the dialog drops the calls still in flight.
  const closed = new AbortController();
  const disposers: (() => unknown)[] = [() => closed.abort()];
  const emit = (event: string) => listeners.get(event)?.forEach((listener) => listener());

  async function call(endpoint: string, args: object): Promise<RpcReply> {
    const body = JSON.stringify({ action: 'remote', id, command: { action: 'settings', endpoint, args } });
    try {
      return await request<RpcReply>(body, closed.signal);
    } catch (error) {
      return { ok: false, error: { code: 'unavailable', message: text.errors[errorCode(error)] } };
    }
  }

  const document = mirror(call);
  const remote: Record<string, unknown> = {
    $on(event: string, listener: () => void) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
      return () => void listeners.get(event)?.delete(listener);
    },
  };
  for (const [ns, names] of Object.entries(methods)) {
    remote[ns] = Object.fromEntries(
      Object.entries(names).map(([method, params]) => [
        method,
        async (...values: unknown[]) => {
          const endpoint = ns + '/' + method;
          const reply = await call(endpoint, Object.fromEntries(params.map((name, i) => [name, values[i]])));
          if (reply.ok && announced[endpoint]) {
            if (endpoint === 'settings/mutate') await document.load();
            emit(announced[endpoint]);
          }
          return reply;
        },
      ]),
    );
  }

  let section: { component: ComponentType<Record<string, unknown>>; inject: () => Record<string, unknown> } | undefined;
  const stand = {
    effect(work: () => unknown) {
      const dispose = work();
      if (typeof dispose === 'function') disposers.push(dispose as () => unknown);
    },
    on: () => () => {},
    get: () => undefined,
    // The host's own Models settings already registered the copy.
    locale: { register: () => () => {}, bind: (ns: string) => ctx.locale.bind(ns) },
    remote,
    settingsSchema: ctx.settingsSchema,
    configForms: { describe: () => document, get: (entry: string) => ctx.configForms.get(entry) },
    slots: {
      inject: (_slot: string, register: () => unknown) => register(),
      register(
        entry: { name: string; inject?: () => Record<string, unknown> },
        component: ComponentType<Record<string, unknown>>,
      ) {
        if (entry.name === 'settings.section') section = { component, inject: entry.inject! };
        return () => {};
      },
    },
  };
  // Onboarding never opens here; it belongs to this computer's DSH.
  apply(stand, { credentialOnboarding: { get: () => false, subscribe: () => () => {} } });

  const { hooks, ...rest } = section!.inject() as { hooks?: Record<string, Observable<unknown>> };
  const props: Record<string, unknown> = { ...rest, renderSlot: (): ReactNode => null };
  for (const [name, source] of Object.entries(hooks ?? {}))
    props['use' + name[0].toUpperCase() + name.slice(1)] = selector(
      name === 'snapshot' ? listed(source as Observable<Snapshot>) : source,
    );
  return {
    Section: section!.component,
    props,
    dispose: () => disposers.splice(0).forEach((dispose) => dispose()),
  };
}
