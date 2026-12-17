import * as React from 'react';

import type { ClientContext, RightbarProps } from '../context';
import type { Navigation } from '../lib/navigation';

interface Props extends RightbarProps {
  Native: React.ComponentType<RightbarProps>;
  navigation: Navigation;
  mounted: ClientContext['sidebarRight']['mounted'];
}

function retainTab() {
  return () => {};
}

export function Rightbar({ Native, navigation, mounted, ...props }: Props) {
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
  }, [ref, navigation, mounted]);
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
}
