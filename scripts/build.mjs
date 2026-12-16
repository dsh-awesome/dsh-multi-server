import { copyFile, readFile } from 'node:fs/promises';
import { build } from 'esbuild';

const { name } = JSON.parse(await readFile('package.json', 'utf8'));
const styles = ['layout', 'sidebar', 'conversation'];
const css = (await Promise.all(styles.map((file) => readFile(`src/client/styles/${file}.css`, 'utf8')))).join('\n');

await build({
  entryPoints: ['src/server/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['cpu-features', '*.node'],
  // ws and ssh2 use CommonJS globals.
  banner: {
    js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);const __dirname = import.meta.dirname;",
  },
});

for (const dependency of ['ws', 'ssh2', 'asn1', 'safer-buffer', 'bcrypt-pbkdf', 'tweetnacl']) {
  await copyFile(`node_modules/${dependency}/LICENSE`, `dist/${dependency}-LICENSE.txt`);
}

await build({
  entryPoints: ['src/client/index.tsx'],
  outfile: 'dist/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  external: ['react', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives/client'],
  banner: {
    js: `window.__ModuleLoader__.load({
      id: ${JSON.stringify(name)},
      meta: () => ({ stylesheets: { 'layout.css': { text: () => ${JSON.stringify(css)} } } }),
      factory(require) {
        const module = { exports: {} };`,
  },
  footer: { js: 'return module.exports; } });' },
});
