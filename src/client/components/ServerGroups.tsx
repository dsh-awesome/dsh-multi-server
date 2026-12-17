import * as React from 'react';
import { createPortal } from 'react-dom';

import type { Server, Workspace } from '../../shared';
import { useQuery } from '../hooks/use-request';
import type { Navigation, Target } from '../lib/navigation';
import { WorkspaceGroup } from './WorkspaceGroup';

interface Props {
  css: Record<string, string>;
  server: Server;
  selected: Target | null;
  navigation: Navigation;
  list: Element | null;
}

export function ServerGroups({ list, ...props }: Props) {
  const { server, navigation } = props;
  // A collapsed sidebar shows no groups. Load once for the workspace picker and resume polling on expand.
  const { data, refresh, error } = useQuery<Workspace[]>(
    { action: 'remote', id: server.id, command: { action: 'catalog' } },
    list ? 15000 : 0,
    list ? 60000 : 0,
  );
  React.useEffect(() => navigation.onRefresh(refresh), [navigation, refresh]);
  React.useEffect(() => {
    if (!data || error) return;
    navigation.servers.set(server.id, server);
    return () => {
      navigation.servers.delete(server.id);
    };
  }, [server, navigation, data, error]);
  if (error || !list) return null;
  return createPortal(
    data?.map((workspace) => <WorkspaceGroup key={workspace.id} {...props} workspace={workspace} />),
    list,
  );
}
