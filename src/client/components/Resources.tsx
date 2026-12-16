import * as React from 'react';

import type { Resources as Readings } from '../../shared';
import { bytes, duration, percent, rate, share, tone } from '../lib/format';
import type { Sample } from '../lib/history';
import { text } from '../locale';
import { Card } from './Card';
import { Meter } from './Meter';
import { Trend } from './Trend';

interface FlowProps {
  metric: 'download' | 'upload';
  value?: number;
  history: Sample[];
}

function Flow({ metric, value, history }: FlowProps) {
  const reading = rate(value);
  return (
    <>
      <span className="value" aria-label={text[metric] + ' ' + reading}>
        {metric === 'download' ? '↓' : '↑'} {reading}
      </span>
      <Trend history={history} metric={metric} height={32} />
    </>
  );
}

export function Resources({ data, history }: { data: Readings; history: Sample[] }) {
  const { cpu, memory, disk, download, upload } = data;
  const traffic = download !== undefined || upload !== undefined;
  const memoryUse = memory && share(memory.used, memory.total);
  const diskUse = disk && share(disk.used, disk.total);
  const facts = [
    [text.os, data.system],
    [text.uptime, data.uptime === undefined ? undefined : duration(data.uptime)],
    [text.loadAverage, data.load],
  ].filter(([, value]) => value);

  return (
    <div className="resources">
      {(cpu !== undefined || memory || disk || traffic) && (
        <div className="cards">
          <Card
            title={text.cpu}
            note={data.cores ? text.cores(data.cores) : undefined}
            value={cpu === undefined ? undefined : percent(cpu)}
            tone={cpu === undefined ? undefined : tone(cpu)}
          >
            {cpu === undefined ? undefined : <Trend history={history} metric="cpu" tone={tone(cpu)} height={48} />}
          </Card>
          <Card
            title={text.memory}
            note={memory && `${bytes(memory.used)} / ${bytes(memory.total)}`}
            value={memoryUse === undefined ? undefined : percent(memoryUse)}
            tone={memoryUse === undefined ? undefined : tone(memoryUse)}
          >
            {memoryUse === undefined ? undefined : (
              <Trend history={history} metric="memory" tone={tone(memoryUse)} height={48} />
            )}
          </Card>
          <Card
            title={text.disk}
            note={disk && text.remaining(bytes(disk.available))}
            value={diskUse === undefined ? undefined : percent(diskUse)}
            tone={diskUse === undefined ? undefined : tone(diskUse)}
          >
            {!disk || diskUse === undefined ? undefined : (
              <div className="usage">
                <span>/</span>
                <span className="capacity">
                  {bytes(disk.used)} / {bytes(disk.total)}
                </span>
                <Meter label={text.disk} value={diskUse} />
              </div>
            )}
          </Card>
          <Card title={text.network}>
            {!traffic ? undefined : (
              <div className="flows">
                <Flow metric="download" value={download} history={history} />
                <Flow metric="upload" value={upload} history={history} />
              </div>
            )}
          </Card>
        </div>
      )}
      {facts.length > 0 && (
        <details className="card">
          <summary>{text.system}</summary>
          <dl className="facts">
            {facts.map(([label, value]) => (
              <React.Fragment key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </React.Fragment>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}
