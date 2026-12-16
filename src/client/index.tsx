import * as React from 'react';
import { IconHubOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { name } from '../shared';
import { installRightbar } from './components/Rightbar';
import { installWorkspacePicker } from './components/WorkspacePicker';
import { RemoteWorkspaces } from './components/RemoteWorkspaces';
import type { ClientContext, PanelProps } from './context';
import { createNavigation } from './lib/navigation';
import { text } from './locale';
import { RemoteSession } from './pages/RemoteSession';
import { Settings } from './pages/Settings';

const packageName = '@dsh-awesome/dsh-multi-server';

export const inject = [
  'slots',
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
  const navigation = createNavigation(ctx);
  installRightbar(ctx, navigation);
  installWorkspacePicker(ctx, navigation);
  function PluginConfig({ view = 'page' }: { view?: 'page' | 'summary' }) {
    return view === 'page' ? <Settings embedded onChange={navigation.refresh} /> : null;
  }

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      { name: 'main', key: name, children: { 'dsh-multi-server.conversation': { kind: 'single', scope: 'session' } } },
      (props: PanelProps) => <RemoteSession {...props} navigation={navigation} ctx={ctx} />,
    ),
  );
  ctx.slots.inject('dsh-multi-server.conversation', () =>
    ctx.slots.register({ name: 'dsh-multi-server.conversation' }, (props: object) => {
      const { component: Conversation } = ctx.slots.entries('main.conversation')[0];
      return <Conversation {...props} renderSlot={() => null} />;
    }),
  );
  ctx.slots.inject('sidebar.footer.action', () =>
    ctx.slots.register(
      { name: 'sidebar.footer.action', id: name, order: 75 },
      ({ wide = true }: { wide?: boolean }) => <RemoteWorkspaces navigation={navigation} wide={wide} />,
    ),
  );
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register({ name: 'settings.section', id: name, order: 27, label: () => text.title }, () => (
      <Settings onChange={navigation.refresh} />
    )),
  );
  ctx.slots.inject('settings.section.icon', () =>
    ctx.slots.register({ name: 'settings.section.icon', id: name, order: 27 }, ({ size }: { size: number }) => (
      <IconHubOutlineMedium size={size} />
    )),
  );
  ctx.slots.inject('plugins.bundle.config', () =>
    ctx.slots.register({ name: 'plugins.bundle.config', key: packageName }, PluginConfig),
  );
  ctx.slots.inject('plugins.row.config', () =>
    ctx.slots.register({ name: 'plugins.row.config', key: packageName + '#' + name }, PluginConfig),
  );
}
