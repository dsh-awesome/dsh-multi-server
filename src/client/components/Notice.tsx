import * as React from 'react';

import type { ErrorCode } from '../../shared';
import { text } from '../locale';

export function Notice({ error }: { error?: ErrorCode }) {
  if (!error) return null;
  return (
    <p className="notice" role="alert">
      {text.errors[error]}
    </p>
  );
}
