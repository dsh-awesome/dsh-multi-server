import * as React from 'react';
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { share, type Resources as Readings, type Sample } from '../../shared';
import { bytes, percent, rate, tone, type Tone } from '../lib/format';
import { text } from '../locale';
import { Trend } from './Trend';

interface Card {
  title: string;
  note?: string;
  value?: number;
  chart?: React.ReactNode;
}

export function Resources({ data, history }: { data: Readings; history: Sample[] }) {
  const { cpu, memory, disk, download, upload } = data;
  const traffic = download !== undefined || upload !== undefined;
  const memoryUse = memory && share(memory.used, memory.total);
  const diskUse = disk && share(disk.used, disk.total);
  if (cpu === undefined && !memory && !disk && !traffic) return null;
  const flow = (metric: 'download' | 'upload', value?: number) => (
    <>
      <span
        className="value"
        aria-label={text.resources[metric] + ' ' + (value === undefined ? text.resources.unavailable : rate(value))}
      >
        {metric === 'download' ? '↓' : '↑'} {rate(value)}
      </span>
      <Trend history={history} metric={metric} height={32} />
    </>
  );
  const cards: Card[] = [
    {
      title: text.resources.cpu,
      note: data.cores ? text.resources.cores(data.cores) : undefined,
      value: cpu,
      chart: cpu !== undefined && <Trend history={history} metric="cpu" tone={tone(cpu)} height={48} />,
    },
    {
      title: text.resources.memory,
      note: memory && `${bytes(memory.used)} / ${bytes(memory.total)}`,
      value: memoryUse,
      chart: memoryUse !== undefined && <Trend history={history} metric="memory" tone={tone(memoryUse)} height={48} />,
    },
    {
      title: text.resources.disk,
      note: disk && text.resources.remaining(bytes(disk.available)),
      value: diskUse,
      chart: disk && diskUse !== undefined && (
        <div className="usage">
          <span>/</span>
          <span className="capacity">
            {bytes(disk.used)} / {bytes(disk.total)}
          </span>
          <div
            className="meter"
            data-tone={tone(diskUse)}
            role="meter"
            aria-label={text.resources.disk}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(diskUse)}
          >
            <span style={{ width: diskUse + '%' }} />
          </div>
        </div>
      ),
    },
    {
      title: text.resources.network,
      chart: traffic && (
        <div className="flows">
          {flow('download', download)}
          {flow('upload', upload)}
        </div>
      ),
    },
  ];
  return (
    <div className="cards">
      {cards.map(({ title, note, value, chart }) => {
        const level: Tone = value === undefined ? 'normal' : tone(value);
        return (
          <section key={title} className="card">
            <header>
              <h3>{title}</h3>
              {level !== 'normal' && (
                <Tag tone={level}>{level === 'danger' ? text.resources.critical : text.resources.high}</Tag>
              )}
              {note && <span className="note">{note}</span>}
            </header>
            {value !== undefined && <div className="value">{percent(value)}</div>}
            {chart || <p className="note">{text.resources.unavailable}</p>}
          </section>
        );
      })}
    </div>
  );
}
