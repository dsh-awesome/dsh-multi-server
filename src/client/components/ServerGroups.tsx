import * as React from 'react';
import { createPortal } from 'react-dom';

import {
  ungroupedId,
  type RemoteReply,
  type Server,
  type Snapshot,
  type Workspace,
  type WorkspaceChange,
} from '../../shared';
import type { ClientContext, WorkspaceMenu } from '../context';
import { useAction, useQuery } from '../hooks/use-request';
import { shortAddress } from '../lib/format';
import type { Navigation, Target } from '../lib/navigation';
import { text, workspaceTitle } from '../locale';
import { ActionDialog } from './ActionDialog';
import { Field } from './Field';
import { WorkspaceGroup } from './WorkspaceGroup';

interface Props {
  css: Record<string, string>;
  server: Server;
  selected: Target | null;
  navigation: Navigation;
  list: Element | null;
  menu: WorkspaceMenu;
  notify: ClientContext['contextMenus']['notify'];
}

type Dialog = { action: 'rename'; workspace: string; title: string } | { action: 'remove'; workspace: string };

export function ServerGroups({ list, notify, ...props }: Props) {
  const { server, navigation, menu, selected } = props;
  const { t } = menu;
  const [dialog, setDialog] = React.useState<Dialog>();
  const { run, pending, error: failure, clearError } = useAction();
  // A collapsed sidebar shows no groups. Load once for the workspace picker and resume polling on expand.
  const { data, refresh, error } = useQuery<Workspace[]>(
    { action: 'remote', id: server.id, command: { action: 'catalog' } },
    list ? 15000 : 0,
    list ? 60000 : 0,
  );
  React.useEffect(() => navigation.onRefresh(refresh), [navigation, refresh]);
  // A failed catalog waits a minute. Watch the cached status meanwhile and reload once DSH answers again.
  const probe = useQuery<Snapshot>(list && error ? { action: 'inspect', id: server.id } : null, 5000);
  const status = probe.error ? undefined : probe.data?.dsh;
  React.useEffect(() => {
    if (status === 'ready') refresh();
  }, [status, refresh]);
  React.useEffect(() => {
    if (!data || error) return;
    navigation.setWorkspaces(server, data);
    return () => navigation.setWorkspaces(server);
  }, [server, navigation, data, error]);

  // A different DSH window may have renamed or removed the current workspace.
  React.useEffect(() => {
    if (selected?.id !== server.id || !data || error) return;
    const group = data.find((item) => item.id === selected.workspaceId) ?? data.find((item) => item.id === ungroupedId);
    const session = group?.sessions.find((item) => item.id === selected.sessionId);
    if (!group || (!session && group.id !== selected.workspaceId)) return;
    const name = group.id === ungroupedId ? t('group.ungrouped') : workspaceTitle(group.title);
    const title = session ? session.title || text.session.untitled : selected.title;
    const blank = selected.blank && !session;
    if (
      group.id !== selected.workspaceId ||
      name !== selected.workspace ||
      title !== selected.title ||
      blank !== selected.blank
    )
      navigation.updateSession(selected, { workspaceId: group.id, workspace: name, title, blank });
  }, [data, error, selected, server.id, navigation, t]);

  const target = dialog && data?.find((item) => item.id === dialog.workspace);
  React.useEffect(() => {
    if (!list || error || !target) setDialog(undefined);
  }, [list, error, target]);

  if (error || !list || !data) return null;

  function open(next: Dialog) {
    if (pending) return;
    clearError();
    setDialog(next);
  }

  async function submit(change: Extract<WorkspaceChange, { workspace: string }>) {
    const result = await run<RemoteReply['workspaceChange']>({
      action: 'remote',
      id: server.id,
      command: { action: 'workspaceChange', change },
    });
    if (!result) {
      if (change.action === 'archive_all_sessions') notify(t('toast.workspaceSessionsArchiveFailed'));
      return;
    }
    if ('active' in result || 'archived' in result) {
      const success = 'archived' in result;
      const n = success ? result.archived : result.active;
      const key = success ? 'toast.workspaceSessionsArchived' : 'toast.workspaceSessionsActive';
      notify(t(key + (n === 1 ? '.one' : '.other'), { n }), success);
      if (!success) return;
    }
    const current = navigation.selected();
    if (current?.id === server.id && current.workspaceId === change.workspace) {
      if ('removed' in result)
        navigation.updateSession(current, { workspaceId: ungroupedId, workspace: t('group.ungrouped') });
      if ('archived' in result && result.archived > 0) navigation.back();
    }
    refresh();
    setDialog(undefined);
  }

  const rows = createPortal(
    data.map((item) => {
      const workspace = item.id;
      const actions = {
        empty: pending || !item.sessions.length,
        rename: () => open({ action: 'rename', workspace, title: workspaceTitle(item.title) }),
        archive: () => submit({ action: 'archive_all_sessions', workspace }),
        remove: () => open({ action: 'remove', workspace }),
      };
      return <WorkspaceGroup key={workspace} {...props} workspace={item} actions={actions} />;
    }),
    list,
  );
  if (!target || !dialog) return rows;

  const rename = dialog.action === 'rename';
  const title = rename ? dialog.title.trim() : '';
  const duplicate =
    rename && (failure === 'conflict' || data.some((item) => item.id !== target.id && item.title === title));
  const name = workspaceTitle(target.title);
  const label = t(rename ? 'rename' : 'delete.workspace');

  return (
    <>
      {rows}
      <ActionDialog
        title={rename ? t('rename.workspace.title') : label}
        description={rename ? undefined : t('delete.desc', { name })}
        server={shortAddress(server.address)}
        confirmLabel={label}
        pending={pending}
        danger={!rename}
        disabled={rename && (!title || title === name || duplicate)}
        error={duplicate ? undefined : failure}
        onConfirm={() => submit(rename ? { ...dialog, title } : dialog)}
        onCancel={() => setDialog(undefined)}
      >
        {rename && (
          <Field
            initialFocus="select"
            label={t('field.workspaceName')}
            placeholder={name}
            value={dialog.title}
            disabled={pending}
            error={duplicate ? t('conflict.named', { name: title }) : undefined}
            onChange={(title) => open({ ...dialog, title })}
          />
        )}
        {!rename && pending && (
          <div className={props.css.deleteStatus} role="status">
            {t('delete.pending')}
          </div>
        )}
      </ActionDialog>
    </>
  );
}
