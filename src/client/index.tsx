import * as React from 'react';
import { IconHubOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { conversationSlot, name, serversPanel } from '../shared';
import { DirectoryChoice } from './components/DirectoryChoice';
import { RemoteWorkspaces } from './components/RemoteWorkspaces';
import { Rightbar } from './components/Rightbar';
import { RightbarSeat } from './components/RightbarSeat';
import type { ClientContext, DirectoryFlowProps, PanelProps, RightbarProps, WorkspaceMenu } from './context';
import { bindModels } from './lib/models';
import { createNavigation } from './lib/navigation';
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
  bindLocale(ctx.locale);
  bindModels(ctx);
  const navigation = createNavigation(ctx);
  wrapSlot<RightbarProps>(ctx, 'rightbar', (Native) => (props) => (
    <Rightbar {...props} Native={Native} navigation={navigation} mounted={ctx.sidebarRight.mounted} />
  ));
  wrapSlot<{ sessionId: string }>(ctx, 'rightbar.session', (Seat) => (props) => (
    <RightbarSeat {...props} Seat={Seat} navigation={navigation} slots={ctx.slots} />
  ));
  wrapSlot<DirectoryFlowProps>(
    ctx,
    'sidebar.workspaces.directoryFlow',
    (Local) => (flow) =>
      flow.open ? <DirectoryChoice {...flow} Local={Local} navigation={navigation} /> : <Local {...flow} />,
  );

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
