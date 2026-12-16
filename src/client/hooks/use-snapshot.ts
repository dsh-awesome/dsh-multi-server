import { useEffect, useState } from 'react';

import type { Snapshot } from '../../shared';
import { interval, record, recorded } from '../lib/history';
import { useQuery } from './use-request';

export function useSnapshot(id: string) {
  const query = useQuery<Snapshot>({ action: 'inspect', id }, interval);
  const [history, setHistory] = useState(() => recorded(id));
  const resources = query.data?.resources;

  useEffect(() => {
    setHistory(resources ? record(id, resources) : recorded(id));
  }, [id, resources]);

  return { ...query, history };
}
