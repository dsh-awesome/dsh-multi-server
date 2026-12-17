import * as React from 'react';
import { IconTerminalOutlineRegular as Terminal } from '@deepseek-ai/dsh-client-ui-primitives/client';

// The server a dialog acts on, shown at the top of its body as Caddy Manager does.
export function Source({ address }: { address: string }) {
  return (
    <p className="source">
      <Terminal size={14} />
      <span>{address}</span>
    </p>
  );
}
