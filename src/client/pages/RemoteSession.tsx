import * as React from 'react';
import { IconGlobeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Conversation as History, ErrorCode } from '../../shared';
import { Loading } from '../components/Loading';
import { Notice } from '../components/Notice';
import type { ClientContext, PanelProps } from '../context';
import { useQuery } from '../hooks/use-request';
import type { Navigation, Target } from '../lib/navigation';
import { errorCode } from '../lib/request';
import { connectSession } from '../lib/session';
import { text } from '../locale';

interface Props extends PanelProps {
  ctx: ClientContext;
  navigation: Navigation;
}

export function RemoteSession(props: Props) {
  const { navigation } = props;
  const target = React.useSyncExternalStore(navigation.subscribe, navigation.selected);
  React.useEffect(() => {
    if (!target) navigation.back();
  }, [navigation, target]);
  if (!target) return null;
  const key = JSON.stringify([target.id, target.workspaceId, target.sessionId]);
  return <Thread key={key} {...props} target={target} />;
}

function Thread({ target, navigation, ctx, SessionProvider, renderSlot }: Props & { target: Target }) {
  const { id, workspaceId } = target;
  const [connection, setConnection] = React.useState<Awaited<ReturnType<typeof connectSession>>>();
  const [openError, setOpenError] = React.useState<ErrorCode>();
  const sessionId = connection?.sessionId;
  const { data, error, refresh } = useQuery<History>(
    sessionId ? { action: 'remote', id, command: { action: 'read', workspaceId, sessionId, controls: true } } : null,
    2000,
  );
  const initial = React.useRef(target);

  React.useLayoutEffect(() => {
    const controller = new AbortController();
    let close: (() => void) | undefined;
    connectSession(ctx, initial.current, navigation, refresh, controller.signal)
      .then((current) => {
        if (controller.signal.aborted) return current.close();
        close = current.close;
        setConnection(current);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setOpenError(errorCode(e));
      });
    return () => {
      controller.abort();
      close?.();
    };
  }, [ctx, navigation, refresh]);

  React.useLayoutEffect(() => {
    if (data) connection?.update(data);
  }, [data, connection]);

  const view = data && connection?.ref;
  React.useLayoutEffect(() => view && navigation.mount(view), [navigation, view]);
  return (
    <section className="dsh-remote-thread">
      <header data-window-drag="">
        <h2>{target.title}</h2>
        <span title={target.workspace + ' · ' + target.address}>
          <IconGlobeOutlineRegular size={14} />
          <span>{target.address}</span>
        </span>
        <div data-remote-corner="" />
      </header>
      {!data && !error && !openError && <Loading label={text.loading} />}
      {data?.status === 'attention' && <span role="status">{text.attention}</span>}
      {connection && data && (
        <SessionProvider session={connection.ref}>{renderSlot('dsh-multi-server.conversation', {})}</SessionProvider>
      )}
      <Notice error={openError ?? error} />
    </section>
  );
}
