import * as React from 'react';
import {
  Button,
  IconCheckCircleOutlineRegular,
  IconDownloadOutlineRegular,
  IconPauseOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  IconSettingsOutlineRegular,
  IconShieldOutlineRegular,
  IconTrashOutlineRegular,
  IconWarningOutlineRegular,
  PluginArtworkDefault,
  Switch,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { Plugin, PluginChange, Server, Snapshot } from '../../shared';
import { useMaintenance, useQuery } from '../hooks/use-request';
import { text } from '../locale';
import { Callout } from './Callout';
import { Loading } from './Loading';
import { ManageDialog } from './ManageDialog';
import { PluginSettingsDialog } from './PluginSettingsDialog';

interface Props {
  server: Server;
  data: Snapshot;
  refresh: () => void;
}

const statusIcons = {
  enabled: IconCheckCircleOutlineRegular,
  disabled: IconPauseOutlineRegular,
  locked: IconShieldOutlineRegular,
  broken: IconWarningOutlineRegular,
};

function PluginIcon({ src }: { src?: string }) {
  const [failed, setFailed] = React.useState(false);
  return (
    <span className="plugin-icon" aria-hidden="true">
      {src && !failed ? (
        <img src={src} width={24} height={24} alt="" onError={() => setFailed(true)} />
      ) : (
        <PluginArtworkDefault size={24} />
      )}
    </span>
  );
}

function status(kind: keyof typeof statusIcons) {
  const Icon = statusIcons[kind];
  const label = text.plugins.status[kind];
  return (
    <Tooltip label={label} side="top" portal>
      <span className="plugin-status" data-status={kind} role="img" aria-label={label} tabIndex={0}>
        <Icon size={16} />
      </span>
    </Tooltip>
  );
}

export function PluginList(props: Props) {
  const {
    server: { id },
    data: { job },
  } = props;
  const [intent, choose] = React.useState<PluginChange & { kind: Exclude<PluginChange['kind'], 'enable'> }>();
  const [editing, edit] = React.useState<{ name: string; sections: string[] }>();
  const [expanded, setExpanded] = React.useState(false);
  const { data, error, refresh } = useQuery<Plugin[]>({ action: 'remote', id, command: { action: 'plugins' } }, 60000);
  const action = useMaintenance(id, props.refresh);
  const busy = job?.state === 'running' || action.pending;
  const completed = job?.state === 'running' ? undefined : job?.started;
  const lastRefresh = React.useRef(completed);
  React.useEffect(() => {
    if (completed === undefined || completed === lastRefresh.current) return;
    lastRefresh.current = completed;
    refresh();
  }, [completed, refresh]);

  function actionButton(name: string, label: string, Icon: typeof IconDownloadOutlineRegular, onClick: () => void) {
    return (
      <Tooltip label={label} portal>
        <Button size="sm" className="tool-button" aria-label={label + ' ' + name} disabled={busy} onClick={onClick}>
          <Icon size={16} />
        </Button>
      </Tooltip>
    );
  }

  const disabled = data?.filter((plugin) => !plugin.enabled).length ?? 0;
  const shown = expanded ? data : data?.filter((plugin) => plugin.enabled);

  return (
    <div className="plugins">
      <div className="row plugin-heading">
        <Tooltip label={text.common.refresh} portal>
          <Button size="sm" className="tool-button" aria-label={text.common.refresh} disabled={busy} onClick={refresh}>
            <IconRefreshOutlineRegular size={16} />
          </Button>
        </Tooltip>
        <Tooltip label={text.actions.install.label} portal>
          <Button
            size="sm"
            className="tool-button"
            aria-label={text.actions.install.label}
            disabled={busy}
            onClick={() => choose({ kind: 'install', name: '' })}
          >
            <IconPlusOutlineRegular size={16} />
          </Button>
        </Tooltip>
      </div>
      {error && <Callout state="alert" message={text.errors[error]} onRetry={refresh} />}
      {action.error && <Callout state="alert" message={text.errors[action.error]} onDismiss={action.clearError} />}
      {!data && !error && <Loading label={text.common.loading} />}
      {data?.length === 0 && <p className="note">{text.plugins.empty}</p>}
      {shown?.map(({ name, version, icon, enabled, locked, removable, updatable, broken, settings }) => (
        <div key={name} className="row plugin">
          <PluginIcon key={icon} src={icon} />
          <Tooltip label={name} onlyWhenClipped side="top" portal>
            <span className="plugin-name">
              <bdi dir="ltr">{name}</bdi>
            </span>
          </Tooltip>
          {version && (
            <Tooltip label={version} onlyWhenClipped side="top" portal>
              <span className="plugin-version muted">{version}</span>
            </Tooltip>
          )}
          {broken && status('broken')}
          {locked && !broken && status(enabled ? 'enabled' : 'disabled')}
          {locked ? (
            status('locked')
          ) : (
            <div className="row plugin-actions">
              {!!settings?.length &&
                actionButton(name, text.plugins.settings, IconSettingsOutlineRegular, () =>
                  edit({ name, sections: settings }),
                )}
              {updatable &&
                actionButton(name, text.actions.update.label, IconDownloadOutlineRegular, () =>
                  choose({ kind: 'update', name }),
                )}
              {removable &&
                actionButton(name, text.actions.remove.label, IconTrashOutlineRegular, () =>
                  choose({ kind: 'remove', name }),
                )}
              <Switch
                checked={enabled}
                label={name}
                disabled={busy || (broken && !enabled)}
                onChange={(next) => {
                  action.clearError();
                  if (next) void action.submit({ kind: 'enable', name });
                  else choose({ kind: 'disable', name });
                }}
              />
            </div>
          )}
        </div>
      ))}
      {disabled > 0 && (
        <div className="row plugin-more">
          <Button size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? text.plugins.hideDisabled : text.plugins.showDisabled(disabled)}
          </Button>
        </div>
      )}
      {editing && <PluginSettingsDialog {...editing} server={props.server} close={() => edit(undefined)} />}
      {intent && <ManageDialog {...props} intent={intent} close={() => choose(undefined)} />}
    </div>
  );
}
