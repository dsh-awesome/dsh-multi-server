import type { Application, Plugin, PluginChange } from '../shared';
import type { ChangeResult, PluginManager } from './context';
import { check, ServerError } from './errors';

// Remote changes must not cut off remote access or sign-in.
const protectedNames = new Set([
  '@dsh-awesome/dsh-multi-server',
  '@dsh-awesome/dsh-sso-login',
  '@deepseek-ai/dsh-plugin-manager',
]);

export async function listPlugins(manager: PluginManager): Promise<Plugin[]> {
  const bundles = await manager.listBundles();
  // Return display fields only: installation sources, diagnostics and paths stay on the server.
  return bundles
    .filter((b) => b.installed || b.optional)
    .map((b) => {
      const locked = !!b.readOnlyReason || protectedNames.has(b.name);
      return {
        name: b.name,
        version: b.version,
        icon: b.meta?.icon,
        enabled: b.enabled,
        broken: !!b.error,
        locked,
        removable: !locked && b.removable,
        updatable: !locked && b.update === 'registry',
      };
    });
}

export async function changePlugin(manager: PluginManager, change: PluginChange): Promise<Application> {
  const { kind, name, version } = change;
  check(!protectedNames.has(name), 'protected');
  const item = (await listPlugins(manager)).find((b) => b.name === name);
  let result: ChangeResult;
  if (kind === 'install') {
    check(!item, 'pluginInstalled');
    result = await manager.installBundle(version ? name + '@' + version : name, { saveExact: true });
  } else {
    check(item && !item.locked, 'protected');
    if (kind === 'remove') {
      check(item.removable, 'protected');
      result = await manager.removeBundle(name);
    } else if (kind === 'update') {
      check(item.updatable && version, 'protected');
      result = (await manager.updateBundle(name, version)).result;
    } else {
      check(kind === 'disable' || !item.broken, 'plugin');
      result = await manager.setBundleEnabled(name, kind === 'enable');
    }
  }
  if (result.application === 'failed' || result.application === 'cancelled') {
    if (result.error?.code === 'incompatible-version') throw new ServerError('incompatible');
    if (result.packageResult?.kind === 'pnpm-missing') throw new ServerError('pnpm');
    throw new ServerError('plugin');
  }
  return result.application;
}
