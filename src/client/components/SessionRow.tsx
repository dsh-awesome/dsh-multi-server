import * as React from 'react';
import {
  MarqueeText,
  relativeTime,
  StateDot,
  Tooltip,
  useHoverMarquee,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Session } from '../../shared';
import { activate } from '../lib/keys';
import { text } from '../locale';

interface Props {
  css: Record<string, string>;
  session: Session | { id: string; title: string; blank: true };
  selected: boolean;
  address: string;
  open: (session: Pick<Session, 'id' | 'title'>) => void;
}

export function SessionRow({ css, session, selected, address, open }: Props) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const marquee = useHoverMarquee(ref);
  const title = session.title || text.session.untitled;
  const blank = 'blank' in session;
  return (
    <Tooltip label={title + ' · ' + address} side="bottom" delayMs={500} portal>
      <div
        className={selected ? css.sessionRow + ' ' + css.selected : css.sessionRow}
        role="treeitem"
        tabIndex={0}
        aria-selected={selected}
        onClick={() => open(session)}
        onKeyDown={activate}
        {...marquee}
      >
        <span className={css.slot}>{!blank && session.running && <StateDot state="ongoing" />}</span>
        <MarqueeText ref={ref} className={css.title}>
          {title}
        </MarqueeText>
        {!blank && <span className={css.time}>{text.session.time(relativeTime(session.updatedAt, Date.now()))}</span>}
      </div>
    </Tooltip>
  );
}
