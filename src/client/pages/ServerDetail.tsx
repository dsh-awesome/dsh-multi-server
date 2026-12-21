import * as React from 'react';
import { Button, IconChevronLeftOutlineMedium, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { changesDsh, needsBridge, noteLimit, type Maintenance, type Server, type Snapshot } from '../../shared';
import { ActionDialog } from '../components/ActionDialog';
import { Callout } from '../components/Callout';
import { DshPanel } from '../components/DshPanel';
import { Field } from '../components/Field';
import { Loading } from '../components/Loading';
import { PluginList } from '../components/PluginList';
import { Resources } from '../components/Resources';
import { RootPasswordDialog } from '../components/RootPasswordDialog';
import { useAction, useMaintenance } from '../hooks/use-request';
import { useSnapshot } from '../hooks/use-snapshot';
import { duration, shortAddress } from '../lib/format';
import { text } from '../locale';

interface Props {
  server: Server;
  onBack: () => void;
  reload: () => void;
}

// Finished job results stay on the server for two minutes; a dismissed one stays hidden for the session.
const dismissed = new Set<string>();

export function ServerDetail({ server, onBack, reload }: Props) {
  const [note, setNote] = React.useState<string>();
  const [submitted, setSubmitted] = React.useState<{ intent: Maintenance; started: number }>();
  const [removing, setRemoving] = React.useState(false);
  const [, rerender] = React.useReducer((n: number) => n + 1, 0);
  const { id } = server;
  const address = shortAddress(server.address);
  const { data, error, refresh, accept, fail } = useSnapshot(id, true);
  const root = useMaintenance(id, onStarted);
  const action = useAction();
  const retry = useAction();
  const [pluginsOpen, setPluginsOpen] = React.useState(false);
  if (pluginsOpen && data && !data.plugins) setPluginsOpen(false);
  const facts = data
    ? [
        [text.system.os, data.resources.system],
        [text.system.uptime, data.resources.uptime === undefined ? undefined : duration(data.resources.uptime)],
        [text.system.loadAverage, data.resources.load],
      ].filter(([, value]) => value)
    : [];

  function onStarted(intent: Maintenance, started: number) {
    setSubmitted({ intent, started });
    refresh();
  }

  async function reconnect() {
    const snapshot = await retry.run<Snapshot>({ action: 'inspect', id, history: true, retry: true }, fail);
    if (snapshot) accept(snapshot);
  }

  async function remove() {
    if (!(await action.run({ action: 'remove', id }))) return;
    reload();
    onBack();
  }

  function notice() {
    if (error) {
      const label = error.startsWith('ssh') ? text.ssh.reconnect : text.common.retry;
      return (
        <Callout
          state="alert"
          message={text.errors[error]}
          retryLabel={label}
          pending={retry.pending}
          onRetry={reconnect}
        />
      );
    }
    if (!data) return null;
    const { job } = data;
    if (job?.state === 'running') {
      return changesDsh(job) ? null : <Callout state="ongoing" message={text.actions[job.kind].running} />;
    }
    const finished = job ? `${id}:${job.started}` : '';
    if (job && !dismissed.has(finished)) {
      const dismiss = () => {
        dismissed.add(finished);
        rerender();
      };
      if (
        submitted?.started === job.started &&
        (job.error === 'sudo' || job.error === 'sudoAuth' || job.error === 'rootAuth')
      ) {
        return (
          <RootPasswordDialog
            key={finished}
            title={text.actions[job.kind].label}
            server={address}
            pending={root.pending}
            error={root.error ?? (job.error === 'sudo' ? undefined : job.error)}
            onCancel={dismiss}
            onConfirm={(elevation) => root.submit(submitted.intent, elevation)}
          />
        );
      }
      if (job.state === 'applied') {
        return <Callout state="done" message={text.actions[job.kind].applied} onDismiss={dismiss} />;
      }
      const summary = job.state === 'failed' ? text.errors[job.error ?? 'operation'] : text.job[job.state];
      const message = job.state === 'failed' && job.detail ? text.common.errorDetail(summary, job.detail) : summary;
      return <Callout state="alert" message={message} onDismiss={dismiss} />;
    }
    if (data.plugins === false) return <Callout state="alert" message={text.errors.unavailable} />;
    if (data.deployment === 'desktop' && needsBridge(data)) return <Callout message={text.dsh.desktop} />;
    return null;
  }

  return (
    <>
      <header className="row page-head" data-window-drag>
        <Tooltip label={text.common.back} side="top" delayMs={300} portal>
          <Button size="sm" className="back" aria-label={text.common.back} onClick={onBack}>
            <IconChevronLeftOutlineMedium size={18} />
          </Button>
        </Tooltip>
        <div className="grow">
          <h1>{data?.name || address}</h1>
          {data?.name && data.name !== address && <span className="muted">{address}</span>}
          {server.note && <p className="muted">{server.note}</p>}
        </div>
        <Button size="sm" variant="outline" onClick={() => setNote(server.note ?? '')}>
          {text.ssh.note}
        </Button>
        <Button size="sm" variant="outline" disabled={data?.job?.state === 'running'} onClick={() => setRemoving(true)}>
          {text.ssh.remove}
        </Button>
      </header>
      {note !== undefined && (
        <ActionDialog
          title={address}
          confirmLabel={text.ssh.save}
          disabled={note.trim() === (server.note ?? '')}
          pending={action.pending}
          error={action.error}
          onCancel={() => {
            action.clearError();
            setNote(undefined);
          }}
          onConfirm={async () => {
            if (!(await action.run({ action: 'setNote', id, note }))) return;
            setNote(undefined);
            reload();
          }}
        >
          <Field
            initialFocus
            label={text.ssh.note}
            placeholder={text.ssh.notePlaceholder}
            maxLength={noteLimit}
            value={note}
            disabled={action.pending}
            onChange={setNote}
          />
        </ActionDialog>
      )}
      {removing && (
        <ActionDialog
          danger
          title={text.ssh.removeTitle(address)}
          description={text.ssh.removeHint}
          confirmLabel={text.ssh.remove}
          pending={action.pending}
          error={action.error}
          onCancel={() => {
            action.clearError();
            setRemoving(false);
          }}
          onConfirm={remove}
        />
      )}
      {notice()}
      {!data && !error && <Loading label={text.ssh.connecting} />}
      {data && (
        <div className="resources">
          <DshPanel server={server} data={data} refresh={onStarted} />
          <Resources data={data.resources} history={data.history ?? []} />
          {data.plugins && (
            <details className="card plugin-panel" onToggle={(event) => setPluginsOpen(event.currentTarget.open)}>
              <summary>{text.plugins.title}</summary>
              {pluginsOpen && <PluginList server={server} data={data} refresh={refresh} />}
            </details>
          )}
          {facts.length > 0 && (
            <details className="card">
              <summary>{text.system.title}</summary>
              <dl className="facts">
                {facts.map(([label, value]) => (
                  <React.Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </details>
          )}
        </div>
      )}
    </>
  );
}
