import * as React from 'react';
import {
  Button,
  IconPlusOutlineRegular,
  IconTerminalOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Dashboard } from '../../shared';
import { ServerRow } from '../components/ServerRow';
import { SshForm } from '../components/SshForm';
import { text } from '../locale';

interface Props {
  data: Dashboard;
  titled: boolean;
  refresh: () => void;
  onOpen: (id: string) => void;
}

export function Servers({ data, titled, refresh, onOpen }: Props) {
  const [adding, setAdding] = React.useState(false);
  const empty = !data.servers.length;
  const connect = (
    <Button
      size="sm"
      variant="primary"
      // The host draws an icon slot for anything but null or undefined.
      icon={empty ? undefined : <IconPlusOutlineRegular size={13} />}
      onClick={() => setAdding(true)}
    >
      {text.connect}
    </Button>
  );
  return (
    <>
      {(titled || !empty) && (
        <header className="row">
          {titled ? <h2 className="grow">{text.title}</h2> : <span className="grow" />}
          {!empty && connect}
        </header>
      )}
      {empty ? (
        <div className="empty">
          <IconTerminalOutlineRegular size={24} />
          <p>{text.sshEmpty}</p>
          {connect}
        </div>
      ) : (
        <div className="servers">
          {data.servers.map((server) => (
            <ServerRow key={server.id} server={server} onOpen={() => onOpen(server.id)} />
          ))}
        </div>
      )}
      {adding && (
        <SshForm
          onCancel={() => setAdding(false)}
          onConnect={() => {
            setAdding(false);
            refresh();
          }}
        />
      )}
    </>
  );
}
