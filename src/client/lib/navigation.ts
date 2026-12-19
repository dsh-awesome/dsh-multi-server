import { name, type Server, type Workspace } from '../../shared';
import { text, workspaceTitle } from '../locale';
import { shortAddress } from './format';
import { newRequestId } from './request';
import { createGateway } from './gateway';
import type { ClientContext, Reference } from '../context';

interface Destination {
  id: string;
  address: string;
  workspaceId: string;
  workspace: string;
  sessionId?: string;
  title: string;
}

export interface Target extends Destination {
  key: string;
  blank: boolean;
}

export function workspaceTarget(server: Server, workspace: Pick<Workspace, 'id' | 'title'>) {
  return {
    id: server.id,
    address: shortAddress(server.address),
    workspaceId: workspace.id,
    workspace: workspaceTitle(workspace.title),
    title: text.session.create,
  };
}

export function createNavigation(ctx: ClientContext) {
  const { layout } = ctx;
  let servers = new Map<string, Server & { workspaces: Workspace[] }>();
  let view: Reference | undefined;
  let current: Target | null = null;
  const changes = new EventTarget();
  const active = () => layout.panelInfo.getSnapshot().activePanelId === name;

  return {
    servers: () => servers,
    onServers(update: () => void) {
      changes.addEventListener('servers', update);
      return () => changes.removeEventListener('servers', update);
    },
    setWorkspaces(server: Server, workspaces?: Workspace[]) {
      servers = new Map(servers);
      if (workspaces) servers.set(server.id, { ...server, workspaces });
      else servers.delete(server.id);
      changes.dispatchEvent(new Event('servers'));
    },
    route: createGateway(ctx),
    view: () => view,
    onView(update: () => void) {
      changes.addEventListener('view', update);
      return () => changes.removeEventListener('view', update);
    },
    mount(ref: Reference) {
      view = ref;
      changes.dispatchEvent(new Event('view'));
      return () => {
        if (view !== ref) return;
        view = undefined;
        changes.dispatchEvent(new Event('view'));
      };
    },
    selected: () => (active() ? current : null),
    subscribe(notify: () => void) {
      const detach = layout.panelInfo.subscribe(notify);
      changes.addEventListener('select', notify);
      return () => {
        detach();
        changes.removeEventListener('select', notify);
      };
    },
    open(target: Destination) {
      if (
        active() &&
        current?.id === target.id &&
        current.workspaceId === target.workspaceId &&
        (target.sessionId ? target.sessionId === current.sessionId : current.blank)
      )
        return;
      current = { ...target, key: newRequestId(), blank: !target.sessionId };
      if (!active()) layout.selectPanel(name);
      changes.dispatchEvent(new Event('select'));
    },
    updateSession(
      target: Target,
      patch: Partial<Pick<Target, 'workspaceId' | 'workspace' | 'sessionId' | 'title' | 'blank'>>,
    ) {
      if (current?.key !== target.key) return;
      current = { ...current, ...patch };
      changes.dispatchEvent(new Event('select'));
    },
    back() {
      if (active()) layout.selectPanel(null);
    },
    refresh() {
      changes.dispatchEvent(new Event('refresh'));
    },
    onRefresh(refresh: () => void) {
      changes.addEventListener('refresh', refresh);
      return () => changes.removeEventListener('refresh', refresh);
    },
  };
}

export type Navigation = ReturnType<typeof createNavigation>;
