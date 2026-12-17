import * as React from 'react';
import { createPortal } from 'react-dom';

import type { ClientContext } from '../context';
import type { Navigation } from '../lib/navigation';

interface SeatProps {
  sessionId: string;
}

interface Props extends SeatProps {
  Seat: React.ComponentType<SeatProps>;
  navigation: Navigation;
  slots: ClientContext['slots'];
}

// The corner and panel are two views of the same native session store.
export function RightbarSeat({ Seat, navigation, slots, ...props }: Props) {
  const remote = props.sessionId === navigation.view()?.binding.sessionId;
  const corner = remote && document.querySelector('[data-remote-corner]');
  const Expand = slots.entries<unknown, SeatProps>('conversation.session.header.corner')[0]?.component;
  return (
    <>
      <Seat {...props} />
      {corner && Expand && createPortal(<Expand {...props} />, corner)}
    </>
  );
}
