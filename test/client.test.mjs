import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const bundle = readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8');

function createHarness() {
  const states = new Map();
  let path = '';
  let hookIndex = 0;
  let idCounter = 0;
  const pendingEffects = [];
  const activeCleanups = new Map();
  let renderFn;
  let tree;

  function stateSlot(init) {
    const key = path + '#' + hookIndex++;
    if (!states.has(key)) states.set(key, typeof init === 'function' ? init() : init);
    return key;
  }

  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: { ...(props ?? {}), children: children.length <= 1 ? children[0] : children } };
    },
    Children: {
      toArray(children) {
        return (Array.isArray(children) ? children : children == null ? [] : [children]).flat().filter(Boolean);
      },
    },
    useId() {
      return stateSlot(() => 'id-' + ++idCounter);
    },
    useState(init) {
      const key = stateSlot(init);
      return [
        states.get(key),
        (next) => {
          const prev = states.get(key);
          const value = typeof next === 'function' ? next(prev) : next;
          if (!Object.is(prev, value)) {
            states.set(key, value);
            rerender();
          }
        },
      ];
    },
    useReducer(reducer, init) {
      const key = stateSlot(init);
      return [
        states.get(key),
        (action) => {
          states.set(key, reducer(states.get(key), action));
          rerender();
        },
      ];
    },
    useRef(init) {
      return states.get(stateSlot(() => ({ current: init })));
    },
    useCallback(fn, deps) {
      const key = stateSlot(() => ({ fn, deps }));
      const entry = states.get(key);
      if (!deps || !entry.deps || deps.some((d, i) => !Object.is(d, entry.deps[i]))) {
        states.set(key, { fn, deps });
      }
      return states.get(key).fn;
    },
    useMemo(create, deps) {
      const key = stateSlot(() => ({ value: create(), deps }));
      const entry = states.get(key);
      if (!deps || !entry.deps || deps.some((d, i) => !Object.is(d, entry.deps[i]))) {
        states.set(key, { value: create(), deps });
      }
      return states.get(key).value;
    },
    useEffect(effect, deps) {
      const key = stateSlot(() => ({ deps: undefined, ran: false }));
      const entry = states.get(key);
      const changed = !entry.ran || !deps || !entry.deps || deps.some((d, i) => !Object.is(d, entry.deps[i]));
      if (changed) {
        states.set(key, { deps, ran: true });
        pendingEffects.push({ key, effect });
      }
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const [, bump] = React.useReducer((n) => n + 1, 0);
      React.useEffect(() => subscribe(bump), [subscribe]);
      return getSnapshot();
    },
  };

  function expand(node, prefix) {
    if (node == null || typeof node === 'boolean') return null;
    if (typeof node === 'string' || typeof node === 'number') return node;
    if (Array.isArray(node)) return node.map((child, i) => expand(child, `${prefix}.${i}`));
    if (node.type === React.Fragment) return expand(node.props?.children, `${prefix}.f`);
    if (typeof node.type === 'function') {
      const prevPath = path;
      const prevHook = hookIndex;
      path = `${prefix}/${node.type.name || 'anon'}:${node.props?.key ?? ''}`;
      hookIndex = 0;
      const out = node.type(node.props ?? {});
      path = prevPath;
      hookIndex = prevHook;
      return expand(out, `${prefix}/${node.type.name || 'anon'}`);
    }
    return {
      type: node.type,
      props: {
        ...node.props,
        children: expand(node.props?.children, `${prefix}.${String(node.type)}`),
        ...(node.props?.footer !== undefined ? { footer: expand(node.props.footer, `${prefix}.footer`) } : {}),
      },
    };
  }

  let rendering = false;
  let dirty = false;
  function rerender() {
    if (!renderFn) return;
    if (rendering) {
      dirty = true;
      return;
    }
    do {
      dirty = false;
      rendering = true;
      tree = expand(renderFn(), 'root');
      rendering = false;
      while (pendingEffects.length) {
        const { key, effect } = pendingEffects.shift();
        activeCleanups.get(key)?.();
        const cleanup = effect();
        if (typeof cleanup === 'function') activeCleanups.set(key, cleanup);
      }
    } while (dirty);
  }

  function findAll(predicate, node = tree, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      for (const item of node) findAll(predicate, item, out);
      return out;
    }
    if (predicate(node)) out.push(node);
    if (node.props?.children !== undefined) findAll(predicate, node.props.children, out);
    if (node.props?.footer !== undefined) findAll(predicate, node.props.footer, out);
    return out;
  }

  function textOf(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    return textOf(node.props?.children);
  }

  const primitives = new Proxy(
    {
      Button: ({ children, ...props }) => React.createElement('button', props, children),
      Input: (props) => React.createElement('input', props),
      Modal: ({ children, footer, ...props }) => React.createElement('modal', { ...props, footer }, children),
      Switch: (props) => React.createElement('switch', props),
      Checkbox: (props) => React.createElement('checkbox', props),
      SegmentedControl: (props) => React.createElement('segmented', props),
      StateDot: (props) => React.createElement('dot', props),
      Tag: ({ children, ...props }) => React.createElement('tag', props, children),
      Tooltip: ({ children }) => children,
      Menu: ({ children, ...props }) => React.createElement('menu', props, children),
      isMobileDevice: () => false,
      relativeTime: () => ({ unit: 'now', n: 0 }),
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        return (props) => React.createElement(String(prop), props);
      },
    },
  );

  const listeners = new Set();
  const requests = [];
  let handler = async () => ({ ok: true, body: {} });
  let timers = [];

  const sandbox = {
    console,
    URL,
    URLSearchParams,
    AbortController,
    AbortSignal,
    DOMException,
    Event,
    EventTarget,
    CustomEvent,
    crypto,
    setTimeout(fn, ms) {
      const id = { fn, ms, cleared: false };
      timers.push(id);
      return id;
    },
    clearTimeout(id) {
      if (id) id.cleared = true;
    },
    fetch: async (url, init) => {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
      requests.push({ url: String(url), headers: init.headers, body });
      const res = await handler(body);
      return {
        ok: res.ok !== false,
        status: res.ok === false ? 400 : 200,
        json: async () => res.body,
      };
    },
    document: {
      baseURI: 'https://dsh.example/app/index.html',
      hidden: false,
      documentElement: { lang: 'en' },
      addEventListener(name, fn) {
        if (name === 'visibilitychange') listeners.add(fn);
      },
      removeEventListener(name, fn) {
        if (name === 'visibilitychange') listeners.delete(fn);
      },
    },
    window: null,
  };
  sandbox.window = sandbox;
  let loaded;
  sandbox.__ModuleLoader__ = {
    load(def) {
      loaded = def;
    },
  };
  vm.runInNewContext(bundle, sandbox);

  const exports = loaded.factory((id) => {
    if (id === 'react') return React;
    if (id === 'react-dom') return { createPortal: (node) => node };
    if (id === '@deepseek-ai/dsh-client-ui-primitives/client') return primitives;
    if (id === '@deepseek-ai/dsh-client-ui-settings-models/client') return { apply() {} };
    throw new Error('unexpected require: ' + id);
  });

  const mainSlots = new Map();
  const effects = [];
  const localeListeners = new Set();
  let lang = 'en';
  const ctx = {
    locale: {
      getSnapshot: () => ({ active: lang }),
      subscribe(fn) {
        localeListeners.add(fn);
        return () => localeListeners.delete(fn);
      },
      bind: () => ({}),
    },
    effect(work) {
      const stop = work();
      if (typeof stop === 'function') effects.push(stop);
    },
    slots: {
      entries: () => [],
      inject(_slot, register) {
        register();
      },
      register(opts, view) {
        if (opts.name === 'main' && opts.key) mainSlots.set(opts.key, view);
        return () => {};
      },
    },
    contextMenus: { opener: {}, notify() {}, register: () => () => {} },
    sidebarRight: { mounted: { set() {}, getSnapshot: () => undefined, subscribe: () => () => {} } },
    layout: {
      panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
      selectPanel() {},
    },
    connection: { rpc: { call: async () => ({ ok: true }) }, openWebSocket() {} },
    remote: { openRemoteStream: async function* () {} },
    sessions: { retainAgentScope() {}, retain() {} },
    modelDirectories: { directoryFor() {} },
    commandUi: { live: { contributions: new Map() } },
    inputTriggers: { sessionOf() {} },
    conversation: { createDrafts: () => [], releaseDraftAttachments() {}, retryFileUpload() {} },
    fileUpload: {},
    settingsSchema: {},
    configForms: { get() {} },
  };

  exports.apply(ctx);

  return {
    ctx,
    mainSlots,
    effects,
    localeListeners,
    requests,
    setHandler(fn) {
      handler = fn;
    },
    mount(fn) {
      renderFn = fn;
      rerender();
    },
    async flushTimers() {
      const batch = timers.splice(0).filter((t) => !t.cleared);
      for (const timer of batch) timer.fn();
      await new Promise((resolve) => setImmediate(resolve));
    },
    async tick() {
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    },
    findAll,
    textOf,
    dispose() {
      for (const stop of activeCleanups.values()) stop();
      activeCleanups.clear();
      for (const stop of effects.splice(0)) stop();
    },
  };
}

test('locale.subscribe unsubscribes cleanly when plugin effects are disposed', () => {
  const app = createHarness();
  assert.equal(app.localeListeners.size, 1);
  app.dispose();
  assert.equal(app.localeListeners.size, 0);
});

test('ServerDetail clears stale reconnect errors on new failures and surfaces job detail', async (t) => {
  const app = createHarness();
  t.after(() => app.dispose());
  const server = { id: 'ssh-1', address: 'deploy@10.0.0.1', fingerprint: 'SHA256:abc' };
  let inspectReply = { ok: false, body: { error: 'sshOffline' } };
  app.setHandler(async (body) => {
    if (body.action === 'list') return { body: { servers: [server] } };
    if (body.action === 'inspect') {
      if (body.retry) return { ok: false, body: { error: 'sshAuth' } };
      return inspectReply;
    }
    return { body: {} };
  });

  const ServerPanel = app.mainSlots.get('dsh-multi-server.servers');
  app.mount(() => ({ type: ServerPanel, props: {} }));
  await app.tick();
  assert.equal(app.requests[0].url, 'https://dsh.example/app/api/dsh-multi-server');

  const row = app.findAll((n) => n.type === 'button' && app.textOf(n).includes('deploy@10.0.0.1'))[0];
  row.props.onClick();
  await app.tick();

  let alert = app.findAll((n) => n.type === 'p' && n.props.role === 'alert')[0];
  assert.match(app.textOf(alert), /Could not reach the SSH server/);
  const reconnectBtn = app.findAll((n) => n.type === 'button' && app.textOf(n) === 'Reconnect')[0];
  reconnectBtn.props.onClick();
  await app.tick();
  alert = app.findAll((n) => n.type === 'p' && n.props.role === 'alert')[0];
  assert.match(app.textOf(alert), /SSH sign-in failed/);

  inspectReply = { ok: false, body: { error: 'timeout' } };
  await app.flushTimers();
  await app.tick();
  alert = app.findAll((n) => n.type === 'p' && n.props.role === 'alert')[0];
  assert.match(app.textOf(alert), /Request timed out/);
  assert.equal(app.findAll((n) => n.type === 'button' && app.textOf(n) === 'Retry').length, 1);
  assert.equal(app.findAll((n) => n.type === 'button' && app.textOf(n) === 'Reconnect').length, 0);

  inspectReply = { ok: true, body: { dsh: 'ready', resources: {} } };
  await app.flushTimers();
  await app.tick();
  assert.equal(app.findAll((n) => n.type === 'p' && n.props.role === 'alert').length, 0);
  inspectReply = { ok: false, body: { error: 'operation' } };
  await app.flushTimers();
  await app.tick();
  alert = app.findAll((n) => n.type === 'p' && n.props.role === 'alert')[0];
  assert.match(app.textOf(alert), /Action failed/);
  assert.equal(app.findAll((n) => n.type === 'button' && app.textOf(n) === 'Retry').length, 1);

  inspectReply = {
    ok: true,
    body: {
      dsh: 'absent',
      resources: {},
      job: {
        kind: 'installDsh',
        state: 'failed',
        error: 'oneclick',
        detail: '操作未完成。端口 3080 已被占用。',
        started: 123,
      },
    },
  };
  await app.flushTimers();
  await app.tick();
  alert = app.findAll((n) => n.type === 'p' && n.props.role === 'alert')[0];
  assert.match(app.textOf(alert), /Could not install DSH/);
  assert.match(app.textOf(alert), /端口 3080 已被占用/);
});

test('non-destructive actions run directly without confirmation modals while disabling still confirms', async (t) => {
  const app = createHarness();
  t.after(() => app.dispose());
  const server = { id: 'ssh-1', address: 'deploy@10.0.0.1', fingerprint: 'SHA256:abc' };
  let snapshot = { dsh: 'inactive', deployment: 'oneclick', resources: {} };
  const managed = [];
  app.setHandler(async (body) => {
    if (body.action === 'list') return { body: { servers: [server] } };
    if (body.action === 'inspect') return { body: snapshot };
    if (body.action === 'manage') {
      managed.push(body.intent);
      return { body: { kind: body.intent.kind, state: 'running', started: Date.now() } };
    }
    if (body.action === 'remote' && body.command.action === 'plugins') {
      return {
        body: [
          {
            name: '@example/enabled',
            enabled: true,
            locked: false,
            removable: true,
            updatable: false,
            broken: false,
          },
          {
            name: '@example/disabled',
            enabled: false,
            locked: false,
            removable: true,
            updatable: false,
            broken: false,
          },
        ],
      };
    }
    return { body: {} };
  });

  const ServerPanel = app.mainSlots.get('dsh-multi-server.servers');
  app.mount(() => ({ type: ServerPanel, props: {} }));
  await app.tick();
  app.findAll((n) => n.type === 'button' && app.textOf(n).includes('deploy@10.0.0.1'))[0].props.onClick();
  await app.tick();

  app.findAll((n) => n.type === 'button' && app.textOf(n) === 'Start DSH')[0].props.onClick();
  await app.tick();
  assert.deepEqual(managed, [{ kind: 'startDsh' }]);
  assert.equal(app.findAll((n) => n.type === 'modal').length, 0);

  snapshot = { dsh: 'missing', deployment: 'oneclick', resources: {} };
  await app.flushTimers();
  await app.tick();
  app.findAll((n) => n.type === 'button' && app.textOf(n) === 'Install Multi Server')[0].props.onClick();
  await app.tick();
  assert.deepEqual(managed.at(-1), { kind: 'installBridge' });
  assert.equal(app.findAll((n) => n.type === 'modal').length, 0);

  snapshot = { dsh: 'ready', deployment: 'oneclick', plugins: true, resources: {} };
  await app.flushTimers();
  await app.tick();
  const details = app.findAll((n) => n.type === 'details' && n.props.className === 'card plugin-panel')[0];
  details.props.onToggle({ currentTarget: { open: true } });
  await app.tick();
  app.findAll((n) => n.type === 'button' && app.textOf(n).includes('Show 1 disabled plugin'))[0].props.onClick();
  await app.tick();

  const disabledSwitch = app.findAll((n) => n.type === 'switch' && n.props.label === '@example/disabled')[0];
  disabledSwitch.props.onChange(true);
  await app.tick();
  assert.deepEqual(managed.at(-1), { kind: 'enable', name: '@example/disabled' });
  assert.equal(app.findAll((n) => n.type === 'modal').length, 0);

  const enabledSwitch = app.findAll((n) => n.type === 'switch' && n.props.label === '@example/enabled')[0];
  enabledSwitch.props.onChange(false);
  await app.tick();
  assert.equal(app.findAll((n) => n.type === 'modal').length, 1);
});

test('DshSettingsDialog omits revision on save and displays configRead failure detail', async (t) => {
  const app = createHarness();
  t.after(() => app.dispose());
  const server = { id: 'ssh-1', address: 'deploy@10.0.0.1', fingerprint: 'SHA256:abc' };
  let configReply = { ok: false, body: { error: 'configRead', detail: '已有一个管理进程正在运行' } };
  const managed = [];
  app.setHandler(async (body) => {
    if (body.action === 'list') return { body: { servers: [server] } };
    if (body.action === 'inspect') return { body: { dsh: 'ready', deployment: 'oneclick', resources: {} } };
    if (body.action === 'dshConfig') return configReply;
    if (body.action === 'manage') {
      managed.push(body.intent);
      return { body: { kind: body.intent.kind, state: 'running', started: Date.now() } };
    }
    return { body: {} };
  });

  const ServerPanel = app.mainSlots.get('dsh-multi-server.servers');
  app.mount(() => ({ type: ServerPanel, props: {} }));
  await app.tick();
  app.findAll((n) => n.type === 'button' && app.textOf(n).includes('deploy@10.0.0.1'))[0].props.onClick();
  await app.tick();
  app.findAll((n) => n.type === 'button' && app.textOf(n) === 'Edit settings')[0].props.onClick();
  await app.tick();

  const notice = app.findAll((n) => n.type === 'p' && n.props.className === 'notice')[0];
  assert.match(app.textOf(notice), /已有一个管理进程正在运行/);

  configReply = { ok: true, body: { user: 'dsh-web', domain: '', https: false, version: '0.3.0-rc.4' } };
  app.findAll((n) => n.type === 'button' && app.textOf(n) === 'Retry')[0].props.onClick();
  await app.tick();
  const runAs = app.findAll((n) => n.type === 'menu')[1];
  runAs.props.onSelect('root');
  const form = app.findAll((n) => n.type === 'form')[0];
  form.props.onSubmit({ preventDefault() {} });
  await app.tick();
  assert.deepEqual(managed, [{ kind: 'configureDsh', options: { user: 'root', domain: '', https: false } }]);
  assert.equal('revision' in managed[0], false);
});
