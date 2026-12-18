import * as React from 'react';
import { IconGlobeOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { conversationSlot, type Conversation as History, type ErrorCode } from '../../shared';
import type { ClientContext, PanelProps } from '../context';
import { useQuery } from '../hooks/use-request';
import type { Navigation, Target } from '../lib/navigation';
import { errorCode } from '../lib/request';
import { connectSession } from '../lib/session';
import { text } from '../locale';
import { Callout } from './Callout';
import { Loading } from './Loading';

interface Props extends PanelProps {
  ctx: ClientContext;
  navigation: Navigation;
  target: Target;
}

export function Thread({ target, navigation, ctx, SessionProvider, renderSlot }: Props) {
  const { id, workspaceId } = target;
  const [connection, setConnection] = React.useState<Awaited<ReturnType<typeof connectSession>>>();
  const [openError, setOpenError] = React.useState<ErrorCode>();
  const [attempt, setAttempt] = React.useState(0);
  const sessionId = connection?.sessionId;
  const { data, error, refresh } = useQuery<History>(
    sessionId ? { action: 'remote', id, command: { action: 'read', workspaceId, sessionId, controls: true } } : null,
    2000,
  );
  const initial = React.useRef(target);
  React.useLayoutEffect(() => {
    initial.current = target;
    connection?.setWorkspace(target.workspaceId);
  }, [connection, target]);

  React.useLayoutEffect(() => {
    const controller = new AbortController();
    let close: (() => void) | undefined;
    setOpenError(undefined);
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
  }, [ctx, navigation, refresh, attempt]);

  React.useLayoutEffect(() => {
    if (data) connection?.update(data);
  }, [data, connection]);

  // Moving to Ungrouped refreshes history without unmounting the composer and its draft.
  const view = connection && (data || navigation.view() === connection.ref) ? connection.ref : undefined;
  React.useLayoutEffect(() => view && navigation.mount(view), [navigation, view]);
  const failure = openError ?? error;
  return (
    <section className="dsh-multi-server-thread">
      <header data-window-drag="">
        <h2>{target.title}</h2>
        <Tooltip label={target.workspace + ' · ' + target.address} side="bottom" delayMs={500} portal>
          <span className="location">
            <IconGlobeOutlineRegular size={14} />
            <span>{target.address}</span>
          </span>
        </Tooltip>
        <div data-remote-corner="" />
      </header>
      {!view && !failure && <Loading label={text.common.loading} />}
      {(failure || data?.status === 'attention') && (
        <div className="dsh-multi-server notices">
          {failure ? (
            <Callout
              state="alert"
              message={text.errors[failure]}
              onRetry={openError ? () => setAttempt((value) => value + 1) : refresh}
            />
          ) : (
            <Callout message={text.session.attention} />
          )}
        </div>
      )}
      {view && <SessionProvider session={view}>{renderSlot(conversationSlot, {})}</SessionProvider>}
    </section>
  );
}
