import * as React from 'react';
import {
  Button,
  IconCloseOutlineRegular,
  IconFolderOpenOutlineRegular,
  Input,
  isMobileDevice,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { useAction } from '../hooks/use-request';
import { text } from '../locale';
import { Notice } from './Notice';

interface Props {
  onConnect: () => void;
  onCancel: () => void;
}

export function SshForm({ onConnect, onCancel }: Props) {
  const formId = React.useId();
  const inputId = React.useId();
  const picker = React.useRef<HTMLInputElement>(null);
  const [address, setAddress] = React.useState('');
  const [fingerprint, setFingerprint] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [key, setKey] = React.useState<{ name: string; value: string }>();
  const [invalidKey, setInvalidKey] = React.useState(false);
  const { run, pending, error } = useAction();
  const secure = window.isSecureContext;
  const canClear = !!key || invalidKey;
  const fileAction = canClear ? text.sshClearKey : text.sshChooseKey;
  const disabled = !secure || pending || !address.trim() || invalidKey;

  function chooseKey() {
    if (!canClear) return picker.current?.click();
    setKey(undefined);
    setInvalidKey(false);
    setPassword('');
  }

  async function selectKey(file?: File) {
    if (!file) return;
    setInvalidKey(true);
    setKey(undefined);
    setPassword('');
    if (!file.size || file.size > 65536) return;
    const value = await file.text().catch(() => '');
    if (!value.includes('PRIVATE KEY-----')) return;
    setKey({ name: file.name, value });
    setInvalidKey(false);
  }

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    if (disabled) return;
    if (!fingerprint) {
      const result = await run<{ fingerprint: string }>({ action: 'sshFingerprint', address });
      if (result) setFingerprint(result.fingerprint);
      return;
    }
    const login = { password, privateKey: key?.value };
    if (await run({ action: 'sshConnect', address, fingerprint, login })) onConnect();
  }

  return (
    <Modal
      open
      title={fingerprint ? text.sshFingerprint : text.ssh}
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
            {pending ? text.connecting : fingerprint ? text.sshTrust : text.connect}
          </Button>
        </>
      }
    >
      <form id={formId} className="dsh-multi-server connect" onSubmit={connect}>
        {!fingerprint ? (
          <label>
            {text.address}
            <Input
              data-modal-autofocus=""
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="deploy@example.com:22"
              value={address}
              disabled={pending || !secure}
              onChange={(e) => setAddress(e.target.value)}
            />
          </label>
        ) : (
          <>
            <div>
              <h3>{address.trim()}</h3>
              <code className="muted">{fingerprint}</code>
            </div>
            <div className="credential">
              <div className="row">
                <label htmlFor={inputId}>{key ? text.sshPassphrase : text.sshPassword}</label>
                {key && (
                  <span className="muted grow" title={key.name}>
                    {key.name}
                  </span>
                )}
              </div>
              <div className="key-field">
                <Input
                  id={inputId}
                  className="key-input"
                  // This step mounts after the dialog opened, so the dialog's own initial focus cannot reach it.
                  autoFocus={!isMobileDevice()}
                  type="password"
                  autoComplete="off"
                  disabled={pending}
                  placeholder={key ? text.sshOptional : text.sshAgent}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  aria-label={fileAction}
                  icon={canClear ? <IconCloseOutlineRegular size={16} /> : <IconFolderOpenOutlineRegular size={16} />}
                  disabled={pending}
                  onClick={chooseKey}
                />
              </div>
              <input
                ref={picker}
                hidden
                type="file"
                onChange={(event) => {
                  void selectKey(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </div>
            <p className="muted">{text.sshSaved}</p>
          </>
        )}
        <Notice error={!secure ? 'sshSecure' : invalidKey ? 'sshKey' : error} />
      </form>
    </Modal>
  );
}
