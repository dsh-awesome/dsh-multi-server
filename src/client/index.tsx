import * as React from 'react';
import { IconHubOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { name } from '../shared';
import type { ClientContext } from './context';
import { text } from './locale';
import { Settings } from './pages/Settings';

export const inject = ['slots'];

export function apply(ctx: ClientContext) {
  function PluginConfig({ view = 'page' }: { view?: 'page' | 'summary' }) {
    return view === 'page' ? <Settings embedded /> : null;
  }

  ctx.slots.inject('settings.section', () =>
    ctx.slots.register({ name: 'settings.section', id: name, order: 27, label: () => text.title }, () => <Settings />),
  );
  ctx.slots.inject('settings.section.icon', () =>
    ctx.slots.register({ name: 'settings.section.icon', id: name, order: 27 }, ({ size }: { size: number }) => (
      <IconHubOutlineMedium size={size} />
    )),
  );
  ctx.slots.inject('plugins.bundle.config', () =>
    ctx.slots.register({ name: 'plugins.bundle.config', key: name }, PluginConfig),
  );
  ctx.slots.inject('plugins.row.config', () =>
    ctx.slots.register({ name: 'plugins.row.config', key: name + '#' + name }, PluginConfig),
  );
}
