import * as React from 'react';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { ErrorCode } from '../../shared';
import { text } from '../locale';
import { Notice } from './Notice';

interface Props {
  title: string;
  description: string;
  confirmLabel: string;
  pending: boolean;
  error?: ErrorCode;
  onConfirm: () => void;
  onCancel: () => void;
}

// DSH confirms destructive actions in a dialog that opens with focus on Cancel.
export function Confirm({ title, description, confirmLabel, pending, error, onConfirm, onCancel }: Props) {
  return (
    <Modal
      open
      title={title}
      description={description}
      closeLabel={text.close}
      onClose={() => {
        if (!pending) onCancel();
      }}
      backdropBlur={false}
      footer={
        <>
          <Button variant="outline" data-modal-autofocus="" disabled={pending} onClick={onCancel}>
            {text.cancel}
          </Button>
          <Button variant="primary" className="dsh-multi-server-danger" disabled={pending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {error && (
        <div className="dsh-multi-server">
          <Notice error={error} />
        </div>
      )}
    </Modal>
  );
}
