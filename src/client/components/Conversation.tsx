import * as React from 'react';
import { Button, IconSendOutlineRegular, Input, isMobileDevice } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { messageLimit, type Conversation as Thread } from '../../shared';
import { useAction, useQuery } from '../hooks/use-request';
import { newRequestId } from '../lib/request';
import { text } from '../locale';
import { Notice } from './Notice';

interface Props {
  id: string;
  workspaceId: string;
  sessionId?: string;
  online: boolean;
  onSent: (sessionId: string) => void;
}

export function Conversation({ id, workspaceId, sessionId, online, onSent }: Props) {
  const [draft, setDraft] = React.useState('');
  const requestId = React.useRef('');
  const log = React.useRef<HTMLDivElement>(null);
  const { data, error, refresh } = useQuery<Thread>(
    online && sessionId ? { action: 'remote', id, command: { action: 'read', workspaceId, sessionId } } : null,
    2200,
  );
  const action = useAction();
  const running = data?.status === 'running' || data?.status === 'attention';
  const last = data?.messages.at(-1)?.text;

  React.useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [last, data?.messages.length]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim() || action.pending) return;
    requestId.current ||= newRequestId();
    const sent = await action.run<{ sessionId: string }>({
      action: 'remote',
      id,
      command: { action: 'send', workspaceId, sessionId, text: draft, requestId: requestId.current },
    });
    if (!sent) return;
    requestId.current = '';
    setDraft('');
    onSent(sent.sessionId);
    refresh();
  }

  async function cancel() {
    if (!sessionId) return;
    await action.run({ action: 'remote', id, command: { action: 'cancel', workspaceId, sessionId } });
    refresh();
  }

  if (!online) return null;

  return (
    <div className="conversation">
      {sessionId && !data && !error && <span className="muted">{text.loading}</span>}
      <div role="log" ref={log}>
        {data?.hasMore && <span className="muted">{text.recent}</span>}
        {data?.messages.map(({ role, text: body }, index) => (
          <article key={index}>
            <h3>{role === 'user' ? text.you : text.assistant}</h3>
            <p>{body}</p>
          </article>
        ))}
      </div>
      <Notice error={error || action.error} />
      {data?.status && data.status !== 'idle' && (
        <div className="row">
          <span className="muted grow" role="status">
            {text[data.status]}
          </span>
          {running && (
            <Button size="sm" variant="outline" disabled={action.pending} onClick={cancel}>
              {text.stop}
            </Button>
          )}
        </div>
      )}
      <form className="row" onSubmit={send}>
        <Input
          className="grow"
          autoFocus={!isMobileDevice()}
          aria-label={text.message}
          placeholder={text.message}
          maxLength={messageLimit}
          value={draft}
          disabled={action.pending}
          onChange={(e) => {
            requestId.current = '';
            setDraft(e.target.value);
          }}
        />
        <Button
          variant="primary"
          icon={<IconSendOutlineRegular size={16} />}
          type="submit"
          disabled={action.pending || !draft.trim()}
        >
          {text.send}
        </Button>
      </form>
    </div>
  );
}
