// DSH scopes its CSS modules per build. Use the classes loaded by the host.
export function workspaceStyles(file: 'WorkspaceBrowser' | 'Rows') {
  const selector = `style[data-plugin="@deepseek-ai/dsh-client-ui-workspace"][data-path$="/${file}.module.css"]`;
  const css = document.querySelector(selector)?.textContent ?? '';
  return Object.fromEntries(Array.from(css.matchAll(/\.([\w-]+_([a-zA-Z]\w*))/g), ([, name, key]) => [key, name]));
}
