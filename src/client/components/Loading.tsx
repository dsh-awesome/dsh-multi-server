import * as React from 'react';
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client';

export function Loading({ label }: { label: string }) {
  return (
    <div className="loading" role="status" aria-label={label}>
      <StateDot state="ongoing" />
    </div>
  );
}
