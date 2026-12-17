import * as React from 'react';
import { Button, Modal, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { signingIn, type Account, type Server } from '../../shared';
import { useAction, useQuery } from '../hooks/use-request';
import { balance, shortAddress } from '../lib/format';
import { createModels, type ModelsSection } from '../lib/models';
import { request } from '../lib/request';
import { text } from '../locale';
import { ActionDialog } from './ActionDialog';
import { Loading } from './Loading';
import { Notice } from './Notice';
import { Source } from './Source';

interface Props {
  server: Server;
  close(): void;
}

// The server's DeepSeek account with its balance, then the host's own Models settings run against the server's DSH.
export function ModelsDialog({ server, close }: Props) {
  const [view, setView] = React.useState<'list' | 'signOut'>('list');
  const [polling, setPolling] = React.useState(false);
  const client = React.useMemo(
    () => ({
      locale: document.documentElement.lang || navigator.language,
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    }),
    [],
  );
  const account = useQuery<Account>(
    { action: 'remote', id: server.id, command: { action: 'account', client } },
    polling ? 1500 : 0,
  );
  const { run, pending, error, clearError } = useAction();
  const address = shortAddress(server.address);
  const data = account.data;
  const active = !!data && signingIn(data);
  const authorizeUrl = active ? data.attempt?.authorizeUrl : undefined;
  const failed = !active && (data?.attempt?.phase === 'failed' || data?.attempt?.phase === 'expired');
  React.useEffect(() => setPolling(active), [active]);

  function change(change: 'signIn' | 'cancel' | 'signOut') {
    return { action: 'remote', id: server.id, command: { action: 'account', change, client } } as const;
  }

  async function update(next: 'signIn' | 'signOut') {
    if (!(await run<Account>(change(next)))) return;
    // The reply has no balance, so read the account again.
    account.refresh();
    setView('list');
  }

  function cancel() {
    // Closing the dialog ends the sign-in, which also closes the SSH tunnel.
    if (active) void request(JSON.stringify(change('cancel')), AbortSignal.timeout(10000)).catch(() => {});
    close();
  }

  if (view === 'signOut')
    return (
      <ActionDialog
        title={text.account.confirmSignOut}
        description={text.account.signOutHint(address)}
        confirmLabel={text.account.signOut}
        danger
        pending={pending}
        error={error}
        onConfirm={() => update('signOut')}
        onCancel={() => {
          clearError();
          setView('list');
        }}
      />
    );

  const open = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');
  const bonus = data?.balance?.bonus.filter((wallet) => Number(wallet.balance) > 0) ?? [];
  const wallets = data?.balance?.wallets ?? [];

  return (
    <Modal
      open
      className="dsh-multi-server-dialog dsh-multi-server-models"
      contentClassName="dsh-multi-server-dialog-content"
      title={text.models.title}
      closeLabel={text.common.close}
      onClose={() => !pending && cancel()}
      backdropBlur={false}
    >
      <div className="dsh-multi-server providers">
        <Source address={address} />
        {!(data || account.error) ? (
          <Loading label={text.common.loading} />
        ) : (
          <section className="provider">
            <div className="provider-head">
              <span className="provider-identity">
                <h3>{text.account.title}</h3>
                {account.error ? (
                  <Status state="error">{text.errors[account.error]}</Status>
                ) : failed ? (
                  <Status state="error">{text.account.failed}</Status>
                ) : active ? (
                  <Status state="ongoing">{authorizeUrl ? text.account.waiting : text.account.initializing}</Status>
                ) : (
                  <Status state={data?.signedIn ? 'done' : 'idle'}>
                    {data?.signedIn ? text.account.signedIn : text.account.signedOut}
                  </Status>
                )}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={pending || (active && !authorizeUrl)}
                onClick={() =>
                  account.error
                    ? account.refresh()
                    : authorizeUrl
                      ? open(authorizeUrl)
                      : data?.signedIn
                        ? setView('signOut')
                        : void update('signIn')
                }
              >
                {account.error
                  ? text.common.retry
                  : active
                    ? text.account.open
                    : data?.signedIn
                      ? text.account.signOut
                      : text.account.signIn}
              </Button>
            </div>
            {data?.signedIn && !active && (
              <dl className="wallet">
                {data.contact && (
                  <div>
                    <dt>{text.account.contact}</dt>
                    <dd>{data.contact}</dd>
                  </div>
                )}
                <div>
                  <dt>{text.account.balance}</dt>
                  <dd className={data.balance ? 'amount' : 'muted'}>
                    {data.balance && wallets.length ? wallets.map(balance).join(' + ') : text.account.unavailable}
                  </dd>
                </div>
                {bonus.length > 0 && (
                  <div>
                    <dt>{text.account.bonus}</dt>
                    <dd className="amount">{bonus.map(balance).join(' + ')}</dd>
                  </div>
                )}
                {data.links && (
                  <div>
                    <dt className="muted">{text.account.more}</dt>
                    <dd className="links">
                      <Button size="sm" variant="outline" onClick={() => open(data.links!.usage)}>
                        {text.account.usage}
                      </Button>
                      <Button size="sm" variant="primary" onClick={() => open(data.links!.topUp)}>
                        {text.account.topUp}
                      </Button>
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {error && <Notice>{text.errors[error]}</Notice>}
          </section>
        )}
        <RemoteModels id={server.id} />
      </div>
    </Modal>
  );
}

function Status({ state, children }: { state: 'done' | 'error' | 'ongoing' | 'idle'; children: string }) {
  return (
    <span className="provider-status" data-state={state} role={state === 'error' ? 'alert' : 'status'}>
      <StateDot state={state} />
      {children}
    </span>
  );
}

// A fresh copy per dialog, so no settings or drafts carry over between servers.
function RemoteModels({ id }: { id: string }) {
  const [models, setModels] = React.useState<ModelsSection>();
  React.useEffect(() => {
    const next = createModels(id);
    setModels(next);
    return next.dispose;
  }, [id]);
  if (!models) return null;
  const { Section, props } = models;
  return (
    <div className="models-section">
      <Section {...props} />
    </div>
  );
}
