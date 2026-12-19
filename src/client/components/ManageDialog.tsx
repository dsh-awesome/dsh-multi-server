import * as React from 'react';

import {
  release,
  validChange,
  validPackage,
  validVersion,
  type Maintenance,
  type PluginChange,
  type Server,
  type Setup,
  type Snapshot,
} from '../../shared';
import { useMaintenance, type OnStarted } from '../hooks/use-request';
import { shortAddress } from '../lib/format';
import { text } from '../locale';
import { ActionDialog } from './ActionDialog';
import { Field } from './Field';

interface Props {
  server: Server;
  data: Snapshot;
  intent: { kind: Exclude<Setup, 'installDsh'> } | PluginChange;
  close: () => void;
  refresh: OnStarted;
}

export function ManageDialog({ server, data, intent, close, refresh }: Props) {
  const [packageInput, setPackageInput] = React.useState('name' in intent ? intent.name : '');
  const [versionInput, setVersionInput] = React.useState('');
  const name = packageInput.trim();
  const version = versionInput.trim() || undefined;
  const { submit, pending, error } = useMaintenance(server.id, refresh, close);
  const { kind } = intent;
  const [user] = React.useState(data.runAs);
  const install = kind === 'install';
  const update = kind === 'update';
  const label = text.actions[kind].label;
  const change: Maintenance =
    'name' in intent
      ? { kind: intent.kind, name, version }
      : intent.kind === 'grantAccess'
        ? { kind: intent.kind, user: user! }
        : { kind: intent.kind };
  const busy = data.job?.state === 'running';
  const title =
    'name' in intent
      ? intent.kind === 'install'
        ? label
        : text.plugins.confirm[intent.kind](intent.name)
      : intent.kind === 'grantAccess'
        ? text.dsh.confirm.grantAccess(user!)
        : text.dsh.confirm[intent.kind];
  const address = shortAddress(server.address);
  const description =
    kind === 'remove' || kind === 'disable'
      ? text.plugins.consequence[kind](address)
      : kind === 'updateBridge'
        ? text.dsh.update(address, release)
        : undefined;

  return (
    <ActionDialog
      title={title}
      description={description}
      server={description ? undefined : address}
      confirmLabel={label}
      danger={kind === 'remove'}
      pending={pending}
      disabled={
        busy || (kind === 'grantAccess' && (!user || user !== data.runAs)) || ('name' in change && !validChange(change))
      }
      error={error}
      onConfirm={() => submit(change)}
      onCancel={close}
    >
      {install && (
        <Field
          label={text.plugins.package}
          initialFocus
          value={packageInput}
          onChange={setPackageInput}
          placeholder="@scope/dsh-plugin"
          maxLength={214}
          disabled={pending || busy}
          error={packageInput && !validPackage(name) ? text.plugins.invalidPackage : undefined}
        />
      )}
      {(install || update) && (
        <Field
          label={install ? text.plugins.optionalVersion : text.plugins.version}
          initialFocus={update}
          value={versionInput}
          onChange={setVersionInput}
          placeholder="1.2.3"
          maxLength={100}
          disabled={pending || busy}
          error={version && !validVersion(version) ? text.plugins.invalidVersion : undefined}
        />
      )}
    </ActionDialog>
  );
}
