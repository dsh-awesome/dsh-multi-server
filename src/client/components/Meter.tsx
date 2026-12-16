import * as React from 'react';

import { tone } from '../lib/format';

export function Meter({ label, value }: { label: string; value: number }) {
  return (
    <div
      className="meter"
      data-tone={tone(value)}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <span style={{ width: value + '%' }} />
    </div>
  );
}
