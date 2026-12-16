import * as React from 'react';
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { useAction } from '../hooks/use-request';
import { text } from '../locale';
import { Notice } from './Notice';

interface Props {
  initial?: string;
  onConnect: () => void;
  onCancel: () => void;
}

export function ConnectForm({ initial = '', onConnect, onCancel }: Props) {
  const formId = React.useId();
  const [address, setAddress] = React.useState(initial);
  const [key, setKey] = React.useState('');
  const { run, pending, error } = useAction();
  const disabled = pending || !address.trim() || !key.trim();

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    if (disabled) return;
    if (await run({ action: 'connect', address, key })) onConnect();
  }

  return (
    <Modal
      open
      title={initial ? text.retry : text.add}
      closeLabel={text.close}
      onClose={() => {
        if (!pending) onCancel();
      }}
      backdropBlur={false}
      footer={
        <>
          <Button variant="outline" disabled={pending} onClick={onCancel}>
            {text.cancel}
          </Button>
          <Button form={formId} type="submit" variant="primary" disabled={disabled}>
            {pending ? text.connecting : text.connect}
          </Button>
        </>
      }
    >
      <form id={formId} className="dsh-multi-server connect" onSubmit={connect}>
        <label>
          {text.address}
          <Input
            data-modal-autofocus={initial ? undefined : ''}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={pending}
            value={address}
            placeholder="https://dsh.example.com:3080"
            onChange={(e) => setAddress(e.target.value)}
          />
        </label>
        <label>
          {text.key}
          <Input
            type="password"
            autoComplete="off"
            data-modal-autofocus={initial ? '' : undefined}
            disabled={pending}
            value={key}
            placeholder={text.keyPlaceholder}
            onChange={(e) => setKey(e.target.value)}
          />
        </label>
        <Notice error={error} />
      </form>
    </Modal>
  );
}
