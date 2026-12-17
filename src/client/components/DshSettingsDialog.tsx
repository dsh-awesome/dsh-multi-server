import * as React from 'react';
import { Checkbox, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { dshVersions, validDomain, type DshConfig, type InstallOptions, type Server } from '../../shared';
import { useMaintenance, useQuery } from '../hooks/use-request';
import { shortAddress } from '../lib/format';
import { text } from '../locale';
import { ActionDialog } from './ActionDialog';
import { Choice } from './Choice';
import { Field } from './Field';
import { Loading } from './Loading';

type Mode = 'local' | 'domain';
interface Props {
  server: Server;
  editing: boolean;
  busy: boolean;
  close(): void;
  refresh(): void;
}

const defaults: InstallOptions = { user: 'dsh-web', version: dshVersions[0], domain: '', https: false };

export function DshSettingsDialog({ server, editing, busy, close, refresh }: Props) {
  const access = React.useId();
  const config = useQuery<DshConfig>(editing ? { action: 'dshConfig', id: server.id } : null, 0);
  const action = useMaintenance(server.id, refresh, close);
  const [draft, setDraft] = React.useState<Partial<InstallOptions>>({});
  const [selected, select] = React.useState<Mode>();
  const current = config.data ?? defaults;
  const { user, version, domain: host } = { ...current, ...draft };
  const versions = dshVersions.includes(current.version) ? dshVersions : [current.version, ...dshVersions];
  const mode = selected ?? (current.domain ? 'domain' : 'local');
  const domain = mode === 'domain' ? host.trim().toLowerCase().replace(/\.$/, '') : '';
  const https = mode === 'domain' && (draft.https ?? (current.domain ? current.https : true));
  const invalidDomain = mode === 'domain' && !validDomain(domain);
  const changed =
    user !== current.user || version !== current.version || domain !== current.domain || https !== current.https;
  const pending = action.pending || busy;
  const disabled = busy || (editing && (!config.data || !changed)) || invalidDomain;

  function submit() {
    if (!editing) return action.submit({ kind: 'installDsh', options: { user, domain, https, version } });
    if (!config.data) return;
    return action.submit({
      kind: 'configureDsh',
      revision: config.data.revision,
      options: { user, domain, https, version: version === current.version ? undefined : version },
    });
  }

  return (
    <ActionDialog
      className="dsh-settings"
      title={editing ? text.dsh.title : text.actions.installDsh.label}
      description={shortAddress(server.address)}
      confirmLabel={config.error ? text.common.retry : editing ? text.dsh.save : text.dsh.deploy}
      pending={action.pending}
      disabled={!config.error && disabled}
      error={config.error ?? action.error}
      onConfirm={config.error ? config.refresh : submit}
      onCancel={close}
    >
      {config.error ? null : editing && !config.data ? (
        <Loading label={text.common.loading} />
      ) : (
        <>
          <div className="setting-choices">
            <Choice
              label={text.dsh.version}
              value={version}
              disabled={pending}
              options={versions}
              onChange={(version) => setDraft({ ...draft, version })}
            />
            <Choice
              label={text.dsh.runAs}
              value={user}
              disabled={pending}
              options={['dsh-web', 'root'] as const}
              onChange={(user) => setDraft({ ...draft, user })}
            />
          </div>
          <div className="setting-access">
            <span>{text.dsh.accessMode}</span>
            <SegmentedControl<Mode>
              id={access}
              value={mode}
              label={text.dsh.accessMode}
              options={[
                { value: 'local', label: text.dsh.localOnly },
                { value: 'domain', label: text.dsh.domainAccess },
              ]}
              disabled={pending}
              onChange={select}
            />
            <div role="tabpanel" id={access + '-' + mode + '-panel'} aria-labelledby={access + '-' + mode}>
              {mode === 'domain' ? (
                <>
                  <Field
                    label={text.dsh.domain}
                    value={host}
                    placeholder="dsh.example.com"
                    maxLength={254}
                    disabled={pending}
                    error={host && invalidDomain ? text.dsh.invalidDomain : undefined}
                    onChange={(domain) => setDraft({ ...draft, domain })}
                  />
                  <Checkbox
                    label={text.dsh.enableHttps}
                    checked={https}
                    disabled={pending}
                    onChange={(https) => setDraft({ ...draft, https })}
                  />
                </>
              ) : current.domain ? (
                <p className="muted">{text.dsh.closeDomain}</p>
              ) : null}
            </div>
          </div>
        </>
      )}
    </ActionDialog>
  );
}
