import * as React from 'react';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { ErrorCode } from '../../shared';
import { text } from '../locale';
import { Notice } from './Notice';
import { Source } from './Source';

interface Props {
  title: string;
  description?: string;
  server?: string;
  confirmLabel: string;
  pending: boolean;
  disabled?: boolean;
  danger?: boolean;
  error?: ErrorCode;
  errorDetail?: string;
  onConfirm(): void;
  onCancel(): void;
  className?: string;
  children?: React.ReactNode;
}

export function ActionDialog({
  title,
  description,
  server,
  confirmLabel,
  pending,
  disabled,
  danger,
  error,
  errorDetail,
  onConfirm,
  onCancel,
  className = 'dialog-form',
  children,
}: Props) {
  const form = React.useId();
  const blocked = pending || disabled;
  const hasFields = React.Children.toArray(children).length > 0;

  return (
    <Modal
      open
      className="dsh-multi-server-dialog"
      contentClassName="dsh-multi-server-dialog-content"
      title={title}
      description={description}
      closeLabel={text.common.close}
      onClose={() => !pending && onCancel()}
      backdropBlur={false}
      footer={
        <>
          <Button variant="outline" data-modal-autofocus="" disabled={pending} onClick={onCancel}>
            {text.common.cancel}
          </Button>
          <Button
            type={hasFields ? 'submit' : 'button'}
            form={hasFields ? form : undefined}
            variant="primary"
            className={danger ? 'dsh-multi-server-danger' : undefined}
            disabled={blocked}
            onClick={hasFields ? undefined : onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {(hasFields || error || server) && (
        <form
          id={form}
          className={'dsh-multi-server ' + className}
          onSubmit={(event) => {
            event.preventDefault();
            if (!blocked) onConfirm();
          }}
        >
          {server && <Source address={server} />}
          {children}
          {error && (
            <Notice>
              {errorDetail ? text.common.errorDetail(text.errors[error], errorDetail) : text.errors[error]}
            </Notice>
          )}
        </form>
      )}
    </Modal>
  );
}
