import * as React from 'react';
import { createPortal } from 'react-dom';

import type { ClientContext, PanelProps } from '../context';
import type { Navigation } from '../lib/navigation';
import { wrapSlot } from '../lib/slots';

interface RightbarProps {
  SessionProvider: PanelProps['SessionProvider'];
  renderSlot(name: 'rightbar.session', props: object): React.ReactNode;
  width: number;
  viewportWidth: number;
  canShow: boolean;
}

function retainTab() {
  return () => {};
}

export function installRightbar(ctx: ClientContext, navigation: Navigation) {
  const mounted = ctx.sidebarRight.mounted;
  wrapSlot<RightbarProps>(
    ctx,
    'rightbar',
    (Native) =>
      function Rightbar(props) {
        const ref = React.useSyncExternalStore(navigation.onView, navigation.view);
        const { SessionProvider, renderSlot, width, viewportWidth, canShow } = props;
        React.useLayoutEffect(() => {
          if (!ref) return;
          const id = ref.binding.sessionId;
          // The host clears its shortcut target whenever a non-conversation panel resizes.
          const sync = () => {
            if (navigation.selected() && mounted.getSnapshot() !== id) mounted.set(id);
          };
          const unsubscribe = mounted.subscribe(sync);
          sync();
          return () => {
            unsubscribe();
            if (mounted.getSnapshot() === id) mounted.set(undefined);
          };
        }, [ref]);
        return (
          <>
            <Native {...props} />
            {ref && (
              <div
                style={{ display: 'contents' }}
                key={ref.binding.sessionId}
                data-sidebar-right-session={ref.binding.sessionId}
              >
                <SessionProvider session={ref}>
                  {renderSlot('rightbar.session', { width, viewportWidth, canShow, active: true, retainTab })}
                </SessionProvider>
              </div>
            )}
          </>
        );
      },
  );

  // The corner and panel are two views of the same native session store.
  wrapSlot<{ sessionId: string }>(
    ctx,
    'rightbar.session',
    (Seat) =>
      function RightbarSeat(props) {
        const remote = props.sessionId === navigation.view()?.binding.sessionId;
        const corner = remote && document.querySelector('[data-remote-corner]');
        const Expand = ctx.slots.entries<unknown, typeof props>('conversation.session.header.corner')[0]?.component;
        return (
          <>
            <Seat {...props} />
            {corner && Expand && createPortal(<Expand {...props} />, corner)}
          </>
        );
      },
  );
}
