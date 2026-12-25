import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { initializeDatabases, readSchema, sameSchema, validSchema } from './release/schema.mjs';

const pairId = '637023cc-49ff-4858-b142-ec9f3e3ae331';
const hash = (rows) => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

function fixture() {
  const server = (database, scripts) => ({
    state: { database, primary: true, empty: false, paired: true, migrated: true },
    metadata: {
      ready: true,
      pairId,
      fingerprint: null,
      history: scripts.map((name, i) => [
        i + 1,
        String(i + 1),
        'SQL',
        'V' + (i + 1) + '__' + name + '.sql',
        name.replaceAll('_', ' '),
        i ? 0 : -123,
        true,
      ]),
    },
  });
  const api = server('taskflow', ['create_tasks', 'create_users']);
  const worker = server('notifications', ['notification_store']);
  const calls = [];
  const query = (service, sql) => {
    calls.push({ service, sql });
    const value = { db: api, 'notifications-db': worker }[service];
    if (sql.includes('pg_tables')) return JSON.stringify(value.state) + '\n';
    return JSON.stringify(value.metadata) + '\n';
  };
  return { api, worker, query, calls };
}

function empty(server) {
  Object.assign(server.state, { paired: false, migrated: false, empty: true });
}

test('dos bases vacías son el único caso inicial sin historial', () => {
  const { api, worker, query, calls } = fixture();
  empty(api);
  assert.throws(() => readSchema(query));
  empty(worker);
  calls.length = 0;
  assert.equal(readSchema(query), null);
  assert.deepEqual(
    calls.map(({ service }) => service),
    ['db', 'notifications-db'],
  );
  assert.ok(calls.every(({ sql }) => sql.includes('pg_namespace') && sql.includes('pg_class')));
  worker.state.empty = false;
  assert.throws(() => readSchema(query));
});

test('firma la misma pareja con metadatos ordenados y sin campos de ejecución', () => {
  const { api, worker, query, calls } = fixture();
  const schema = readSchema(query);
  assert.deepEqual(schema, {
    pairId,
    api: hash(api.metadata.history),
    notifications: hash(worker.metadata.history),
  });
  assert.ok(validSchema(schema));
  assert.ok(sameSchema(schema, JSON.parse(JSON.stringify(schema))));
  assert.equal(calls.length, 4);
  for (const { sql } of calls) {
    assert.match(sql, /^\s*SELECT\b/i);
    assert.doesNotMatch(sql, /installed_by|installed_on|execution_time|SELECT\s+\*/i);
    if (!sql.includes('pg_tables')) {
      assert.match(sql, /ORDER BY installed_rank/i);
      assert.match(
        sql,
        /installed_rank,\s*version,\s*type,\s*script,\s*description,\s*checksum,\s*success/,
      );
    }
  }
  api.metadata.fingerprint = worker.metadata.fingerprint = 'a'.repeat(64);
  assert.deepEqual(readSchema(query), schema);
});

test('detecta cambios de nombre, descripción, checksum o migración aunque la otra base sea idéntica', () => {
  for (const change of [
    (f) => {
      f.api.metadata.history[0][3] = 'V1__other.sql';
    },
    (f) => {
      f.worker.metadata.history[0][4] = 'other';
    },
    (f) => {
      f.api.metadata.history[0][5]++;
    },
    (f) => {
      f.worker.metadata.history.push([2, '2', 'SQL', 'V2__upgrade.sql', 'upgrade', 1, true]);
    },
  ]) {
    const f = fixture();
    const before = readSchema(f.query);
    change(f);
    const after = readSchema(f.query);
    assert.ok(!sameSchema(before, after));
    assert.notEqual(before.api === after.api, before.notifications === after.notifications);
  }
});

test('rechaza traslados parciales o discrepantes y migraciones fallidas, incompletas o desordenadas', () => {
  for (const change of [
    (f) => {
      f.api.state.database = 'notifications';
    },
    (f) => {
      f.worker.state.primary = false;
    },
    (f) => {
      f.api.state.paired = false;
    },
    (f) => {
      f.worker.state.migrated = false;
    },
    (f) => {
      f.api.metadata.ready = false;
    },
    (f) => {
      f.worker.metadata.pairId = '737023cc-49ff-4858-b142-ec9f3e3ae331';
    },
    (f) => {
      f.worker.metadata.pairId = f.api.metadata.pairId = 'unknown';
    },
    (f) => {
      f.worker.metadata.fingerprint = 'f'.repeat(64);
    },
    (f) => {
      f.api.metadata.fingerprint = f.worker.metadata.fingerprint = '';
    },
    (f) => {
      f.api.metadata.history = [];
    },
    (f) => {
      f.worker.metadata.history = null;
    },
    (f) => {
      f.api.metadata.history.reverse();
    },
    (f) => {
      f.api.metadata.history[1][0] = 1;
    },
    (f) => {
      f.api.metadata.history[1][1] = '1';
    },
    (f) => {
      f.api.metadata.history[1][2] = 'DELETE';
    },
    (f) => {
      f.api.metadata.history[0][3] = '';
    },
    (f) => {
      f.api.metadata.history[0][3] = 'V1__.sql';
    },
    (f) => {
      f.api.metadata.history[0][4] = null;
    },
    (f) => {
      f.api.metadata.history[1][5] = null;
    },
    (f) => {
      f.api.metadata.history[1][5] = 2147483648;
    },
    (f) => {
      f.api.metadata.history[0][6] = false;
    },
  ]) {
    const f = fixture();
    change(f);
    assert.throws(() => readSchema(f.query), undefined, change.toString());
  }
});

test('las excepciones y salidas inesperadas de psql no exponen SQL ni valores', () => {
  for (const query of [
    (_, sql) => {
      throw new Error('private-value ' + sql);
    },
    () => 'private-value',
    () => 'null',
    () => '{}\n{}',
  ]) {
    assert.throws(
      () => readSchema(query),
      (error) => {
        assert.doesNotMatch(error.message, /private-value|SELECT|pg_tables|JSON/i);
        return !error.cause;
      },
    );
  }
});

test('el recibo solo admite un UUID y dos SHA-256 canónicos sin campos extra', () => {
  const schema = readSchema(fixture().query);
  for (const bad of [
    null,
    undefined,
    false,
    {},
    [],
    Object.create(schema),
    { ...schema, extra: 'unsafe' },
    { ...schema, [Symbol('unknown')]: 'extra' },
    Object.defineProperty({ ...schema }, 'pairId', { enumerable: false }),
    Object.defineProperty({ ...schema }, 'api', {
      get() {
        throw new Error('unexpected getter');
      },
    }),
    { ...schema, pairId: pairId.toUpperCase() },
    { ...schema, pairId: [pairId] },
    { ...schema, api: [schema.api] },
    { ...schema, notifications: 'A'.repeat(64) },
    { ...schema, notifications: '0'.repeat(63) },
    { ...schema, api: '' },
  ]) {
    assert.equal(validSchema(bad), false);
    assert.equal(sameSchema(bad, bad), false);
    assert.equal(sameSchema(schema, bad), false);
    assert.equal(sameSchema(bad, schema), false);
  }
  assert.equal(
    sameSchema(schema, { ...schema, pairId: '737023cc-49ff-4858-b142-ec9f3e3ae331' }),
    false,
  );
});

test('solo un par vacío o un origen V12 íntegro y aislado inician el traslado', async () => {
  const f = fixture();
  let transferred = 0;
  const check = () =>
    initializeDatabases(f.query, async () => {
      transferred++;
    });
  await check();
  assert.equal(transferred, 0);
  f.worker.metadata.ready = false;
  await assert.rejects(check());
  empty(f.worker);
  await assert.rejects(check());
  f.api.state.paired = false;
  await assert.rejects(check());
  assert.equal(transferred, 0);
  f.api.metadata.history = Array.from({ length: 12 }, (_, i) => [
    i + 1,
    String(i + 1),
    'SQL',
    'V' + (i + 1) + '__migration.sql',
    'migration',
    i,
    true,
  ]);
  f.api.metadata.legacyTables = true;
  await check();
  assert.equal(transferred, 1);
  f.api.metadata.history[9][6] = false;
  await assert.rejects(check());
  assert.equal(transferred, 1);
  empty(f.api);
  await check();
  assert.equal(transferred, 2);
});
