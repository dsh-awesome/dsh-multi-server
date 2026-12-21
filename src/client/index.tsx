import * as React from 'react';
import { IconHubOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { conversationSlot, name, serversPanel, ungroupedId } from '../shared';
import { DirectoryChoice } from './components/DirectoryChoice';
import { RemoteWorkspaces } from './components/RemoteWorkspaces';
import { Rightbar } from './components/Rightbar';
import { RightbarSeat } from './components/RightbarSeat';
import type {
  ClientContext,
  DirectoryFlowProps,
  PanelProps,
  RightbarProps,
  WorkspaceMenu,
  WorkspacePickerProps,
} from './context';
import { bindModels } from './lib/models';
import { createNavigation, workspaceTarget } from './lib/navigation';
import { wrapSlot } from './lib/slots';
import { bindLocale, localized, text } from './locale';
import { RemoteSession } from './pages/RemoteSession';
import { ServerPanel } from './pages/ServerPanel';

export const inject = [
  'slots',
  'contextMenus',
  'locale',
  'connection',
  'remote',
  'sidebarRight',
  'layout',
  'sessions',
  'uiSession',
  'modelDirectories',
  'commandUi',
  'inputTriggers',
  'conversation',
  'fileUpload',
  'settingsSchema',
  'configForms',
];

export function apply(ctx: ClientContext) {
  if (ctx.effect) ctx.effect(() => bindLocale(ctx.locale));
  else bindLocale(ctx.locale);
  bindModels(ctx);
  const navigation = createNavigation(ctx);
  wrapSlot<RightbarProps>(ctx, 'rightbar', (Native) => (props) => (
    <Rightbar {...props} Native={Native} navigation={navigation} mounted={ctx.sidebarRight.mounted} />
  ));
  wrapSlot<{ sessionId: string }>(ctx, 'rightbar.session', (Seat) => (props) => (
    <RightbarSeat {...props} Seat={Seat} navigation={navigation} slots={ctx.slots} />
  ));
  for (const slot of ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow']) {
    wrapSlot<DirectoryFlowProps>(
      ctx,
      slot,
      (Local) => (flow) =>
        flow.open ? <DirectoryChoice {...flow} Local={Local} navigation={navigation} /> : <Local {...flow} />,
    );
  }
  wrapSlot<WorkspacePickerProps>(ctx, 'conversation.hero.workspace', (Picker) => (props) => {
    const local = props.useWorkspaces((state) => state);
    const servers = React.useSyncExternalStore(navigation.onServers, navigation.servers);
    const remote = new Map<string, ReturnType<typeof workspaceTarget>>();
    const items = [...local.items];
    if (props.open) {
      for (const server of servers.values()) {
        for (const workspace of server.workspaces) {
          if (workspace.id === ungroupedId) continue;
          const target = workspaceTarget(server, workspace);
          const workspaceId = server.id + '/' + workspace.id;
          remote.set(workspaceId, target);
          items.push({
            workspaceId,
            title: target.workspace + ' · ' + target.address,
            path: server.note || target.address,
          });
        }
      }
    }
    return (
      <Picker
        {...props}
        useWorkspaces={(select) => select({ ...local, items })}
        onPick={(id) => {
          const target = remote.get(id);
          if (!target) return props.onPick(id);
          props.onClose();
          navigation.open(target);
        }}
        renderSlot={(slot, flow) => props.renderSlot(slot, { ...flow, anchorRef: props.anchorRef })}
      />
    );
  });

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      { name: 'main', key: name, children: { [conversationSlot]: { kind: 'single', scope: 'session' } } },
      localized((props: PanelProps) => <RemoteSession {...props} navigation={navigation} ctx={ctx} />),
    ),
  );
  ctx.slots.inject(conversationSlot, () =>
    ctx.slots.register({ name: conversationSlot }, (props: object) => {
      const Conversation = ctx.slots.entries('main.conversation')[0]?.component;
      return Conversation ? <Conversation {...props} renderSlot={() => null} /> : null;
    }),
  );
  ctx.slots.inject('sidebar.footer.action', () =>
    ctx.slots.register(
      {
        name: 'sidebar.footer.action',
        id: name,
        order: 75,
        locale: 'workspace',
        inject: () => ({ hooks: { contextMenuOpener: ctx.contextMenus.opener } }),
      },
      localized((menu: WorkspaceMenu & { wide?: boolean }) => (
        <RemoteWorkspaces
          navigation={navigation}
          wide={menu.wide ?? true}
          menu={menu}
          contextMenus={ctx.contextMenus}
        />
      )),
    ),
  );
  ctx.slots.inject('main', () =>
    ctx.slots.register(
      { name: 'main', key: serversPanel },
      localized(() => <ServerPanel onChange={navigation.refresh} />),
    ),
  );
  // After the host's Plugins (0) and Automation tasks (10).
  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      { name: 'sidebar.panellist', id: serversPanel, order: 20, label: () => text.title },
      ({ size }: { size: number }) => <IconHubOutlineRegular size={size} />,
    ),
  );
}
