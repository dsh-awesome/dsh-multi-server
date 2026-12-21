import * as React from 'react';
import { Button, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { canConfigure, changesDsh, setupFor, type Server, type Snapshot } from '../../shared';
import { useMaintenance, type OnStarted } from '../hooks/use-request';
import { text } from '../locale';
import { DshSettingsDialog } from './DshSettingsDialog';
import { ManageDialog } from './ManageDialog';
import { ModelsDialog } from './ModelsDialog';
import { Notice } from './Notice';

interface Props {
  server: Server;
  data: Snapshot;
  refresh: OnStarted;
}

export function DshPanel(props: Props) {
  const { server, data, refresh } = props;
  const [intent, choose] = React.useState<'installDsh' | 'configureDsh' | 'updateBridge' | 'grantAccess' | 'models'>();
  const action = useMaintenance(server.id, refresh);
  const { dsh, job } = data;
  const busy = job?.state === 'running' || action.pending;
  const progress = job && job.state === 'running' && changesDsh(job) ? job.kind : undefined;
  const setup = setupFor(data);
  return (
    <section className="card">
      <div className="row dsh-row">
        <div className="dsh-status grow" role={progress && 'status'}>
          <StateDot state={progress ? 'ongoing' : dsh === 'ready' ? 'done' : 'idle'} />
          <h3>{progress ? text.actions[progress].running : text.dsh.status[dsh]}</h3>
        </div>
        {dsh === 'ready' && !setup && (
          <Button size="sm" variant="outline" onClick={() => choose('models')}>
            {text.models.title}
          </Button>
        )}
        {canConfigure(data) && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => choose('configureDsh')}>
            {text.actions.configureDsh.label}
          </Button>
        )}
        {setup && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              action.clearError();
              if (setup === 'startDsh' || setup === 'installBridge') void action.submit({ kind: setup });
              else choose(setup);
            }}
          >
            {text.actions[setup].label}
          </Button>
        )}
      </div>
      {action.error && <Notice>{text.errors[action.error]}</Notice>}
      {intent &&
        (intent === 'models' ? (
          <ModelsDialog server={server} close={() => choose(undefined)} />
        ) : intent === 'installDsh' || intent === 'configureDsh' ? (
          <DshSettingsDialog
            server={server}
            editing={intent === 'configureDsh'}
            busy={busy}
            refresh={refresh}
            close={() => choose(undefined)}
          />
        ) : (
          <ManageDialog {...props} intent={{ kind: intent }} close={() => choose(undefined)} />
        ))}
    </section>
  );
}
