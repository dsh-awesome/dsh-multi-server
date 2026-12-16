import * as React from 'react';
import {
  Button,
  IconHubOutlineRegular,
  IconChevronRightOutlineRegular,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Server } from '../../shared';
import { text } from '../locale';

const states = { online: 'done', connecting: 'ongoing', offline: 'idle', unauthorized: 'error' } as const;

export function ServerRow({ server, onOpen }: { server: Server; onOpen: () => void }) {
  return (
    <Button className="item" onClick={onOpen}>
      <IconHubOutlineRegular size={16} />
      <span className="grow">
        <span>{server.name}</span>
        <span className="muted">{server.address}</span>
      </span>
      <StateDot state={states[server.status]} size={8} />
      <span className="muted">{text[server.status]}</span>
      <IconChevronRightOutlineRegular size={14} />
    </Button>
  );
}
