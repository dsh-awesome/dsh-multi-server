import * as React from 'react';
import {
  IconFolderOpenOutlineRegular,
  IconGlobeOutlineRegular,
  Menu,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Server } from '../../shared';
import type { DirectoryFlowProps } from '../context';
import { shortAddress } from '../lib/format';
import type { Navigation } from '../lib/navigation';
import { text } from '../locale';
import { RemoteDirectory } from './RemoteDirectory';

interface Props extends DirectoryFlowProps {
  Local: React.ComponentType<DirectoryFlowProps>;
  navigation: Navigation;
}

export function DirectoryChoice({ Local, navigation, ...flow }: Props) {
  const [servers] = React.useState(() => Array.from(navigation.servers().values()));
  const [selected, setSelected] = React.useState<Server | 'local'>();
  const anchor = React.useRef(
    document.querySelector<HTMLElement>('[data-sidebar-workspace-header] button[aria-keyshortcuts$="O" i]') ??
      Array.from(document.querySelectorAll<HTMLElement>('[data-sidebar-workspace-header] button')).at(-1) ??
      null,
  );
  if (!servers.length || selected === 'local') return <Local {...flow} />;
  if (selected) return <RemoteDirectory server={selected} navigation={navigation} flow={flow} />;
  const items = [
    { id: 'local', label: text.common.thisComputer, icon: <IconFolderOpenOutlineRegular size={14} /> },
    ...servers.map(({ id, address }) => ({
      id,
      label: shortAddress(address),
      icon: <IconGlobeOutlineRegular size={14} />,
    })),
  ];
  return (
    <Menu
      open
      anchor={null}
      anchorRef={flow.anchorRef ?? anchor}
      portal
      align="end"
      items={items}
      onSelect={(id) => setSelected(id === 'local' ? 'local' : servers.find((s) => s.id === id))}
      onClose={flow.onCancel}
    />
  );
}
