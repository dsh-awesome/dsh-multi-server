import * as React from 'react';
import {
  Button,
  IconHubOutlineRegular,
  IconPlusOutlineRegular,
  IconTerminalOutlineRegular,
  SegmentedTabs,
  type SegmentedTab,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Dashboard } from '../../shared';
import { AccessKey } from '../components/AccessKey';
import { ConnectForm } from '../components/ConnectForm';
import { ServerRow } from '../components/ServerRow';
import { SshForm } from '../components/SshForm';
import { SshRow } from '../components/SshRow';
import { text } from '../locale';

type Tab = 'remote' | 'ssh' | 'local';

interface Props {
  data: Dashboard;
  titled: boolean;
  refresh: () => void;
  onOpen: (id: string) => void;
}

export function Servers({ data, titled, refresh, onOpen }: Props) {
  const [tab, setTab] = React.useState<Tab>('remote');
  const [adding, setAdding] = React.useState(false);
  const prefix = React.useId();
  const item = (value: Tab): SegmentedTab<Tab> => ({
    value,
    label: text[value],
    id: prefix + '-' + value,
    panelId: prefix + '-' + value + '-panel',
  });
  const tabs = [item('remote'), item('ssh'), item('local')] as const;
  const empty = (tab === 'remote' && !data.servers.length) || (tab === 'ssh' && !data.ssh.length);
  const canConnect = tab !== 'local' && !empty;
  const Form = tab === 'ssh' ? SshForm : ConnectForm;

  function connect() {
    setAdding(true);
  }

  function content() {
    if (empty) {
      const Icon = tab === 'ssh' ? IconTerminalOutlineRegular : IconHubOutlineRegular;
      return (
        <>
          <Icon size={24} />
          <p>{tab === 'ssh' ? text.sshEmpty : text.empty}</p>
          <Button size="sm" variant="primary" onClick={connect}>
            {text.connect}
          </Button>
        </>
      );
    }
    switch (tab) {
      case 'remote':
        return data.servers.map((server) => (
          <ServerRow key={server.id} server={server} onOpen={() => onOpen(server.id)} />
        ));
      case 'ssh':
        return data.ssh.map((server) => <SshRow key={server.id} server={server} refresh={refresh} />);
      case 'local':
        return <AccessKey enabled={data.enabled} refresh={refresh} />;
    }
  }

  return (
    <>
      {(titled || canConnect) && (
        <header className="row">
          {titled ? <h2 className="grow">{text.title}</h2> : <span className="grow" />}
          {canConnect && (
            <Button size="sm" variant="primary" icon={<IconPlusOutlineRegular size={13} />} onClick={connect}>
              {text.connect}
            </Button>
          )}
        </header>
      )}
      <SegmentedTabs<Tab> label={text.title} items={tabs} value={tab} onChange={setTab} size="sm" />
      {tabs.map(({ value, id, panelId }) => (
        <div
          key={value}
          role="tabpanel"
          id={panelId}
          aria-labelledby={id}
          hidden={tab !== value}
          className={tab === value && empty ? 'empty' : undefined}
        >
          {tab === value && content()}
        </div>
      ))}
      {adding && (
        <Form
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
