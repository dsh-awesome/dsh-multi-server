import * as React from 'react';
import { Input, isMobileDevice, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Elevation, ErrorCode } from '../../shared';
import { text } from '../locale';
import { ActionDialog } from './ActionDialog';

interface Props {
  title: string;
  server: string;
  pending: boolean;
  error?: ErrorCode;
  onCancel(): void;
  onConfirm(elevation: Elevation): void;
}

export function RootPasswordDialog({ onConfirm, ...props }: Props) {
  const [password, setPassword] = React.useState('');
  const id = React.useId();
  const [method, setMethod] = React.useState<Elevation['method']>(props.error === 'rootAuth' ? 'su' : 'sudo');
  const sudo = method === 'sudo';
  const tab = id + '-' + method;
  const error = props.error === (sudo ? 'rootAuth' : 'sudoAuth') ? undefined : props.error;
  const secure = window.isSecureContext;
  return (
    <ActionDialog
      {...props}
      confirmLabel={text.dsh.proceed}
      disabled={!secure || !password}
      error={secure ? error : 'sudo'}
      onConfirm={() => onConfirm({ method, password })}
    >
      {secure && (
        <div className="setting-access">
          <SegmentedControl<Elevation['method']>
            id={id}
            label={text.ssh.password}
            value={method}
            options={[
              { value: 'sudo', label: text.dsh.sudoPassword },
              { value: 'su', label: text.dsh.rootPassword },
            ]}
            disabled={props.pending}
            onChange={(next) => {
              setPassword('');
              setMethod(next);
            }}
          />
          <div role="tabpanel" id={tab + '-panel'} aria-labelledby={tab}>
            <Input
              type="password"
              aria-labelledby={tab}
              data-modal-autofocus={!isMobileDevice() ? '' : undefined}
              placeholder={sudo ? text.dsh.sudoPlaceholder : text.dsh.rootPlaceholder}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              maxLength={510}
              autoComplete="off"
              disabled={props.pending}
            />
          </div>
        </div>
      )}
    </ActionDialog>
  );
}
