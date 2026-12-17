import * as React from 'react';

import type { RemoteReply, Server, WorkspaceCommand } from '../../shared';
import type { DirectoryFlowProps } from '../context';
import { useAction } from '../hooks/use-request';
import { shortAddress } from '../lib/format';
import type { Navigation } from '../lib/navigation';
import { request } from '../lib/request';
import { text, workspaceTitle } from '../locale';
import { ActionDialog } from './ActionDialog';
import { Field } from './Field';

interface Props {
  server: Server;
  navigation: Navigation;
  flow: DirectoryFlowProps;
}

function directory(id: string, command: WorkspaceCommand, signal?: AbortSignal) {
  return request(JSON.stringify({ action: 'remote', id, command }), signal ?? new AbortController().signal);
}

export function RemoteDirectory({ server, navigation, flow }: Props) {
  const [manual, setManual] = React.useState(false);
  const [path, setPath] = React.useState('');
  const { run, pending, error } = useAction();
  const { id, address } = server;
  const listDirectory = React.useCallback(
    async (path?: string, signal?: AbortSignal) => {
      const value = await directory(id, { action: 'directory', path }, signal);
      if (value === null) {
        if (!signal?.aborted) setManual(true);
        throw new Error(text.workspace.path);
      }
      return value;
    },
    [id],
  );
  const createDirectory = React.useCallback(
    (path: string, name: string) => directory(id, { action: 'mkdir', path, name }),
    [id],
  );
  async function add(path: string) {
    const workspace = await run<RemoteReply['workspace']>({
      action: 'remote',
      id,
      command: { action: 'workspace', path },
    });
    if (!workspace) return;
    flow.onCancel();
    navigation.refresh();
    navigation.open({
      id,
      address: shortAddress(address),
      workspaceId: workspace.id,
      workspace: workspaceTitle(workspace.title),
      title: text.session.create,
    });
  }
  if (manual || error)
    return (
      <ActionDialog
        title={text.workspace.add}
        description={address}
        confirmLabel={text.workspace.add}
        pending={pending}
        disabled={!path.trim()}
        error={error}
        onConfirm={() => add(path)}
        onCancel={flow.onCancel}
      >
        <Field
          initialFocus
          label={text.workspace.path}
          placeholder="/home/user/project"
          disabled={pending}
          value={path}
          onChange={setPath}
        />
      </ActionDialog>
    );
  return flow.renderFactorySlot('directory.browser.dialog', {
    open: true,
    busy: pending,
    listDirectory,
    createDirectory,
    onOpen: (path: string) => {
      setPath(path);
      void add(path);
    },
    onClose: flow.onCancel,
  });
}
