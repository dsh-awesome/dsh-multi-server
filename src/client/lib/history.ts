import type { Resources } from '../../shared';
import { share } from './format';

export interface Sample {
  time: number;
  cpu?: number;
  memory?: number;
  download?: number;
  upload?: number;
}

export const interval = 2000;
export const range = 5 * 60 * 1000;

// Readings live outside the components, so the trend a server row collected is there when its page opens.
const histories = new Map<string, Sample[]>();

export function recorded(id: string) {
  return histories.get(id) ?? [];
}

export function record(id: string, resources: Resources, time = Date.now()) {
  const { cpu, memory, download, upload } = resources;
  const sample: Sample = { time, cpu, memory: memory && share(memory.used, memory.total), download, upload };
  const samples = [...recorded(id).filter((item) => item.time > time - range && item.time < time), sample];
  histories.set(id, samples);
  return samples;
}

export function forget(id: string) {
  histories.delete(id);
}
