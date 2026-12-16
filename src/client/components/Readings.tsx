import * as React from 'react';

import type { Resources } from '../../shared';
import { activity, percent, rate, share, tone } from '../lib/format';

interface FigureProps {
  label: string;
  value?: number;
  reading?: string;
}

function Figure({ label, value, reading }: FigureProps) {
  return (
    <span className="figure" data-tone={reading === undefined && value !== undefined ? tone(value) : 'normal'}>
      <span>{label}</span>
      <span className="value">{reading ?? (value === undefined ? '–' : percent(value))}</span>
      <span className="bar">
        <span style={{ width: (value ?? 0) + '%' }} />
      </span>
    </span>
  );
}

// The same four readings, in the same order, as the status panel's sidebar summary.
export function Readings({ data }: { data: Resources }) {
  const { cpu, memory, disk, download } = data;
  if (!memory && !disk && cpu === undefined && download === undefined) return null;
  return (
    <span className="readings">
      <Figure label="CPU" value={cpu} />
      <Figure label="MEM" value={memory && share(memory.used, memory.total)} />
      <Figure label="DSK" value={disk && share(disk.used, disk.total)} />
      <Figure label="NET" value={activity(download)} reading={'↓ ' + rate(download, true)} />
    </span>
  );
}
