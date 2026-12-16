import type { ComponentType } from 'react';
import type { ClientContext } from '../context';

// Keep the original slot registration, session scope, store and injected props.
export function wrapSlot<P extends object>(
  ctx: ClientContext,
  name: string,
  wrap: (original: ComponentType<P>) => ComponentType<P>,
) {
  ctx.effect(() => {
    const slot = ctx.slots.entries<unknown, P>(name)[0];
    if (!slot) return () => {};
    const original = slot.component;
    const component = wrap(original);
    slot.component = component;
    return () => {
      if (slot.component === component) slot.component = original;
    };
  });
}
