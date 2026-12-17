import * as React from 'react';
import {
  Button,
  IconCloseOutlineRegular,
  IconWarningOutlineRegular,
  StateDot,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { text } from '../locale';

interface Props {
  message: string;
  state?: 'alert' | 'ongoing' | 'done';
  retryLabel?: string;
  pending?: boolean;
  onRetry?: () => void;
  onDismiss?: () => void;
}

export function Callout({ message, state, retryLabel = text.common.retry, pending, onRetry, onDismiss }: Props) {
  const alert = state === 'alert';
  return (
    <div className="callout" data-alert={alert}>
      {alert ? <IconWarningOutlineRegular size={16} /> : state && <StateDot state={state} />}
      <p role={alert ? 'alert' : 'status'}>{message}</p>
      {onRetry && (
        <Button size="sm" variant="outline" disabled={pending} onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
      {onDismiss && (
        <Tooltip label={text.common.close} side="top" portal>
          <Button size="sm" className="tool-button" aria-label={text.common.close} onClick={onDismiss}>
            <IconCloseOutlineRegular size={16} />
          </Button>
        </Tooltip>
      )}
    </div>
  );
}
