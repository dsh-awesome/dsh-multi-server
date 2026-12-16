import * as React from 'react';

import type { Dashboard } from '../../shared';
import { Loading } from '../components/Loading';
import { Notice } from '../components/Notice';
import { useQuery } from '../hooks/use-request';
import { text } from '../locale';
import { ServerDetail } from './ServerDetail';
import { Servers } from './Servers';

export function Settings({ embedded = false, onChange }: { embedded?: boolean; onChange: () => void }) {
  const { data, error, refresh: reload } = useQuery<Dashboard>({ action: 'list' }, 5000);
  const [selected, select] = React.useState('');
  const server = data?.servers.find((item) => item.id === selected);

  function refresh() {
    reload();
    onChange();
  }

  return (
    <section className="dsh-multi-server settings" data-embedded={embedded}>
      <Notice error={error} />
      {!data && !error && <Loading label={text.loading} />}
      {server ? (
        <ServerDetail server={server} onBack={() => select('')} reload={refresh} />
      ) : (
        data && <Servers data={data} titled={!embedded} refresh={refresh} onOpen={select} />
      )}
    </section>
  );
}
