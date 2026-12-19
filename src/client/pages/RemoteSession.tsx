import * as React from 'react';

import { Thread } from '../components/Thread';
import type { ClientContext, PanelProps } from '../context';
import type { Navigation } from '../lib/navigation';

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
  return <Thread key={target.key} {...props} target={target} />;
}
