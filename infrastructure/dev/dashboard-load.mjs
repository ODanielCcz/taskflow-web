import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isolatedLab } from './integration.mjs';
import { upgradeDashboard } from './dashboard-upgrade.mjs';

const rows = Number(process.argv[2] ?? 100000);
const baseline = process.argv[3] === '--baseline';
const upgrade = process.argv[3] === '--upgrade';
if (
  ![100000, 1000000].includes(rows) ||
  (process.argv[3] && !baseline && !upgrade) ||
  process.argv[4]
)
  throw new Error('Usa 100000 o 1000000 con una opción como máximo, --upgrade o --baseline.');

const size = 30;
const deep = Math.floor(rows / 5 / size);
const day = '2030-05-01';
const fixture = readFileSync(new URL('dashboard-fixture.sql', import.meta.url), 'utf8');

// Independent of the SQL plan. Count only the actor's own tasks and the two granted folders.
// Keep a bounded number of IDs, even at one million rows.
function reference(actor) {
  const first = [],
    priority = [],
    rare = [],
    upcoming = [],
    distant = [];
  const month = {};
  let total = 0,
    trash = 0,
    hits = 0;
  for (let n = 0; n < rows; n++) {
    const k = Math.floor(n / 4);
    const own = n % 4 === actor;
    const folder = k % 6;
    if (!own && (folder > 1 || (n + 1 + folder) % 4 !== actor)) continue;
    if (k % 29 === 0) {
      trash++;
      continue;
    }

    const date = k % 13 === 0 ? null : (k % 61) - 30;
    if (date !== null && date >= 0) month[date + 1] = (month[date + 1] ?? 0) + 1;

    function take(list) {
      if (list.length <= size) list.push([n, own || folder === 0]);
    }
    take(first);
    if (total >= deep * size) take(distant);
    if (k % 7 === 0) take(priority);
    if (k % 997 === 0) {
      take(rare);
      hits++;
    }
    // There are more than 30 pending tasks on the very next day in both fixtures.
    if (date === 1 && k % 5 !== 0) take(upcoming);
    total++;
  }
  return { first, priority, rare, upcoming, distant, month, total, trash, hits };
}

function page(result, expected) {
  assert.equal(result.hasMore, expected.length > size);
  if (!baseline && result.hasMore) assert.ok(result.nextCursor);
  const pairs = result.items.map(({ id, editable }) => [
    Number.parseInt(id.replaceAll('-', ''), 16),
    editable,
  ]);
  assert.deepEqual(pairs, expected.slice(0, size));
}

async function scenarios({ call }, actor) {
  const { first, priority, rare, upcoming, distant, month, total, trash, hits } = reference(actor);
  const path = 'tasks/page?size=' + size;
  const previous = await call(path + '&page=' + (deep - 1));
  const offset = path + '&page=' + deep;
  page(await call(offset), distant);
  if (baseline) assert.equal(previous.nextCursor, undefined);
  else assert.ok(previous.nextCursor);
  const continuation = baseline
    ? offset
    : path + '&cursor=' + encodeURIComponent(previous.nextCursor);
  return {
    first: [path, (data) => page(data, first)],
    priority: [path + '&priority=HIGH', (data) => page(data, priority)],
    upcoming: [path + '&status=PENDING&after=' + day, (data) => page(data, upcoming)],
    common: [path + '&q=informe', (data) => page(data, first)],
    rare: [path + '&q=Zafiro', (data) => page(data, rare)],
    counters: [
      'tasks/counters?day=' + day,
      (data) => {
        assert.equal(data.total, total);
        assert.equal(data.trash, trash);
      },
    ],
    month: [
      'tasks/month?day=' + day,
      (data) => {
        const counts = Object.fromEntries(
          Object.entries(data).map(([date, count]) => {
            assert.ok(date.startsWith('2030-05-'));
            return [Number(date.slice(-2)), count];
          }),
        );
        assert.deepEqual(counts, month);
      },
    ],
    deep: [continuation, (data) => page(data, distant)],
    offset: [offset, (data) => page(data, distant)],
    short: [path + '&q=x', (data) => page(data, [])],
    commonCount: [
      'tasks/counters?day=' + day + '&q=informe',
      (data) => assert.equal(data.total, total),
    ],
    rareCount: [
      'tasks/counters?day=' + day + '&q=Zafiro',
      (data) => assert.equal(data.total, hits),
    ],
    legacy: [
      'tasks?size=' + size,
      (items) =>
        assert.deepEqual(
          items.map(({ id }) => Number.parseInt(id.replaceAll('-', ''), 16)),
          first.slice(0, size).map(([n]) => n),
        ),
    ],
  };
}

function distribution(samples) {
  const sorted = samples.toSorted((a, b) => a - b);
  const at = (q) => Number(sorted[Math.ceil(q * sorted.length) - 1].toFixed(2));
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}

async function measure(users, routes, concurrency, rounds) {
  const values = Object.fromEntries(routes.map((name) => [name, []]));
  async function worker(index) {
    const { call, cases } = users[index % users.length];
    for (let i = 0; i < rounds * routes.length; i++) {
      const name = routes[(index + i) % routes.length];
      const [path, check] = cases[name];
      const start = performance.now();
      const result = await call(path);
      values[name].push(performance.now() - start);
      check(result);
    }
  }
  const start = performance.now();
  await Promise.all(Array.from({ length: concurrency }, (_, index) => worker(index)));
  const count = concurrency * rounds * routes.length;
  const rps = Number(((count * 1000) / (performance.now() - start)).toFixed(2));
  const timings = Object.fromEntries(routes.map((name) => [name, distribution(values[name])]));
  return { concurrency, count, rps, timings };
}

async function writes(users) {
  await Promise.all(users.map(({ call }) => call('tasks', 201, 'POST', { title: 'Preparación' })));
  const samples = [];
  await Promise.all(
    users.map(async ({ call }, actor) => {
      for (let i = 0; i < 10; i++) {
        const start = performance.now();
        const { id } = await call('tasks', 201, 'POST', {
          title: 'Alta privada ' + actor + ' ' + i,
        });
        samples.push(performance.now() - start);
        assert.ok(id);
      }
    }),
  );
  for (const [actor, { call }] of users.entries()) {
    const { items } = await call('tasks/page?q=Alta%20privada');
    assert.equal(items.length, 10);
    assert.ok(items.every(({ title }) => title.startsWith('Alta privada ' + actor + ' ')));
  }
  return distribution(samples);
}

await isolatedLab(async (lab) => {
  const { stack, start } = lab;
  await start(
    'api',
    upgrade ? { SPRING_FLYWAY_TARGET: '16', TASKFLOW_EVENTS_ENABLED: 'false' } : {},
  );
  if (upgrade || baseline)
    assert.equal(
      stack.sql('SELECT max(version::int) FROM flyway_schema_history WHERE success;'),
      '16',
    );
  process.env.TASKFLOW_TEST_PORT = stack.apiPort;
  const { account } = await import('../../frontend/taskflow-web/checks/local-accounts.mjs');
  // The lab disposes the entire database, including accounts, in its finally block.
  const users = await Promise.all([0, 1, 2, 3].map((i) => account({ after() {} }, 'Carga ' + i)));
  assert.equal(stack.sql('SELECT count(*) FROM users;'), '4');
  console.log('Preparando', rows, 'tareas y ocho permisos en una base desechable.');
  const startSeed = performance.now();
  stack.sql('\\set rows ' + rows + '\n' + fixture);
  const seedSeconds = Number(((performance.now() - startSeed) / 1000).toFixed(2));
  assert.equal(Number(stack.sql('SELECT count(*) FROM tasks;')), rows);
  const migration = upgrade ? await upgradeDashboard(lab) : undefined;
  for (const [i, user] of users.entries()) user.cases = await scenarios(user, i);

  const extra = ['short', 'commonCount', 'rareCount', 'legacy'];
  const routes = Object.keys(users[0].cases).filter(
    (key) => key !== 'offset' && !extra.includes(key),
  );
  await measure(users, routes, 4, 1);
  console.log('Calentamiento verificado. Midiendo lecturas con 4 y 12 clientes.');
  const normal = await measure(users, routes, 4, 8);
  const burst = await measure(users, routes, 12, 3);
  const control = await measure(users, ['offset'], 4, 5);
  const cursor = baseline ? undefined : await measure(users, ['deep'], 4, 5);
  await measure(users, extra, 4, 1);
  const filtered = await measure(users, extra, 4, 6);
  const create = await writes(users);
  const indexes = JSON.parse(
    stack.sql(`
    SELECT json_object_agg(indexrelname, json_build_object(
      'bytes', pg_relation_size(indexrelid), 'scans', idx_scan))
    FROM pg_stat_user_indexes WHERE relname='tasks';`),
  );
  const report = {
    rows,
    baseline,
    users: users.length,
    skip: deep * size,
    seedSeconds,
    migration,
    normal,
    burst,
    control,
    cursor,
    filtered,
    create,
    indexes,
  };
  console.log('Resultados en milisegundos por operación. Las respuestas se verificaron una a una.');
  console.table(normal.timings);
  console.table(burst.timings);
  console.table(filtered.timings);
  console.table({ offset: control.timings.offset, cursor: cursor?.timings.deep, create });
  console.log('TASKFLOW_DASHBOARD ' + JSON.stringify(report));
});
