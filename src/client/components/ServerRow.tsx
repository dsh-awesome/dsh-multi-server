import * as React from 'react';
import {
  Button,
  IconTerminalOutlineRegular,
  IconChevronRightOutlineRegular,
  StateDot,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Server } from '../../shared';
import { useSnapshot } from '../hooks/use-snapshot';
import { text } from '../locale';
import { Readings } from './Readings';

export function ServerRow({ server, onOpen }: { server: Server; onOpen: () => void }) {
  const { data, error } = useSnapshot(server.id);
  const status = error ? 'offline' : data ? 'online' : 'connecting';
  const dsh = data?.dsh;
  return (
    <Button className="item server" onClick={onOpen}>
      <span className="row">
        <IconTerminalOutlineRegular size={16} />
        <span className="address grow" title={server.address}>
          {server.address.replace(/:22$/, '')}
        </span>
        {dsh && dsh !== 'absent' && dsh !== 'unknown' && <Tag tone="neutral">DSH</Tag>}
        <span className="state">
          <StateDot state={error ? 'idle' : data ? 'done' : 'ongoing'} />
          {text[status]}
        </span>
        <IconChevronRightOutlineRegular size={14} />
      </span>
      {!error && data && <Readings data={data.resources} />}
      {!error && dsh && dsh !== 'ready' && dsh !== 'absent' && <span className="muted">{text.dsh[dsh]}</span>}
    </Button>
  );
}
