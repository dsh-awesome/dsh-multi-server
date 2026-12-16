import * as React from 'react';
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Tone } from '../lib/format';
import { text } from '../locale';

interface Props {
  title: string;
  note?: string;
  value?: string;
  tone?: Tone;
}

export function Card({ title, note, value, tone = 'normal', children }: React.PropsWithChildren<Props>) {
  return (
    <section className="card">
      <header>
        <h3>{title}</h3>
        {tone !== 'normal' && <Tag tone={tone}>{tone === 'danger' ? text.critical : text.high}</Tag>}
        {note && <span className="note">{note}</span>}
      </header>
      {value && <div className="value">{value}</div>}
      {children ?? <p className="note">{text.unavailable}</p>}
    </section>
  );
}
