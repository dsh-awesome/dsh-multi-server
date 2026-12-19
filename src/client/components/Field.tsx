import * as React from 'react';
import { Input, isMobileDevice } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { Notice } from './Notice';

interface Props {
  label: string;
  value: string;
  placeholder: string;
  type?: 'password';
  maxLength?: number;
  initialFocus?: boolean | 'select';
  disabled: boolean;
  error?: string;
  onChange(value: string): void;
}

export function Field({ label, type, value, placeholder, maxLength, initialFocus, disabled, error, onChange }: Props) {
  const id = React.useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        type={type}
        data-modal-autofocus={initialFocus && !disabled && !isMobileDevice() ? '' : undefined}
        value={value}
        onFocus={initialFocus === 'select' ? (event) => event.target.select() : undefined}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        className={error ? 'invalid-field' : undefined}
        aria-invalid={!!error}
        aria-describedby={error ? id + '-error' : undefined}
      />
      {error && <Notice id={id + '-error'}>{error}</Notice>}
    </div>
  );
}
