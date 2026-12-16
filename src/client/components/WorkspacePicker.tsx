import * as React from 'react';
import {
  Button,
  IconGlobeOutlineRegular,
  IconFolderOpenOutlineRegular,
  Input,
  Menu,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import type { RemoteReply, Server, WorkspaceCommand } from '../../shared';
import type { ClientContext } from '../context';
import { useAction } from '../hooks/use-request';
import type { Navigation } from '../lib/navigation';
import { request } from '../lib/request';
import { wrapSlot } from '../lib/slots';
import { text, workspaceTitle } from '../locale';
import { Notice } from './Notice';

interface Flow {
  open: boolean;
  onCancel(): void;
  renderFactorySlot(name: 'directory.browser.dialog', props: object): React.ReactNode;
}

function directory(id: string, command: WorkspaceCommand, signal?: AbortSignal) {
  return request(JSON.stringify({ action: 'remote', id, command }), signal ?? new AbortController().signal);
}

function RemoteDirectory({ server, navigation, flow }: { server: Server; navigation: Navigation; flow: Flow }) {
  const formId = React.useId();
  const [manual, setManual] = React.useState(false);
  const [path, setPath] = React.useState('');
  const { run, pending, error } = useAction();
  const { id, address } = server;
  const listDirectory = React.useCallback(
    async (path?: string, signal?: AbortSignal) => {
      const value = await directory(id, { action: 'directory', path }, signal);
      if (value === null) {
        if (!signal?.aborted) setManual(true);
        throw new Error(text.path);
      }
      return value;
    },
    [id],
  );
  const createDirectory = React.useCallback(
    (path: string, name: string) => directory(id, { action: 'mkdir', path, name }),
    [id],
  );
  async function add(path: string) {
    const workspace = await run<RemoteReply['workspace']>({
      action: 'remote',
      id,
      command: { action: 'workspace', path },
    });
    if (!workspace) return;
    flow.onCancel();
    navigation.refresh();
    navigation.open({
      id,
      address: address.replace(/:22$/, ''),
      workspaceId: workspace.id,
      workspace: workspaceTitle(workspace.title),
      title: text.newSession,
    });
  }
  if (manual || error)
    return (
      <Modal
        open
        title={text.addWorkspace}
        closeLabel={text.close}
        onClose={() => {
          if (!pending) flow.onCancel();
        }}
        backdropBlur={false}
        footer={
          <>
            <Button variant="outline" disabled={pending} onClick={flow.onCancel}>
              {text.cancel}
            </Button>
            <Button form={formId} variant="primary" disabled={pending || !path.trim()} type="submit">
              {text.addWorkspace}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="dsh-multi-server connect"
          onSubmit={(e) => {
            e.preventDefault();
            void add(path);
          }}
        >
          <label>
            {address}
            <Input
              autoFocus
              aria-label={text.path}
              placeholder={text.path}
              value={path}
              onChange={(e) => setPath(e.currentTarget.value)}
            />
          </label>
          <Notice error={error} />
        </form>
      </Modal>
    );
  return flow.renderFactorySlot('directory.browser.dialog', {
    open: true,
    busy: pending,
    listDirectory,
    createDirectory,
    onOpen: (path: string) => {
      setPath(path);
      void add(path);
    },
    onClose: flow.onCancel,
  });
}

export function installWorkspacePicker(ctx: ClientContext, navigation: Navigation) {
  wrapSlot<Flow>(ctx, 'sidebar.workspaces.directoryFlow', (Local) => {
    function Choose(flow: Flow) {
      const [servers] = React.useState(() => Array.from(navigation.servers.values()));
      const [selected, setSelected] = React.useState<Server | 'local'>();
      const anchor = React.useRef(
        document.querySelector<HTMLElement>('[data-sidebar-workspace-header] button[aria-keyshortcuts$="O" i]') ??
          Array.from(document.querySelectorAll<HTMLElement>('[data-sidebar-workspace-header] button')).at(-1) ??
          null,
      );
      if (!servers.length || selected === 'local') return <Local {...flow} />;
      if (selected) return <RemoteDirectory server={selected} navigation={navigation} flow={flow} />;
      const items = [
        { id: 'local', label: text.local, icon: <IconFolderOpenOutlineRegular size={16} /> },
        ...servers.map(({ id, address }) => ({
          id,
          label: address.replace(/:22$/, ''),
          icon: <IconGlobeOutlineRegular size={16} />,
        })),
      ];
      return (
        <Menu
          open
          anchor={null}
          anchorRef={anchor}
          portal
          align="end"
          items={items}
          onSelect={(id) => setSelected(id === 'local' ? 'local' : servers.find((s) => s.id === id))}
          onClose={flow.onCancel}
        />
      );
    }
    return function DirectoryFlow(props) {
      return props.open ? <Choose {...props} /> : <Local {...props} />;
    };
  });
}
