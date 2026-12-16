import * as React from 'react';
import { Button, IconChevronLeftOutlineMedium, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Server } from '../../shared';
import { Callout } from '../components/Callout';
import { Confirm } from '../components/Confirm';
import { Loading } from '../components/Loading';
import { Resources } from '../components/Resources';
import { useAction } from '../hooks/use-request';
import { useSnapshot } from '../hooks/use-snapshot';
import { forget } from '../lib/history';
import { text } from '../locale';

interface Props {
  server: Server;
  onBack: () => void;
  reload: () => void;
}

export function ServerDetail({ server, onBack, reload }: Props) {
  const [removing, setRemoving] = React.useState(false);
  const { id, address } = server;
  const { data, error, refresh, history } = useSnapshot(id);
  const action = useAction();

  async function remove() {
    if (!(await action.run({ action: 'remove', id }))) return;
    forget(id);
    reload();
    onBack();
  }

  return (
    <>
      <header className="row">
        <Tooltip label={text.back} side="top" delayMs={300} portal>
          <Button size="sm" className="back" aria-label={text.back} onClick={onBack}>
            <IconChevronLeftOutlineMedium size={20} />
          </Button>
        </Tooltip>
        <div className="grow">
          <h2>{data?.name || address}</h2>
          {data?.name && data.name !== address && <span className="muted">{address}</span>}
        </div>
        <Button size="sm" variant="outline" onClick={() => setRemoving(true)}>
          {text.remove}
        </Button>
      </header>
      {removing && (
        <Confirm
          title={text.sshRemove}
          description={address + ' · ' + text.sshRemoveHint}
          confirmLabel={text.remove}
          pending={action.pending}
          error={action.error}
          onCancel={() => setRemoving(false)}
          onConfirm={remove}
        />
      )}
      {error ? (
        <Callout alert message={text.errors[error]} actionLabel={text.retry} onAction={refresh} />
      ) : !data ? (
        <Loading label={text.connecting} />
      ) : (
        <>
          <Resources data={data.resources} history={history} />
          {data.dsh !== 'ready' && (
            <Callout message={text.dsh[data.dsh]} actionLabel={text.refresh} onAction={refresh} />
          )}
        </>
      )}
    </>
  );
}
