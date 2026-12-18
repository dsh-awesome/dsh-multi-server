import { name, type Server } from '../../shared';
import { newRequestId } from './request';
import { createGateway } from './gateway';
import type { ClientContext, Reference } from '../context';

export interface Target {
  id: string;
  address: string;
  workspaceId: string;
  workspace: string;
  sessionId: string;
  create: boolean;
  title: string;
}

export function createNavigation(ctx: ClientContext) {
  const { layout } = ctx;
  const servers = new Map<string, Server>();
  let view: Reference | undefined;
  let current: Target | null = null;
  const changes = new EventTarget();
  const active = () => layout.panelInfo.getSnapshot().activePanelId === name;

  return {
    servers,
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
    open(target: Omit<Target, 'sessionId' | 'create'> & { sessionId?: string }) {
      current = { ...target, sessionId: target.sessionId ?? newRequestId(), create: !target.sessionId };
      if (!active()) layout.selectPanel(name);
      changes.dispatchEvent(new Event('select'));
    },
    updateSession(target: Target, workspaceId: string, workspace: string, title = target.title) {
      if (
        current !== target ||
        (current.workspaceId === workspaceId && current.workspace === workspace && current.title === title)
      )
        return;
      current = { ...current, workspaceId, workspace, title };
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
