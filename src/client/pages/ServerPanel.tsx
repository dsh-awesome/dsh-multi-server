import * as React from 'react';

import type { Dashboard } from '../../shared';
import { Loading } from '../components/Loading';
import { Callout } from '../components/Callout';
import { useQuery } from '../hooks/use-request';
import { text } from '../locale';
import { ServerDetail } from './ServerDetail';
import { Servers } from './Servers';

export function ServerPanel({ onChange }: { onChange: () => void }) {
  // Saved servers change only through this page, which reloads the list after each change.
  const { data, error, refresh: reload } = useQuery<Dashboard>({ action: 'list' }, 0);
  const [selected, select] = React.useState('');
  const server = data?.servers.find((item) => item.id === selected);

  function refresh() {
    reload();
    onChange();
  }

  return (
    <section className="dsh-multi-server page">
      <div className="page-content">
        {!server && !data && (
          <header className="row page-head" data-window-drag>
            <h1>{text.title}</h1>
          </header>
        )}
        {!server && error && <Callout state="alert" message={text.errors[error]} onRetry={reload} />}
        {!data && !error && <Loading label={text.common.loading} />}
        {server ? (
          <ServerDetail server={server} onBack={() => select('')} reload={refresh} />
        ) : (
          data && <Servers data={data} refresh={refresh} onOpen={select} />
        )}
      </div>
    </section>
  );
}
