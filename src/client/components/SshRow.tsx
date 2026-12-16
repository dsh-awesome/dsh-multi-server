import * as React from 'react';
import { Button, IconTerminalOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { SshServer } from '../../shared';
import { useAction } from '../hooks/use-request';
import { text } from '../locale';
import { Confirm } from './Confirm';
import { Notice } from './Notice';

export function SshRow({ server, refresh }: { server: SshServer; refresh: () => void }) {
  const [removing, setRemoving] = React.useState(false);
  const [tested, setTested] = React.useState(false);
  const { run, pending, error } = useAction();
  const { id, address, fingerprint } = server;

  async function test() {
    setTested(false);
    if (await run({ action: 'sshTest', id })) setTested(true);
  }

  async function remove() {
    if (!(await run({ action: 'sshRemove', id }))) return;
    setRemoving(false);
    refresh();
  }

  return (
    <div className="ssh">
      <div className="row">
        <IconTerminalOutlineRegular size={16} />
        <span className="grow" title={fingerprint}>
          {address}
        </span>
        <Button size="sm" variant="outline" disabled={pending} onClick={test}>
          {pending && !removing ? text.connecting : text.sshTest}
        </Button>
        <Button size="sm" disabled={pending} onClick={() => setRemoving(true)}>
          {text.remove}
        </Button>
      </div>
      {tested && (
        <span className="muted" role="status">
          {text.sshSuccess}
        </span>
      )}
      {removing ? (
        <Confirm
          title={text.sshRemove}
          description={address + ' · ' + text.sshRemoveHint}
          confirmLabel={text.remove}
          pending={pending}
          error={error}
          onCancel={() => setRemoving(false)}
          onConfirm={remove}
        />
      ) : (
        <Notice error={error} />
      )}
    </div>
  );
}
