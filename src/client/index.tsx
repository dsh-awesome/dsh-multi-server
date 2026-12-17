import * as React from 'react';
import { IconHubOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { conversationSlot, name, serversPanel } from '../shared';
import { DirectoryChoice } from './components/DirectoryChoice';
import { PluginConfig } from './components/PluginConfig';
import { RemoteWorkspaces } from './components/RemoteWorkspaces';
import { Rightbar } from './components/Rightbar';
import { RightbarSeat } from './components/RightbarSeat';
import type { ClientContext, DirectoryFlowProps, PanelProps, RightbarProps } from './context';
import { createNavigation } from './lib/navigation';
import { wrapSlot } from './lib/slots';
import { bindLocale, localized, text } from './locale';
import { RemoteSession } from './pages/RemoteSession';
import { ServerPanel } from './pages/ServerPanel';

export const inject = [
  'slots',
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
];

export function apply(ctx: ClientContext) {
  bindLocale(ctx.locale);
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
      { name: 'sidebar.footer.action', id: name, order: 75 },
      localized(({ wide = true }: { wide?: boolean }) => <RemoteWorkspaces navigation={navigation} wide={wide} />),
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
  ctx.slots.inject('plugins.bundle.config', () =>
    ctx.slots.register(
      { name: 'plugins.bundle.config', key: '@dsh-awesome/' + name },
      localized(({ view }: { view: 'page' | 'summary' }) =>
        view === 'page' ? <PluginConfig open={() => ctx.layout.selectPanel(serversPanel)} /> : null,
      ),
    ),
  );
}
