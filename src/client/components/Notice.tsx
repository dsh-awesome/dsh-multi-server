import * as React from 'react';

export function Notice({ id, children }: React.PropsWithChildren<{ id?: string }>) {
  return (
    <p id={id} className="notice" role="alert">
      {children}
    </p>
  );
}
