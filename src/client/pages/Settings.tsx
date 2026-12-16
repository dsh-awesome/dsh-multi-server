import * as React from 'react';

import type { Dashboard } from '../../shared';
import { Notice } from '../components/Notice';
import { useQuery } from '../hooks/use-request';
import { text } from '../locale';
import { ServerDetail } from './ServerDetail';
import { Servers } from './Servers';

// The Plugins page draws the title itself, so the copy embedded there leaves its own out.
export function Settings({ embedded = false }: { embedded?: boolean }) {
  const { data, error, refresh } = useQuery<Dashboard>({ action: 'list' }, 3500);
  const [selected, select] = React.useState('');
  const server = data?.servers.find((item) => item.id === selected);

  return (
    <section className="dsh-multi-server settings" data-embedded={embedded}>
      <Notice error={error} />
      {!data && !error && <span className="muted">{text.loading}</span>}
      {server ? (
        <ServerDetail server={server} onBack={() => select('')} reload={refresh} />
      ) : (
        data && <Servers data={data} titled={!embedded} refresh={refresh} onOpen={select} />
      )}
    </section>
  );
}
