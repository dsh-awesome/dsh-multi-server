import type { Composer, Model, PromptPart, RemoteReply } from '../../shared';
import type { Bar, ClientContext, Reference } from '../context';
import { text } from '../locale';
import { errorCode, request } from './request';

interface Upload {
  path: string;
  body: File;
  signal: AbortSignal;
}

interface Actions {
  model(selection: Model): Promise<unknown>;
  command(line: string, attachments: PromptPart[]): Promise<RemoteReply['command']>;
  upload: URLSearchParams;
  signal: AbortSignal;
}

// DSH caches slot injections by session binding. Keep the original providers for every other binding.
function provide<T>(ctx: ClientContext, name: string, id: string, bind: (native: T) => T) {
  const entry = ctx.slots.entries<T>(name)[0];
  if (!entry?.inject) return () => {};
  const original = entry.inject;
  const inject = (sessionId: string) => {
    const native = original(sessionId);
    return sessionId === id ? bind(native) : native;
  };
  entry.inject = inject;
  return () => {
    if (entry.inject === inject) entry.inject = original;
  };
}

function uploads(ctx: ClientContext, id: string, actions: Actions) {
  async function post({ path, body, signal }: Upload) {
    const params = new URL(path, document.baseURI).searchParams;
    actions.upload.forEach((value, key) => params.set(key, value));
    params.set('size', String(body.size));
    try {
      const value = await request<RemoteReply['upload']>(body, AbortSignal.any([signal, actions.signal]), params);
      return { status: 200, body: JSON.stringify({ ok: true, value }) };
    } catch (e) {
      throw new Error(text.errors[errorCode(e)]);
    }
  }
  const fileUpload = Object.create(Object.getPrototypeOf(ctx.fileUpload), { post: { value: post } });
  const drafts: ClientContext['conversation'] = Object.create(Object.getPrototypeOf(ctx.conversation), {
    ...Object.getOwnPropertyDescriptors(ctx.conversation),
    ctx: { value: { fileUpload } },
    fileUploadQueue: { value: [] },
    activeFileUploads: { value: 0, writable: true },
  });
  return provide<Bar>(ctx, 'conversation.composer.bar', id, (bar) => ({
    ...bar,
    addFiles(files, directories) {
      // A Desktop path mention is meaningless on the SSH host. Always stage the selected bytes.
      if (directories?.size) return text.session.folders;
      // Same outcomes as the host's own bar.
      try {
        const items = drafts.createDrafts(id, files, true);
        if (
          bar.keyboard.addFiles(
            [],
            items.map((item) => item.id),
          )
        )
          return null;
        drafts.releaseDraftAttachments(items);
        return text.session.dropBlocked;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },
    retryFileUpload: (key) => drafts.retryFileUpload(id, key),
  }));
}

function commands(ctx: ClientContext, ref: Reference, items: Composer['commands'], actions: Actions) {
  const { deps } = ctx.inputTriggers.sessionOf(ref.binding.ctx);
  const ui = ctx.commandUi;
  const contribution = ui.live.contributions.get('file');
  const local = Object.create(ui, {
    live: { value: { contributions: new Map(contribution ? [['file', contribution]] : []), decorations: new Map() } },
    directory: {
      value: { ensureReady: async () => items, resolve: (_: string, key: string) => items.find((c) => c.name === key) },
    },
    execute: {
      value: async (_: unknown, line: string, attachments: PromptPart[] = []) => actions.command(line, attachments),
    },
  });
  const source = {
    trigger: '/',
    name: 'command',
    candidates: ui.candidates.bind(local),
    onPick: ui.dispatch.bind(local),
    matchSpace: ui.matchSpace.bind(local),
    matchClaim: ui.matchClaim.bind(local),
    matchEnter: ui.matchEnter.bind(local),
  };
  deps.roster = { all: () => [source], sources: (trigger) => (trigger === '/' ? [source] : []) };
}

export function bindComposer(ctx: ClientContext, ref: Reference, composer: Composer, actions: Actions) {
  const id = ref.binding.sessionId;
  const directory = ctx.modelDirectories.directoryFor(id);
  const Catalog = directory.catalog.constructor as new (ctx: object) => object;
  directory.catalog = new Catalog({
    remote: { models: { catalog: async () => ({ ok: true, value: composer.models }) } },
  });
  directory.selectModel = actions.model;
  void directory.load();
  commands(ctx, ref, composer.commands, actions);
  const state = { status: 'ready', value: composer.permissions, error: null };
  const releaseUpload = uploads(ctx, id, actions);
  const releasePermissions = provide<object>(ctx, 'conversation.input.permission', id, (native) => ({
    ...native,
    hooks: { permissionCatalog: { getSnapshot: () => state, subscribe: () => () => {} } },
  }));
  return () => {
    releaseUpload();
    releasePermissions();
  };
}
