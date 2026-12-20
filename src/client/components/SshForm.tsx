import * as React from 'react';
import {
  Button,
  IconCloseOutlineRegular,
  IconFolderOpenOutlineRegular,
  Input,
  isMobileDevice,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { noteLimit } from '../../shared';
import { useAction } from '../hooks/use-request';
import { text } from '../locale';
import { ActionDialog } from './ActionDialog';
import { Field } from './Field';

interface Props {
  onConnect: () => void;
  onCancel: () => void;
}

export function SshForm({ onConnect, onCancel }: Props) {
  const inputId = React.useId();
  const picker = React.useRef<HTMLInputElement>(null);
  const [address, setAddress] = React.useState('');
  const [fingerprint, setFingerprint] = React.useState('');
  const [note, setNote] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [selection, setSelection] = React.useState<{ name: string; value: string } | 'reading'>();
  const { run, pending, error, clearError } = useAction();
  const secure = window.isSecureContext;
  const key = typeof selection === 'object' ? selection : undefined;
  const busy = pending || selection === 'reading';
  const canClear = !!key;
  const fileAction = canClear ? text.ssh.clearKey : text.ssh.chooseKey;
  const addressError = !fingerprint && error === 'sshAddress';

  function chooseKey() {
    if (!canClear) return picker.current?.click();
    setSelection(undefined);
    setPassword('');
    clearError();
  }

  async function selectKey(file?: File) {
    if (!file || !secure) return;
    clearError();
    setPassword('');
    setSelection('reading');
    // The server checks the key when connecting.
    setSelection({ name: file.name, value: await file.text().catch(() => '') });
  }

  async function connect() {
    if (!fingerprint) {
      const result = await run<{ fingerprint: string }>({ action: 'sshFingerprint', address });
      if (result) setFingerprint(result.fingerprint);
      return;
    }
    const login = { password, privateKey: key?.value };
    if (await run({ action: 'sshConnect', address, fingerprint, login, note: note.trim() || undefined })) onConnect();
  }

  return (
    <ActionDialog
      title={fingerprint ? text.ssh.fingerprint : text.ssh.title}
      confirmLabel={pending ? text.ssh.connecting : fingerprint ? text.ssh.trust : text.ssh.connect}
      pending={pending}
      disabled={busy || !address.trim()}
      error={addressError ? undefined : (error ?? (!secure && fingerprint ? 'sshSecure' : undefined))}
      onConfirm={connect}
      onCancel={onCancel}
    >
      {!fingerprint ? (
        <Field
          initialFocus
          label={text.ssh.address}
          placeholder="deploy@example.com:22"
          value={address}
          disabled={pending}
          error={addressError ? text.errors.sshAddress : undefined}
          onChange={(value) => {
            setAddress(value);
            clearError();
          }}
        />
      ) : (
        <>
          <div>
            <h3>{address.trim()}</h3>
            <code className="muted">{fingerprint}</code>
          </div>
          <div className="credential">
            <div className="row">
              <label htmlFor={inputId}>{key ? text.ssh.passphrase : text.ssh.password}</label>
              {key && (
                <Tooltip label={key.name} onlyWhenClipped side="top" portal>
                  <span className="muted grow">{key.name}</span>
                </Tooltip>
              )}
            </div>
            <div className="key-field">
              <Input
                id={inputId}
                className="key-input"
                autoFocus={!isMobileDevice()}
                type="password"
                autoComplete="off"
                disabled={busy || !secure}
                placeholder={key ? text.ssh.optional : text.ssh.defaults}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearError();
                }}
              />
              <Tooltip label={fileAction} portal>
                <Button
                  type="button"
                  size="sm"
                  aria-label={fileAction}
                  icon={canClear ? <IconCloseOutlineRegular size={16} /> : <IconFolderOpenOutlineRegular size={16} />}
                  disabled={busy || (!secure && !canClear)}
                  onClick={chooseKey}
                />
              </Tooltip>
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
          <Field
            label={text.ssh.note}
            placeholder={text.ssh.notePlaceholder}
            maxLength={noteLimit}
            value={note}
            disabled={busy}
            onChange={setNote}
          />
        </>
      )}
    </ActionDialog>
  );
}
