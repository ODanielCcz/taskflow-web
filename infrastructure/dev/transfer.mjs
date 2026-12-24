import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../../', import.meta.url);

// The operator runs psql over each container's own socket. The applications never need
// credentials for the other database. Never interpolate row data into an SQL statement.
export function databaseCommands(composeArgs, env) {
  function psql(service) {
    const db = service === 'db' ? 'taskflow' : 'notifications';
    return [
      'compose',
      ...composeArgs,
      'exec',
      '-T',
      service,
      'psql',
      '-XqAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      db,
      '-d',
      db,
    ];
  }
  function query(service, statement) {
    return execFileSync('docker', psql(service), {
      cwd: root,
      input: "SET TIME ZONE 'UTC';\n" + statement + '\n',
      env,
      stdio: ['pipe', 'pipe', 'inherit'],
      encoding: 'utf8',
    }).trimEnd();
  }

  // A pipe bounds memory even for a large inbox. Only fixed table names cross this boundary.
  async function copy(table) {
    if (!['inbox', 'delivery'].includes(table)) throw new Error('Tabla de traslado desconocida.');
    const source = spawn(
      'docker',
      [...psql('db'), '-c', 'COPY public.notification_' + table + ' TO STDOUT (FORMAT BINARY)'],
      { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const dest = spawn(
      'docker',
      [
        ...psql('notifications-db'),
        '-c',
        'COPY taskflow_transfer.' + table + ' FROM STDIN (FORMAT BINARY)',
      ],
      { cwd: root, env, stdio: ['pipe', 'ignore', 'inherit'] },
    );
    try {
      const [[from], [to]] = await Promise.all([
        once(source, 'close'),
        once(dest, 'close'),
        pipeline(source.stdout, dest.stdin),
      ]);
      if (from !== 0 || to !== 0) throw new Error('No se pudo copiar ' + table);
    } finally {
      if (source.exitCode === null) source.kill();
      if (dest.exitCode === null) dest.kill();
    }
  }

  return { query, copy };
}

function inspect(sql, service) {
  const query = (statement) => sql(service, statement);
  const [migrated, paired, empty] = query(`
    SELECT to_regclass('public.flyway_schema_history') IS NOT NULL,
           to_regclass('taskflow_transfer.pair') IS NOT NULL,
           NOT EXISTS (SELECT FROM pg_tables WHERE schemaname='public');`).split('|');
  if (migrated !== 't' && empty !== 't')
    throw new Error('Base sin historial de Flyway en ' + service);
  const version =
    migrated === 't'
      ? Number(
          query(
            'SELECT COALESCE(max(version::integer),0) FROM flyway_schema_history WHERE success;',
          ),
        )
      : 0;
  const [id, ready, fingerprint] =
    paired === 't'
      ? query('SELECT id,ready,fingerprint FROM taskflow_transfer.pair;').split('|')
      : [];
  if (paired === 't' && !/^[0-9a-f-]{36}$/.test(id)) throw new Error('Identidad de base dañada.');
  return { query, id, version, ready: ready === 't', fingerprint: fingerprint || '' };
}

const metadata = `
  CREATE SCHEMA taskflow_transfer;
  CREATE TABLE taskflow_transfer.pair(
    id uuid PRIMARY KEY, ready boolean NOT NULL DEFAULT false, fingerprint text
  );`;

// Same ordered columns on both PostgreSQL 17 servers. A count plus an order-independent
// checksum detects a truncated COPY or a new write before Flyway retires the old worker.
function snapshot(inbox, delivery) {
  return `
    CREATE VIEW taskflow_transfer.snapshot AS
      SELECT concat_ws('/',
        (SELECT count(*) FROM ${inbox}),
        (SELECT bit_xor(hashtextextended(i::text, 0)) FROM ${inbox} i),
        (SELECT count(*) FROM ${delivery}),
        (SELECT bit_xor(hashtextextended(d::text, 0)) FROM ${delivery} d)
      ) AS fingerprint;`;
}

const staging = `
  CREATE TABLE taskflow_transfer.inbox(event_id uuid PRIMARY KEY, received_at timestamptz NOT NULL);
  CREATE TABLE taskflow_transfer.delivery(
    reminder_id uuid PRIMARY KEY, task_id uuid NOT NULL, due_at timestamptz NOT NULL,
    next_attempt_at timestamptz NOT NULL, state text NOT NULL, attempts smallint NOT NULL,
    token uuid, lease_until timestamptz, updated_at timestamptz NOT NULL
  );
  ${snapshot('taskflow_transfer.inbox', 'taskflow_transfer.delivery')}`;

function verifySnapshot(db, expected) {
  if (
    db.query("SELECT to_regclass('taskflow_transfer.snapshot') IS NOT NULL;") !== 't' ||
    db.query('SELECT fingerprint FROM taskflow_transfer.snapshot;') !== expected
  )
    throw new Error('La copia de V12 difiere del origen. Mantén los servicios detenidos.');
}

function ensureIdle(db) {
  const connected = db.query(`SELECT count(*) FROM pg_stat_activity
    WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend';`);
  if (connected !== '0')
    throw new Error(
      'Detén las API anteriores y desconecta los clientes de V12 antes del traslado.',
    );
}

async function populate(destination, copy, expected) {
  ensureIdle(destination);
  // Only the private, unconfirmed staging area can be replaced after an interrupted COPY.
  destination.query('TRUNCATE taskflow_transfer.inbox, taskflow_transfer.delivery;');
  await copy('inbox');
  await copy('delivery');
  verifySnapshot(destination, expected);
  destination.query(
    'UPDATE taskflow_transfer.pair SET fingerprint=(SELECT fingerprint FROM taskflow_transfer.snapshot);',
  );
}

export async function transferNotifications({ query, copy }) {
  let source = inspect(query, 'db');
  let destination = inspect(query, 'notifications-db');
  const legacy = source.version === 12 || source.version === 13;
  if (
    (destination.id && destination.id !== source.id) ||
    (!destination.id && (source.ready || destination.version > 0 || source.version > 13))
  ) {
    throw new Error(
      'El par de bases no coincide. Revisa el proyecto, los volúmenes y las copias de seguridad.',
    );
  }
  if (legacy) ensureIdle(source);

  // On a cold upgrade, the source freezes a checksum before the first byte is copied.
  // The same pair can resume after any completed transaction, without importing twice.
  if (!source.id) {
    source.query(`BEGIN;
      ${metadata}
      ${legacy ? snapshot('public.notification_inbox', 'public.notification_delivery') : ''}
      INSERT INTO taskflow_transfer.pair(id, fingerprint) VALUES (
        '${randomUUID()}', ${legacy ? '(SELECT fingerprint FROM taskflow_transfer.snapshot)' : 'NULL'}
      );
      COMMIT;`);
    source = inspect(query, 'db');
  }
  if (legacy && source.fingerprint) verifySnapshot(source, source.fingerprint);
  if (!destination.id) {
    destination.query(`BEGIN;
      ${metadata}
      ${source.fingerprint ? staging : ''}
      INSERT INTO taskflow_transfer.pair(id) VALUES ('${source.id}');
      COMMIT;`);
    destination = inspect(query, 'notifications-db');
  }
  if (legacy && source.fingerprint && !destination.ready && !destination.fingerprint) {
    await populate(destination, copy, source.fingerprint);
    destination = inspect(query, 'notifications-db');
  }
  if (source.fingerprint !== destination.fingerprint)
    throw new Error('Las huellas de las dos bases no coinciden.');
  if (destination.version < 2 && source.fingerprint)
    verifySnapshot(destination, source.fingerprint);
  if (source.ready && destination.ready) return;
  if (legacy && source.fingerprint) verifySnapshot(source, source.fingerprint);
  if (!source.ready) source.query('UPDATE taskflow_transfer.pair SET ready=true;');
  // Notifications can only consume the snapshot after both copies have been validated.
  if (!destination.ready) destination.query('UPDATE taskflow_transfer.pair SET ready=true;');
  if (legacy)
    console.log(
      'Traslado de V12 verificado. Flyway importará el estado antes de activar los trabajadores.',
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , mode, file] = process.argv;
  if (mode !== '--stack' || !file)
    throw new Error('Usa node infrastructure/dev/transfer.mjs --stack <archivo.env>');
  const args = ['--env-file', resolve(file), '-f', 'compose.stack.yaml'];
  await transferNotifications(databaseCommands(args, process.env));
}
