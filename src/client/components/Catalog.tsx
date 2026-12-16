import * as React from 'react';
import {
  Button,
  IconChevronRightOutlineRegular,
  IconFolderOpenOutlineRegular,
  IconRefreshOutlineRegular,
  StateDot,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Workspace, Session } from '../../shared';
import { text, workspaceTitle } from '../locale';

interface ListProps<T> {
  items: T[];
  select: (id: string) => void;
}

export function WorkspaceList({ items, select, refresh }: ListProps<Workspace> & { refresh: () => void }) {
  return (
    <div>
      <div className="row">
        <h3 className="grow">{text.workspaces}</h3>
        <Tooltip label={text.refresh} side="top" delayMs={300} portal>
          <Button
            size="sm"
            aria-label={text.refresh}
            icon={<IconRefreshOutlineRegular size={16} />}
            onClick={refresh}
          />
        </Tooltip>
      </div>
      {items.length === 0 && <span className="muted">{text.noWorkspaces}</span>}
      {items.map((item) => (
        <Button key={item.id} className="item" onClick={() => select(item.id)}>
          <IconFolderOpenOutlineRegular size={16} />
          <span className="grow">{workspaceTitle(item.title)}</span>
          <span className="muted">{item.sessions.length}</span>
          <IconChevronRightOutlineRegular size={14} />
        </Button>
      ))}
    </div>
  );
}

export function SessionList({ items, select }: ListProps<Session>) {
  return (
    <div>
      <h3>{text.sessions}</h3>
      {!items.length && <span className="muted">{text.noSessions}</span>}
      {items.map((item) => (
        <Button key={item.id} className="item" onClick={() => select(item.id)}>
          <span className="grow">{item.title || text.untitled}</span>
          {item.running ? (
            <>
              <StateDot state="ongoing" />
              <span className="muted">{text.running}</span>
            </>
          ) : (
            <span className="muted">
              {new Date(item.updatedAt).toLocaleString(document.documentElement.lang || undefined)}
            </span>
          )}
          <IconChevronRightOutlineRegular size={14} />
        </Button>
      ))}
    </div>
  );
}
