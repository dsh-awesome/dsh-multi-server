import { sampleInterval, type Snapshot } from '../../shared';
import { useQuery } from './use-request';

export function useSnapshot(id: string, history = false) {
  return useQuery<Snapshot>({ action: 'inspect', id, history }, sampleInterval);
}
