import { isDeepStrictEqual } from 'node:util';

export class BackupError extends Error {}

export function check(condition, message) {
  if (!condition) throw new BackupError(message);
}

export const projectName = /^[a-z0-9][a-z0-9_-]*$/;
export const digest = /^[0-9a-f]{64}$/;
export const services = { taskflow: 'db', notifications: 'notifications-db' };
export const databases = Object.keys(services);

const shared = ['public.flyway_schema_history', 'taskflow_transfer.pair'];
const tables = {
  taskflow: [
    ...shared,
    'public.users',
    'public.tasks',
    'public.subtasks',
    'public.task_creations',
    'public.task_reminders',
    'public.task_event_outbox',
    'public.projects',
    'public.project_members',
    'public.project_invitations',
    'public.task_tags',
    'public.project_activity',
    'public.user_preferences',
    'public.account_codes',
    'public.auth_limits',
    'public.security_audit',
    'public.refresh_sessions',
    'public.refresh_history',
    'taskflow_v12.notification_inbox',
    'taskflow_v12.notification_delivery',
  ],
  notifications: [
    ...shared,
    'public.notification_inbox',
    'public.notification_delivery',
    'public.notification_receipt_outbox',
  ],
};

export function validCounts(name, counts, version) {
  const versions = name === 'taskflow' ? [16, 17, 18, 19] : [3, 4];
  return (
    versions.includes(version) &&
    counts &&
    Object.keys(counts).length === tables[name].length &&
    tables[name].every((key) => Number.isSafeInteger(counts[key]) && counts[key] >= 0) &&
    counts['taskflow_transfer.pair'] === 1 &&
    counts['public.flyway_schema_history'] >= version
  );
}

export function validPair({ pairId, fingerprint }) {
  return (
    typeof pairId === 'string' &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(pairId) &&
    (fingerprint === null || (typeof fingerprint === 'string' && digest.test(fingerprint)))
  );
}

// Restrict Docker output at the source. Full inspect/config would expose the service environment.
function containers(io, project) {
  const label = (name) => '{{.Label "com.docker.compose.' + name + '"}}';
  const format = [
    '{{.ID}}',
    label('project'),
    label('service'),
    '{{.State}}',
    label('oneoff'),
  ].join('|');
  const rows = io.text([
    'ps',
    '--all',
    '--no-trunc',
    '--filter',
    'label=com.docker.compose.project=' + project,
    '--format',
    format,
  ]);
  const required = ['db', 'notifications-db', 'broker'];
  const seen = new Set();
  const ids = {};
  for (const row of rows.split(/\r?\n/).filter(Boolean)) {
    const [id, owner, name, status, oneoff] = row.split('|');
    check(owner === project && digest.test(id), 'Identidad de contenedor incorrecta.');
    if (![...required, 'api', 'notifications', 'proxy'].includes(name)) continue;
    check(
      !seen.has(name) && oneoff?.toLowerCase() === 'false',
      'Servicio duplicado o temporal en ' + name,
    );
    seen.add(name);
    if (required.includes(name)) {
      check(status === 'running', 'Debe estar en marcha ' + name);
      ids[name] = id;
    } else {
      check(
        ['created', 'exited'].includes(status),
        'Detén api, notifications y proxy antes de continuar.',
      );
    }
  }
  check(new Set(Object.values(ids)).size === required.length, 'Faltan las dos bases o el broker.');
  return ids;
}

function json(io, args) {
  const raw = io.text(args);
  try {
    return JSON.parse(raw);
  } catch {
    throw new BackupError('Respuesta de diagnóstico incompleta. Revisa PostgreSQL y RabbitMQ.');
  }
}

function broker(io, id) {
  const list = (...args) =>
    json(io, ['exec', id, 'rabbitmqctl', '-q', ...args, '--formatter=json']);
  const vhosts = list('list_vhosts', 'name');
  check(
    Array.isArray(vhosts) && vhosts.length === 1 && vhosts[0].name === '/',
    'Se requiere el broker dedicado de TaskFlow con el vhost predeterminado.',
  );
  requireIdleBroker(list);
}

export function requireIdleBroker(list) {
  const clients = list('list_connections', 'state');
  check(Array.isArray(clients) && clients.length === 0, 'Cierra las conexiones AMQP.');
  const counters = ['messages', 'messages_ready', 'messages_unacknowledged', 'consumers'];
  const queues = list('list_queues', '-p', '/', 'name', 'type', 'state', ...counters);
  const expected = ['taskflow.notifications', 'taskflow.notifications.dead'];
  check(
    Array.isArray(queues) &&
      queues.length === 2 &&
      expected.every((name) =>
        queues.some(
          (q) =>
            q.name === name &&
            q.type === 'quorum' &&
            q.state === 'running' &&
            counters.every((field) => q[field] === 0),
        ),
      ),
    'Se requieren ambas colas de cuórum disponibles, vacías y sin consumidores. No purgues mensajes.',
  );
}

function psql(ids, name) {
  return [
    'exec',
    '-i',
    ids[services[name]],
    'psql',
    '-XqAtw',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    name,
    '-d',
    name,
  ];
}

const statusSql = `
  SELECT json_build_object(
    'database', current_database(), 'user', current_user,
    'major', current_setting('server_version_num')::integer / 10000,
    'primary', NOT pg_is_in_recovery(),
    'idle', NOT EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database()
             AND pid<>pg_backend_pid() AND backend_type IN ('client backend','logical replication worker'))
            AND NOT EXISTS (SELECT FROM pg_prepared_xacts WHERE database=current_database()),
    'empty', NOT EXISTS (SELECT FROM pg_namespace
                         WHERE nspname NOT IN ('public','information_schema') AND nspname !~ '^pg_')
             AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace)
             AND NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace)
             AND NOT EXISTS (SELECT FROM pg_type WHERE typnamespace='public'::regnamespace)
             AND NOT EXISTS (SELECT FROM pg_depend
                             WHERE refclassid='pg_namespace'::regclass AND refobjid='public'::regnamespace)
             AND NOT EXISTS (SELECT FROM pg_largeobject_metadata)
             AND NOT EXISTS (SELECT FROM pg_extension WHERE extname<>'plpgsql')
             AND NOT EXISTS (SELECT FROM pg_event_trigger)
             AND NOT EXISTS (SELECT FROM pg_publication)
             AND NOT EXISTS (SELECT FROM pg_subscription
                             WHERE subdbid=(SELECT oid FROM pg_database WHERE datname=current_database()))
  )`;

export function inspect(io, project, { previous, empty = [] } = {}) {
  const ids = containers(io, project);
  check(
    !previous || isDeepStrictEqual(previous, ids),
    'Cambiaron los contenedores durante la operación.',
  );
  broker(io, ids.broker);
  for (const name of databases) {
    const state = json(io, [...psql(ids, name), '-c', statusSql]);
    check(
      state.database === name &&
        state.user === name &&
        state.major === 17 &&
        state.primary === true,
      'Se requiere PostgreSQL 17 primario y la identidad correcta en ' + name,
    );
    check(
      state.idle === true,
      'Desconecta los demás clientes y revisa transacciones preparadas en ' + name,
    );
    check(
      state.empty === empty.includes(name),
      'Comprueba las bases vacías de destino y el origen inicializado.',
    );
  }
  return ids;
}

// All identifiers come from the supported schema, never from a manifest or a database row.
function metadata(io, ids, name) {
  const counts = tables[name]
    .map((t) => "'" + t + "', (SELECT count(*) FROM " + t + ')')
    .join(', ');
  const sending =
    name === 'notifications'
      ? "EXISTS (SELECT FROM public.notification_delivery WHERE state='SENDING')"
      : 'false';
  const sql = `
    SELECT json_build_object(
      'pairId', (SELECT id FROM taskflow_transfer.pair),
      'ready', (SELECT ready FROM taskflow_transfer.pair),
      'fingerprint', (SELECT encode(sha256(convert_to(fingerprint,'UTF8')),'hex') FROM taskflow_transfer.pair),
      'version', (SELECT max(version::integer) FROM public.flyway_schema_history WHERE success),
      'valid', (SELECT bool_and(success) AND count(DISTINCT version)=max(version::integer)
                  FROM public.flyway_schema_history)
               AND (SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('information_schema','pg_catalog')
                    AND schemaname !~ '^pg_') = ${tables[name].length},
      'sending', ${sending}, 'counts', json_build_object(${counts})
    )`;
  const data = json(io, [...psql(ids, name), '-c', sql]);
  check(
    data.sending === false,
    'Hay entregas SENDING. Concilia el estado SMTP antes de continuar.',
  );
  check(
    data.valid === true && validCounts(name, data.counts, data.version),
    'Versión o tablas de Flyway no compatibles en ' + name,
  );
  check(data.ready === true && validPair(data), 'La pareja de bases no está lista.');
  return data;
}

export function readPair(io, ids) {
  const api = metadata(io, ids, 'taskflow');
  const worker = metadata(io, ids, 'notifications');
  check(
    api.pairId === worker.pairId && api.fingerprint === worker.fingerprint,
    'Las identidades o huellas de las dos bases no coinciden.',
  );
  const details = ({ version, counts }) => ({ version, counts });
  return {
    pairId: api.pairId,
    fingerprint: api.fingerprint,
    databases: { taskflow: details(api), notifications: details(worker) },
  };
}

// Keep SHARE locks on both sets of tables until both pg_dump processes finish.
// -f - holds each transaction open over stdin while pg_dump imports its snapshot.
export function withSnapshots(io, ids, action) {
  const hold = (name, work) =>
    io.snapshot(
      [
        ...psql(ids, name),
        '-c',
        `
    BEGIN ISOLATION LEVEL REPEATABLE READ;
    LOCK TABLE ${tables[name].join(', ')} IN SHARE MODE NOWAIT;
    SELECT pg_export_snapshot();`,
        '-f',
        '-',
      ],
      work,
    );
  return hold('taskflow', (taskflow) =>
    hold('notifications', (notifications) => action({ taskflow, notifications })),
  );
}
