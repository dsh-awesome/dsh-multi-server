import * as React from 'react';
import { Checkbox } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { pluginFields, type PluginSection, type RpcReply, type Server } from '../../shared';
import { useAction, useQuery } from '../hooks/use-request';
import { shortAddress } from '../lib/format';
import { text } from '../locale';
import { ActionDialog } from './ActionDialog';
import { Choice } from './Choice';
import { Field } from './Field';
import { Loading } from './Loading';
import { Notice } from './Notice';

interface Props {
  server: Server;
  name: string;
  sections: string[];
  close(): void;
}

function parse(type: string, value: string) {
  if (type === 'boolean') return value === 'true';
  if (type === 'number') return value.trim() && Number.isFinite(Number(value)) ? Number(value) : undefined;
  if (type.endsWith('[]')) {
    try {
      const items: unknown = JSON.parse(value);
      return Array.isArray(items) && items.every((item) => typeof item === type.slice(0, -2)) ? items : undefined;
    } catch {
      return undefined;
    }
  }
  return value;
}

export function PluginSettingsDialog({ server, name, sections, close }: Props) {
  const { id } = server;
  const { data, error, refresh } = useQuery<RpcReply>(
    { action: 'remote', id, command: { action: 'settings', endpoint: 'settings/describe', args: {} } },
    0,
  );
  const action = useAction();
  const [ns, select] = React.useState(sections[0]);
  const [draft, setDraft] = React.useState<Record<number, string>>({});
  const [failure, setFailure] = React.useState<string>();
  const view = data?.value as { writable: boolean; namespaces: PluginSection[] } | undefined;
  const section =
    data?.ok && view?.writable && Array.isArray(view.namespaces)
      ? view.namespaces.find((item) => item?.ns === ns)
      : undefined;
  const fields = React.useMemo(() => (section ? pluginFields(section) : []), [section]);
  const ops = fields.flatMap(({ path, value, type }, index) =>
    draft[index] === undefined || draft[index] === value ? [] : [{ op: 'set', path, value: parse(type, draft[index]) }],
  );
  const loadError = error ?? (data && !fields.length ? 'unavailable' : undefined);

  async function save() {
    if (!section) return;
    setFailure(undefined);
    const result = await action.run<RpcReply>({
      action: 'remote',
      id,
      command: {
        action: 'settings',
        endpoint: 'settings/mutate',
        args: { ns, ops, expectedRevision: section.revision },
      },
    });
    if (result?.ok) close();
    else if (result)
      setFailure(result.error?.code === 'settings/conflict' ? text.plugins.saveConflict : text.plugins.saveFailed);
  }

  return (
    <ActionDialog
      title={name}
      server={shortAddress(server.address)}
      confirmLabel={loadError ? text.common.retry : text.plugins.save}
      pending={action.pending}
      disabled={!loadError && (!ops.length || ops.some((op) => op.value === undefined))}
      error={loadError ?? action.error}
      onConfirm={loadError ? refresh : save}
      onCancel={close}
    >
      {!data && !error && <Loading label={text.common.loading} />}
      {sections.length > 1 && (
        <Choice
          label={text.plugins.component}
          value={ns}
          options={sections}
          disabled={action.pending || !!ops.length}
          onChange={(next) => {
            select(next);
            setDraft({});
            setFailure(undefined);
            action.clearError();
          }}
        />
      )}
      {fields.map((field, index) => {
        const label = field.path.join('.');
        const value = draft[index] ?? field.value;
        const change = (next: string) => {
          setDraft({ ...draft, [index]: next });
          setFailure(undefined);
          action.clearError();
        };
        const props = { label, disabled: action.pending };
        if (field.type === 'boolean')
          return (
            <Checkbox
              key={index}
              {...props}
              checked={value === 'true'}
              onChange={(checked) => change(String(checked))}
            />
          );
        if (field.options)
          return (
            <Choice
              key={index}
              {...props}
              value={value || text.plugins.choose}
              options={field.options}
              onChange={change}
            />
          );
        return (
          <Field
            key={index}
            {...props}
            value={value}
            placeholder={label}
            onChange={change}
            error={
              draft[index] !== undefined && parse(field.type, value) === undefined
                ? text.plugins.invalidValue
                : undefined
            }
          />
        );
      })}
      {failure && <Notice>{failure}</Notice>}
    </ActionDialog>
  );
}
