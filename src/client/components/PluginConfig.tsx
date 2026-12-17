import * as React from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { text } from '../locale';

export function PluginConfig({ open }: { open: () => void }) {
  return (
    <div className="dsh-multi-server plugin-config">
      <p>{text.panel.hint}</p>
      <Button size="sm" variant="outline" onClick={open}>
        {text.panel.open}
      </Button>
    </div>
  );
}
