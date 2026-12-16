import * as React from 'react';
import { Button, IconWarningOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

interface Props {
  message: string;
  alert?: boolean;
  actionLabel: string;
  onAction: () => void;
}

// The host's notice block: one line of explanation beside the single way forward.
export function Callout({ message, alert, actionLabel, onAction }: Props) {
  return (
    <div className="callout" data-alert={alert}>
      {alert && <IconWarningOutlineRegular size={16} />}
      <p role={alert ? 'alert' : 'status'}>{message}</p>
      <Button size="sm" variant="outline" onClick={onAction}>
        {actionLabel}
      </Button>
    </div>
  );
}
