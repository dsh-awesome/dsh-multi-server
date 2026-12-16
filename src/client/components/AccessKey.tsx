import * as React from 'react';
import {
  Button,
  IconCheckOutlineRegular,
  IconCopyOutlineRegular,
  IconEyeOutlineRegular,
  IconEyeOffOutlineRegular,
  IconRefreshOutlineRegular,
  IconWifiOffOutlineRegular,
  Input,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { useAction } from '../hooks/use-request';
import { text } from '../locale';
import { Confirm } from './Confirm';
import { Notice } from './Notice';

interface Props {
  enabled: boolean;
  refresh: () => void;
}

export function AccessKey({ enabled, refresh }: Props) {
  const [confirm, setConfirm] = React.useState<'rotate' | 'disable'>();
  const [visible, setVisible] = React.useState('');
  const [copyState, setCopyState] = React.useState<'copied' | 'failed'>();
  const { run, pending, error } = useAction();

  React.useEffect(() => {
    if (!copyState) return;
    const timer = setTimeout(() => setCopyState(undefined), 1800);
    return () => clearTimeout(timer);
  }, [copyState]);

  React.useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setVisible(''), 30000);
    return () => clearTimeout(timer);
  }, [visible]);

  async function toggleKey() {
    if (visible) return setVisible('');
    const result = await run<{ key: string }>({ action: 'key' });
    if (result) setVisible(result.key);
  }

  async function copyKey() {
    const result = await run<{ key: string }>({ action: 'key' });
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.key);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  async function change(action: 'rotate' | 'disable') {
    if (!(await run({ action }))) return;
    setCopyState(undefined);
    setVisible('');
    setConfirm(undefined);
    refresh();
  }

  function action(label: string, icon: React.ReactNode, onClick: () => void) {
    return (
      <Tooltip label={label} side="top" delayMs={300} portal>
        <Button size="sm" aria-label={label} icon={icon} onClick={onClick} disabled={pending} />
      </Tooltip>
    );
  }

  return (
    <div className="access">
      <h3>{text.access}</h3>
      {!enabled ? (
        <div className="row">
          <span className="muted grow">{text.revoked}</span>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => change('rotate')}>
            {text.enable}
          </Button>
        </div>
      ) : (
        <div className="row">
          <div className="key-field">
            <Input
              className="key-input"
              readOnly
              aria-label={text.access}
              value={visible || '••••••••••••••••'}
              onFocus={(event) => event.target.select()}
            />
            {action(
              visible ? text.hide : text.show,
              visible ? <IconEyeOffOutlineRegular size={16} /> : <IconEyeOutlineRegular size={16} />,
              toggleKey,
            )}
          </div>
          {action(
            copyState === 'copied' ? text.copied : text.copy,
            copyState === 'copied' ? <IconCheckOutlineRegular size={16} /> : <IconCopyOutlineRegular size={16} />,
            copyKey,
          )}
          {action(text.rotate, <IconRefreshOutlineRegular size={16} />, () => setConfirm('rotate'))}
          {action(text.disable, <IconWifiOffOutlineRegular size={16} />, () => setConfirm('disable'))}
        </div>
      )}
      {copyState === 'failed' && (
        <span className="muted" role="alert">
          {text.copyFailed}
        </span>
      )}
      <Notice error={confirm ? undefined : error} />
      {confirm && (
        <Confirm
          title={confirm === 'rotate' ? text.rotateTitle : text.disableTitle}
          description={text.revoke}
          confirmLabel={text[confirm]}
          pending={pending}
          error={error}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => change(confirm)}
        />
      )}
    </div>
  );
}
