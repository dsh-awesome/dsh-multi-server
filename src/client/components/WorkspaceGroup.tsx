import * as React from 'react';
import {
  IconFolderCloseRegular,
  IconFolderOpenRegular,
  IconGlobeOutlineRegular,
  IconNewChatOutlineRegular,
  IconTriangleRightFillRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { ungroupedId, type Server, type Session, type Workspace } from '../../shared';
import type { WorkspaceMenu, WorkspaceTarget } from '../context';
import { activate } from '../lib/keys';
import { workspaceTarget, type Navigation, type Target } from '../lib/navigation';
import { text } from '../locale';
import { SessionRow } from './SessionRow';

interface Props {
  css: Record<string, string>;
  server: Server;
  selected: Target | null;
  navigation: Navigation;
  workspace: Workspace;
  menu: WorkspaceMenu;
  actions: WorkspaceTarget;
}

export function WorkspaceGroup({ css, server, selected, navigation, workspace, menu, actions }: Props) {
  const [expanded, setExpanded] = React.useState(true);
  const opener = React.useId();
  const menuOpen = menu.useContextMenuOpener((id) => id === opener);
  const { getTriggerProps } = menu.useContextMenu();
  const target =
    workspace.id === ungroupedId ? undefined : { kind: 'dsh-multi-server.workspace' as const, value: actions };
  const destination = workspaceTarget(server, workspace);
  const { address } = destination;
  const title = target ? destination.workspace : menu.t('group.ungrouped');
  const label = text.workspace.remote + ' ' + address;
  const active = selected?.id === server.id && selected.workspaceId === workspace.id;
  const slot = active ? css.slot + ' ' + css.folderActive : css.slot;

  const blank = active && selected.blank && selected.sessionId;
  const sessions =
    blank && !workspace.sessions.some((item) => item.id === blank)
      ? [{ id: blank, title: menu.t('session.new'), blank: true as const }, ...workspace.sessions]
      : workspace.sessions;

  function open(session?: Pick<Session, 'id' | 'title'>) {
    navigation.open(
      session
        ? { ...destination, workspace: title, sessionId: session.id, title: session.title || text.session.untitled }
        : destination,
    );
    setExpanded(true);
  }

  return (
    <div className={css.groupSection + ' dsh-multi-server-workspace'}>
      <div
        className={menuOpen ? css.projectRow + ' ' + css.menuOpen : css.projectRow}
        role="treeitem"
        aria-label={title + ' ' + label}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        {...getTriggerProps(target, { tabIndex: 0, onKeyDown: activate }, opener)}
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
          {target && (
            <span className={css.rowActions}>
              {menu.renderFactorySlot('contextMenu.button', {
                target,
                label: menu.t('actions.workspace.aria', { name: title }),
                size: 'row',
                opener,
              })}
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
          )}
          <Tooltip label={label} side="bottom" align="end" delayMs={500} portal>
            <span className={slot} role="img" aria-label={label}>
              <IconGlobeOutlineRegular size={14} />
            </span>
          </Tooltip>
        </span>
      </div>
      {expanded &&
        sessions.map((session) => (
          <SessionRow
            key={session.id}
            css={css}
            session={session}
            selected={active && selected.sessionId === session.id}
            address={address}
            open={open}
          />
        ))}
    </div>
  );
}
