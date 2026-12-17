import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { setup } from './host.mjs';

test('saved servers collect history with no UI and share it across readers', async (t) => {
  const first = await setup(t);
  const { local, sample } = first;
  const second = await setup(t, local);
  const { id } = await first.connect();
  const other = await second.connect();
  await t.waitFor(() => assert.equal(sample.requests, 1));
  await t.waitFor(() => assert.equal(second.sample.requests, 1));

  // Restoring the profile must start both samplers before any list or inspect request.
  await local.restart();
  await t.waitFor(() => assert.equal(Math.min(sample.requests, second.sample.requests), 3), { timeout: 5000 });
  const detail = () => local.call('inspect', { id, history: true });
  const [row, a, b] = await Promise.all([local.call('inspect', { id }), detail(), detail()]);
  assert.equal(sample.requests, 3);
  assert.deepEqual(a, b);
  assert.deepEqual(a.resources, row.resources);
  assert.ok(!('history' in row));
  assert.deepEqual(
    a.history.map(({ time, ...values }) => values),
    [
      { cpu: 25, memory: 75, download: 1000, upload: 200 },
      { cpu: 40, memory: 75, download: 2000, upload: 300 },
    ],
  );
  assert.ok(a.history[1].time > a.history[0].time);
  assert.equal((await local.call('inspect', { id: other.id, history: true })).history.length, 2);

  await local.call('remove', { id });
  local.close();
  await t.waitFor(() => assert.equal(first.clients.size + second.clients.size, 0));
  await delay(2100);
  assert.equal(sample.requests, 3);
  assert.equal(second.sample.requests, 3);
});

test('unavailable servers back off, allow manual retry and expire stale history', async (t) => {
  const { local, connect, sample } = await setup(t);
  const { id } = await connect();
  const inspect = (options) => local.call('inspect', { id, history: true, ...options });
  const first = await inspect();
  assert.equal(first.history.length, 1);
  const later = Date.now() + 301_000;
  t.mock.method(Date, 'now', () => later);
  sample.offline = true;
  assert.equal((await inspect()).error, 'operation');
  sample.offline = false;
  assert.equal((await inspect()).error, 'operation');
  assert.equal(sample.requests, 2);
  const recovered = await inspect({ retry: true });
  assert.equal(sample.requests, 3);
  assert.deepEqual(
    recovered.history.map((row) => row.time),
    [later],
  );
});
