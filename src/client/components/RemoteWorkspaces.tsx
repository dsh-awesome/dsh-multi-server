import * as React from 'react';

import type { Dashboard } from '../../shared';
import type { ClientContext, WorkspaceMenu } from '../context';
import { useQuery } from '../hooks/use-request';
import type { Navigation } from '../lib/navigation';
import { ServerGroups } from './ServerGroups';

// DSH scopes its CSS modules per build. Use the classes loaded by the host.
function workspaceStyles(file: 'WorkspaceBrowser' | 'Rows') {
  const selector = `style[data-plugin="@deepseek-ai/dsh-client-ui-workspace"][data-path$="/${file}.module.css"]`;
  const css = document.querySelector(selector)?.textContent ?? '';
  return Object.fromEntries(Array.from(css.matchAll(/\.([\w-]+_([a-zA-Z]\w*))/g), ([, name, key]) => [key, name]));
}

interface Props {
  navigation: Navigation;
  wide: boolean;
  menu: WorkspaceMenu;
  contextMenus: ClientContext['contextMenus'];
}

export function RemoteWorkspaces({ navigation, wide, menu, contextMenus }: Props) {
  const [list, setList] = React.useState<Element | null>(null);
  const selected = React.useSyncExternalStore(navigation.subscribe, navigation.selected);
  const { data, refresh } = useQuery<Dashboard>({ action: 'list' }, 15000);
  React.useEffect(() => navigation.onRefresh(refresh), [navigation, refresh]);

  const css = React.useMemo<Record<string, string>>(() => {
    const { list, groupSection, deleteStatus } = workspaceStyles('WorkspaceBrowser');
    return { ...workspaceStyles('Rows'), list, groupSection, deleteStatus };
  }, []);

  // DSH replaces its tree during search. Keep remote groups in the regular list only.
  React.useLayoutEffect(() => {
    if (!wide) return;
    const area = document.querySelector('[data-sidebar-scrollport] [data-sidebar-list-area]');
    if (!area || !css.list || !css.groupSection || !css.projectRow) return;
    const update = () => setList(area.querySelector(`[role="tree"].${CSS.escape(css.list)}`));
    update();
    const observer = new MutationObserver(update);
    observer.observe(area, { childList: true });
    return () => {
      observer.disconnect();
      setList(null);
    };
  }, [css, wide]);

  React.useEffect(() => {
    if (selected && data && !data.servers.some((server) => server.id === selected.id)) navigation.back();
  }, [data, selected, navigation]);

  // A distinct target keeps local workspace actions and Finder off remote rows.
  const { t } = menu;
  React.useEffect(() => {
    return contextMenus.register({
      id: 'dsh-multi-server.workspace',
      target: 'dsh-multi-server.workspace',
      order: 100,
      resolve: (target) => [
        { id: 'rename', label: t('rename'), icon: { key: 'workspace.rename' }, run: target.rename },
        {
          id: 'archiveAllSessions',
          label: t('menu.archiveAllSessions'),
          icon: { key: 'workspace.archive' },
          disabled: target.empty,
          run: target.archive,
        },
        {
          id: 'delete',
          label: t('delete.workspace'),
          icon: { key: 'workspace.delete' },
          danger: true,
          separatorBefore: true,
          run: target.remove,
        },
      ],
    });
  }, [contextMenus, t]);

  return data?.servers.map((server) => (
    <ServerGroups
      key={server.id}
      list={list}
      menu={menu}
      notify={contextMenus.notify}
      css={css}
      server={server}
      selected={selected}
      navigation={navigation}
    />
  ));
}
