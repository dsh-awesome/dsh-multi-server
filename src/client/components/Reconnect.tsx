import * as React from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Server } from '../../shared';
import { useAction } from '../hooks/use-request';
import { text } from '../locale';
import { ConnectForm } from './ConnectForm';
import { Notice } from './Notice';

interface Props {
  server: Server;
  reload: () => void;
}

export function Reconnect({ server, reload }: Props) {
  const [editing, setEditing] = React.useState(false);
  const { id, status } = server;
  const { run, pending, error } = useAction();

  async function retry() {
    if (status === 'unauthorized') {
      setEditing(true);
      return;
    }
    await run({ action: 'retry', id });
    reload();
  }

  return (
    <>
      <div className="row">
        <span className="muted">{text[status]}</span>
        {status !== 'connecting' && (
          <Button variant="outline" size="sm" disabled={pending} onClick={retry}>
            {text.retry}
          </Button>
        )}
      </div>
      <Notice error={error} />
      {editing && (
        <ConnectForm
          initial={server.address}
          onCancel={() => setEditing(false)}
          onConnect={() => {
            setEditing(false);
            reload();
          }}
        />
      )}
    </>
  );
}
