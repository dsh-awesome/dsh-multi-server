import * as React from 'react';
import { createPortal } from 'react-dom';
import {
  IconFolderCloseRegular,
  IconFolderOpenRegular,
  IconGlobeOutlineRegular,
  IconNewChatOutlineRegular,
  IconTriangleRightFillRegular,
  MarqueeText,
  relativeTime,
  StateDot,
  Tooltip,
  useHoverMarquee,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Dashboard, Server, Session, Workspace } from '../../shared';
import { useQuery } from '../hooks/use-request';
import type { Navigation, Target } from '../lib/navigation';
import { workspaceStyles } from '../lib/styles';
import { text, workspaceTitle } from '../locale';

interface Props {
  navigation: Navigation;
}

interface GroupProps extends Props {
  css: Record<string, string>;
  server: Server;
  selected: Target | null;
}

function activate(event: React.KeyboardEvent<HTMLElement>) {
  if (event.currentTarget === event.target && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    event.currentTarget.click();
  }
}

interface SessionProps {
  css: GroupProps['css'];
  session: Session;
  selected: boolean;
  address: string;
  open: (session: Session) => void;
}

function SessionRow({ css, session, selected, address, open }: SessionProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const marquee = useHoverMarquee(ref);
  const title = session.title || text.untitled;
  return (
    <div
      className={selected ? css.sessionRow + ' ' + css.selected : css.sessionRow}
      role="treeitem"
      tabIndex={0}
      aria-selected={selected}
      title={title + ' · ' + address}
      onClick={() => open(session)}
      onKeyDown={activate}
      {...marquee}
    >
      <span className={css.slot}>{session.running && <StateDot state="ongoing" />}</span>
      <MarqueeText ref={ref} className={css.title}>
        {title}
      </MarqueeText>
      <span className={css.time}>{text.time(relativeTime(session.updatedAt, Date.now()))}</span>
    </div>
  );
}

function Group({ css, server, selected, navigation, workspace }: GroupProps & { workspace: Workspace }) {
  const [expanded, setExpanded] = React.useState(true);
  const title = workspaceTitle(workspace.title);
  const address = server.address.replace(/:22$/, '');
  const label = text.remote + ' · ' + address;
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
      title: session ? session.title || text.untitled : text.newSession,
    });
    setExpanded(true);
  }

  return (
    <div className={css.groupSection + ' dsh-remote-workspace'}>
      <div
        className={css.projectRow}
        role="treeitem"
        tabIndex={0}
        aria-label={title + ' · ' + label}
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
            <Tooltip label={text.newSession} side="bottom" align="end" delayMs={500} portal>
              <button
                className={css.iconButton}
                type="button"
                aria-label={text.newSession + ' · ' + title + ' · ' + address}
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

function ServerGroups({ list, ...props }: GroupProps & { list: Element | null }) {
  const { server, navigation } = props;
  const { data, refresh, error } = useQuery<Workspace[]>(
    { action: 'remote', id: server.id, command: { action: 'catalog' } },
    15000,
    60000,
  );
  React.useEffect(() => navigation.onRefresh(refresh), [navigation, refresh]);
  React.useEffect(() => {
    if (!data || error) return;
    navigation.servers.set(server.id, server);
    return () => {
      navigation.servers.delete(server.id);
    };
  }, [server, navigation, data, error]);
  if (error || !list) return null;
  return createPortal(
    data?.map((workspace) => <Group key={workspace.id} {...props} workspace={workspace} />),
    list,
  );
}

export function RemoteWorkspaces({ navigation, wide }: Props & { wide: boolean }) {
  const [list, setList] = React.useState<Element | null>(null);
  const selected = React.useSyncExternalStore(navigation.subscribe, navigation.selected);
  const { data, refresh } = useQuery<Dashboard>({ action: 'list' }, 15000);
  React.useEffect(() => navigation.onRefresh(refresh), [navigation, refresh]);

  const css = React.useMemo<GroupProps['css']>(() => {
    const { list, groupSection } = workspaceStyles('WorkspaceBrowser');
    return { ...workspaceStyles('Rows'), list, groupSection };
  }, []);

  // DSH replaces its tree during search. Keep remote groups in the regular list only.
  React.useLayoutEffect(() => {
    if (!wide) return;
    const area = document.querySelector('[data-sidebar-scrollport] [data-sidebar-list-area]');
    if (!area || !css.list || !css.groupSection || !css.projectRow) return;
    const update = () => setList(area.querySelector(`[role="tree"].${CSS.escape(css.list)}`));
    update();
    const observer = new MutationObserver(update);
    observer.observe(area, { childList: true });
    return () => {
      observer.disconnect();
      setList(null);
    };
  }, [css, wide]);

  React.useEffect(() => {
    if (selected && data && !data.servers.some((server) => server.id === selected.id)) navigation.back();
  }, [data, selected, navigation]);

  return data?.servers.map((server) => (
    <ServerGroups key={server.id} list={list} css={css} server={server} selected={selected} navigation={navigation} />
  ));
}
