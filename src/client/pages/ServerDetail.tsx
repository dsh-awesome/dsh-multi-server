import * as React from 'react';
import {
  Button,
  IconChevronLeftOutlineMedium,
  IconPlusOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Server, Workspace } from '../../shared';
import { SessionList, WorkspaceList } from '../components/Catalog';
import { Confirm } from '../components/Confirm';
import { Conversation } from '../components/Conversation';
import { Notice } from '../components/Notice';
import { Reconnect } from '../components/Reconnect';
import { useAction, useQuery } from '../hooks/use-request';
import { text, workspaceTitle } from '../locale';

interface Props {
  server: Server;
  onBack: () => void;
  reload: () => void;
}

export function ServerDetail({ server, onBack, reload }: Props) {
  const [workspaceId, setWorkspace] = React.useState('');
  const [sessionId, setSession] = React.useState<string>();
  const [removing, setRemoving] = React.useState(false);
  const { id, status } = server;
  const { data, error, refresh } = useQuery<Workspace[]>(
    status === 'online' ? { action: 'remote', id, command: { action: 'catalog' } } : null,
    8000,
  );
  const { run, pending, error: actionError } = useAction();
  const workspace = data?.find((item) => item.id === workspaceId);
  const session = workspace?.sessions.find((item) => item.id === sessionId);
  const workspaceName = workspace && workspaceTitle(workspace.title);
  const inSession = sessionId !== undefined;
  const sessionTitle = sessionId ? session?.title || text.untitled : text.newSession;
  const title = inSession ? sessionTitle : workspaceName || server.name;

  function back() {
    if (inSession) {
      setSession(undefined);
      refresh();
    } else if (workspaceId) setWorkspace('');
    else onBack();
  }

  async function remove() {
    if (!(await run({ action: 'remove', id }))) return;
    reload();
    onBack();
  }

  return (
    <>
      <header className="row">
        <Tooltip label={text.back} side="top" delayMs={300} portal>
          <Button aria-label={text.back} icon={<IconChevronLeftOutlineMedium size={18} />} onClick={back} />
        </Tooltip>
        <div className="grow">
          <h2>{title}</h2>
          <span className="muted">
            {workspaceId ? server.name + ' · ' : ''}
            {server.address}
            {inSession && workspaceName && ' · ' + workspaceName}
          </span>
        </div>
        {workspace && !inSession && (
          <Button
            size="sm"
            variant="primary"
            icon={<IconPlusOutlineRegular size={13} />}
            onClick={() => setSession('')}
          >
            {text.newSession}
          </Button>
        )}
        {!workspaceId && (
          <Button size="sm" variant="outline" onClick={() => setRemoving(true)}>
            {text.remove}
          </Button>
        )}
      </header>
      {removing && (
        <Confirm
          title={text.removeTitle}
          description={text.removeHint}
          confirmLabel={text.remove}
          pending={pending}
          error={actionError}
          onCancel={() => setRemoving(false)}
          onConfirm={remove}
        />
      )}
      <Notice error={(removing ? undefined : actionError) || error} />
      {status !== 'online' && <Reconnect server={server} reload={reload} />}
      {status === 'online' && !data && !error && <span className="muted">{text.loading}</span>}
      {data && !workspaceId && (
        <WorkspaceList
          items={data}
          refresh={refresh}
          select={(id) => {
            setRemoving(false);
            setWorkspace(id);
          }}
        />
      )}
      {data && workspaceId && !workspace && <span className="muted">{text.errors.missing}</span>}
      {workspace && !inSession && <SessionList items={workspace.sessions} select={setSession} />}
      {inSession && (
        <Conversation
          id={id}
          workspaceId={workspaceId}
          sessionId={sessionId || undefined}
          online={status === 'online' && !!workspace}
          onSent={(next) => {
            setSession(next);
            refresh();
          }}
        />
      )}
    </>
  );
}
