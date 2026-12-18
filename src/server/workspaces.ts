import { posix } from 'node:path';

import { ungroupedId, type RemoteReply, type WorkspaceChange, type WorkspaceSummary } from '../shared';
import type { Sessions, SessionSummary } from './context';
import { check, ServerError } from './errors';

type Operation = WorkspaceChange | { action: 'list' };

export function topLevel(item: SessionSummary) {
  return !item.parentSessionId && item.origin !== 'side' && item.origin !== 'subagent';
}

// The session list is independent of the workspace registry. A missing membership alone
// does not establish that a session exists or is visible to this DSH user.
export async function checkSession(
  { sessionController, workspaceRegistry }: Sessions,
  workspaceId: string,
  sessionId: string,
  signal: AbortSignal,
) {
  if (workspaceId === ungroupedId) {
    const { items } = await sessionController.list({}, signal);
    check(
      items.some((item) => item.sessionId === sessionId && topLevel(item)),
      'missing',
    );
    check(!workspaceRegistry.list().some((item) => item.sessionIds.includes(sessionId)), 'missing');
  } else {
    check(
      workspaceRegistry.list().some((item) => item.id === workspaceId && item.sessionIds.includes(sessionId)),
      'missing',
    );
  }
  check(!workspaceRegistry.archivedSessionIds.includes(sessionId), 'missing');
}

const unsafeText = /[\0-\x1f\x7f\u2028-\u202e\u2066-\u2069]/;

export function validWorkspaceId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    value.length <= 256 &&
    !value.includes('/') &&
    !unsafeText.test(value)
  );
}

// Validate the same operation before approval and again on the receiving host.
export function workspaceOperation(input: unknown): Operation {
  check(input && typeof input === 'object');
  const { action, path, workspace, title, before } = input as Record<string, unknown>;
  const only = (...fields: string[]) => Object.keys(input).every((key) => key === 'action' || fields.includes(key));
  if (action === 'list') {
    check(only());
    return { action };
  }
  if (action === 'create') {
    check(only('path') && typeof path === 'string' && path.startsWith('/') && !unsafeText.test(path));
    const normalized = posix.normalize(path).replace(/\/$/, '');
    check(normalized && normalized.length <= 4096);
    return { action, path: normalized };
  }
  check(validWorkspaceId(workspace));
  if (action === 'rename') {
    check(only('workspace', 'title') && typeof title === 'string' && title.trim() && !unsafeText.test(title));
    return { action, workspace, title: title.trim() };
  }
  if (action === 'move') {
    check(only('workspace', 'before') && (before === undefined || validWorkspaceId(before)));
    return { action, workspace, before };
  }
  check(only('workspace') && (action === 'archive_all_sessions' || action === 'remove'));
  return { action, workspace };
}

type Target = WorkspaceChange | { action: 'dispatch'; workspace: string };

export function workspacePrompt(address: string, request: Target, items: WorkspaceSummary[]) {
  if (request.action === 'create') {
    return {
      en: `Create a workspace at ${request.path} on ${address}? DSH may also create the directory.`,
      zh: `在 ${address} 上为 ${request.path} 创建工作区？如果目录不存在，DSH 会尝试一并创建。`,
    };
  }
  function label(id: string) {
    const row = items.find((item) => item.id === id);
    check(row, 'missing');
    const clean = (s: string) => s.replace(/[\s\u202a-\u202e\u2066-\u2069]+/g, ' ');
    const title = clean(row.title);
    const path = clean(row.path);
    return {
      en: `“${title === 'default-workspace' ? 'Default workspace' : title}” (${path})`,
      zh: `“${title === 'default-workspace' ? '默认工作区' : title}”（${path}）`,
    };
  }
  const target = label(request.workspace);
  switch (request.action) {
    case 'dispatch':
      return {
        en: `Start a session and send this task to ${target.en} on ${address}?`,
        zh: `在 ${address} 的工作区${target.zh}中新建会话并发送任务？`,
      };
    case 'rename':
      return {
        en: `Rename ${target.en} on ${address} to “${request.title}”? The directory name will stay the same.`,
        zh: `将 ${address} 上的工作区${target.zh}重命名为“${request.title}”？目录名保持不变。`,
      };
    case 'move': {
      const anchor = request.before ? label(request.before) : undefined;
      return {
        en: `Move ${target.en} on ${address} ${anchor ? 'before ' + anchor.en : 'to the end of the list'}?`,
        zh: `将 ${address} 上的工作区${target.zh}移到${anchor ? anchor.zh + '前面' : '列表末尾'}？`,
      };
    }
    case 'archive_all_sessions':
      return {
        en: `Archive all sessions in ${target.en} on ${address}? If any work is running, no sessions will be archived.`,
        zh: `归档 ${address} 上工作区${target.zh}的全部会话？如果仍有任务在运行，本次不会归档任何会话。`,
      };
    case 'remove':
      return {
        en: `Remove ${target.en} from the workspace list on ${address}? The directory and sessions will be kept.`,
        zh: `从 ${address} 的工作区列表中移除${target.zh}？目录和会话记录都会保留。`,
      };
  }
}

export async function changeWorkspace(host: Sessions, input: WorkspaceChange): Promise<RemoteReply['workspaceChange']> {
  const change = workspaceOperation(input);
  check(change.action !== 'list');
  const controller = host.workspaceController;
  try {
    if (change.action === 'create') {
      const { path } = change;
      if (host.directoryPicker.capability().kind === 'browse') {
        try {
          await host.directoryPickerController.createDirectory(posix.dirname(path), posix.basename(path));
        } catch (error) {
          if (hostErrorCode(error) !== 'directory-picker/exists') throw error;
        }
      }
      const { workspace, created } = await controller.create({ path });
      return { id: workspace.workspaceId, title: workspace.title, path: workspace.path, created };
    }
    const workspaceId = change.workspace;
    switch (change.action) {
      case 'rename': {
        const { workspace } = await controller.rename({ workspaceId, title: change.title });
        return { id: workspace.workspaceId, title: workspace.title, path: workspace.path };
      }
      case 'move':
        return await controller.insertBefore({ workspaceId, beforeWorkspaceId: change.before });
      case 'archive_all_sessions': {
        const result = await controller.archiveAllSessions({ workspaceId });
        return { archived: result.newlyArchivedSessionIds.length };
      }
      case 'remove': {
        const { deleted } = await controller.delete({ workspaceId });
        return { removed: deleted };
      }
    }
  } catch (error) {
    const code = hostErrorCode(error);
    if (code === 'workspace/name-conflict') throw new ServerError('conflict');
    if (code === 'workspace/sessions-active') {
      const sessions = (error as { details?: { sessions?: unknown } }).details?.sessions;
      if (Array.isArray(sessions) && sessions.length) return { error: 'busy', active: sessions.length };
      throw new ServerError('busy');
    }
    if (code === 'workspace/not-found') throw new ServerError('missing');
    if (code === 'workspace/invalid-path') throw new ServerError('invalid');
    throw error;
  }
}

function hostErrorCode(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error) return error.code;
}
