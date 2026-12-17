import type { KeyboardEvent } from 'react';

// Tree rows are focusable elements, not buttons, so Enter and Space need wiring.
export function activate(event: KeyboardEvent<HTMLElement>) {
  if (event.currentTarget === event.target && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    event.currentTarget.click();
  }
}
