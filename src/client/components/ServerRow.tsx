import * as React from 'react';
import {
  Button,
  IconChevronRightOutlineRegular,
  IconTerminalOutlineRegular,
  StateDot,
  Tag,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { share, type Server } from '../../shared';
import { useSnapshot } from '../hooks/use-snapshot';
import { percent, placeholder, rate, shortAddress, tone } from '../lib/format';
import { text } from '../locale';

// Log scale from 1 KB/s to roughly 100 MB/s.
function activity(value: number | undefined) {
  if (!value || value <= 1024) return 0;
  return Math.min(100, Math.log10(value / 1024) * 20);
}

export function ServerRow({ server, onOpen }: { server: Server; onOpen: () => void }) {
  const { data, error } = useSnapshot(server.id);
  const dsh = data?.dsh;
  const tag = dsh === 'ready' ? text.dsh.name : dsh && dsh !== 'absent' && dsh !== 'self' && text.dsh.status[dsh];
  const address = shortAddress(server.address);
  const title = server.note ? `${server.note}（${address}）` : address;
  const { cpu, memory, disk, download } = data?.resources ?? {};
  // The same four readings, in the same order, as the status panel's sidebar summary.
  const readings: [label: string, value?: number, reading?: string][] = [
    [text.resources.cpu, cpu],
    [text.resources.short.memory, memory && share(memory.used, memory.total)],
    [text.resources.short.disk, disk && share(disk.used, disk.total)],
    [text.resources.short.network, activity(download), '↓ ' + rate(download, true)],
  ];
  return (
    <Button className="item server" onClick={onOpen}>
      <span className="row">
        <IconTerminalOutlineRegular size={16} />
        <Tooltip label={server.note ? title : server.address} onlyWhenClipped side="top" portal>
          <span className="address grow">{title}</span>
        </Tooltip>
        {tag && (
          <Tag tone="neutral" className="server-tag">
            <span>{tag}</span>
          </Tag>
        )}
        {/* The readings already show that a server is online, so only the other states get a label. */}
        {(error || !data) && (
          <span className="state">
            <StateDot state={error ? 'idle' : 'ongoing'} />
            {error ? text.ssh.offline : text.ssh.connecting}
          </span>
        )}
        <IconChevronRightOutlineRegular size={14} />
      </span>
      {!error && data && (memory || disk || cpu !== undefined || download !== undefined) && (
        <span className="readings">
          {readings.map(([label, value, reading]) => (
            <span
              key={label}
              className="figure"
              data-tone={reading === undefined && value !== undefined ? tone(value) : 'normal'}
            >
              <span>{label}</span>
              <span className="value">{reading ?? (value === undefined ? placeholder : percent(value))}</span>
              <span className="bar">
                <span style={{ width: (value ?? 0) + '%' }} />
              </span>
            </span>
          ))}
        </span>
      )}
    </Button>
  );
}
