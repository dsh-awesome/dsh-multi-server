import * as React from 'react';
import {
  IconFolderCloseRegular,
  IconFolderOpenRegular,
  IconGlobeOutlineRegular,
  IconNewChatOutlineRegular,
  IconTriangleRightFillRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Server, Session, Workspace } from '../../shared';
import { shortAddress } from '../lib/format';
import { activate } from '../lib/keys';
import type { Navigation, Target } from '../lib/navigation';
import { text, workspaceTitle } from '../locale';
import { SessionRow } from './SessionRow';

interface Props {
  css: Record<string, string>;
  server: Server;
  selected: Target | null;
  navigation: Navigation;
  workspace: Workspace;
}

export function WorkspaceGroup({ css, server, selected, navigation, workspace }: Props) {
  const [expanded, setExpanded] = React.useState(true);
  const title = workspaceTitle(workspace.title);
  const address = shortAddress(server.address);
  const label = text.workspace.remote + ' ' + address;
  const active = selected?.id === server.id && selected.workspaceId === workspace.id;
  const slot = active ? css.slot + ' ' + css.folderActive : css.slot;
  const current = active ? workspace.sessions.find((item) => item.id === selected.sessionId) : undefined;

  React.useEffect(() => {
    if (selected && current?.title && current.title !== selected.title && navigation.selected() === selected) {
      navigation.open({ ...selected, title: current.title });
    }
  }, [current?.title, selected, navigation]);

  function open(session?: Session) {
    navigation.open({
      id: server.id,
      address,
      workspaceId: workspace.id,
      workspace: title,
      sessionId: session?.id,
      title: session ? session.title || text.session.untitled : text.session.create,
    });
    setExpanded(true);
  }

  return (
    <div className={css.groupSection + ' dsh-multi-server-workspace'}>
      <div
        className={css.projectRow}
        role="treeitem"
        tabIndex={0}
        aria-label={title + ' ' + label}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        onKeyDown={activate}
      >
        <span className={slot + ' ' + css.folder}>
          {expanded ? <IconFolderOpenRegular /> : <IconFolderCloseRegular />}
        </span>
        <span className={css.slot + ' ' + css.chevron}>
          <IconTriangleRightFillRegular className={expanded ? css.arrow + ' ' + css.arrowOpen : css.arrow} />
        </span>
        <span className={css.projectText}>
          <span className={css.title}>{title}</span>
        </span>
        <span className={css.rowActions + ' remote-actions'}>
          <span className={css.rowActions}>
            <Tooltip label={text.session.create} side="bottom" align="end" delayMs={500} portal>
              <button
                className={css.iconButton}
                type="button"
                aria-label={[text.session.create, title, address].join(' ')}
                onClick={(event) => {
                  event.stopPropagation();
                  open();
                }}
              >
                <IconNewChatOutlineRegular size={14} />
              </button>
            </Tooltip>
          </span>
          <Tooltip label={label} side="bottom" align="end" delayMs={500} portal>
            <span className={slot} role="img" aria-label={label}>
              <IconGlobeOutlineRegular size={14} />
            </span>
          </Tooltip>
        </span>
      </div>
      {expanded &&
        workspace.sessions.map((session) => (
          <SessionRow
            key={session.id}
            css={css}
            session={session}
            selected={current === session}
            address={address}
            open={open}
          />
        ))}
    </div>
  );
}
