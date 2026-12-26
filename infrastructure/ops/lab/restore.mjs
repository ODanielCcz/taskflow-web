import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  constants,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { databaseCommands, transferNotifications } from '../../dev/transfer.mjs';
import { BackupError, requireIdleBroker } from '../backup/checks.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !/^(COMPOSE_|TASKFLOW_|SMTP_|SPRING_|GRAFANA_|MAIL_PORT$|TLS_DIR$|HTTPS_BIND$)/i.test(key),
  ),
);
let stage = 'preparación del laboratorio';
let cancelled = false;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    cancelled = true;
  });

// Keep credentials, Compose output and PostgreSQL diagnostics out of test reports.
function run(program, args, cwd = root, rejection) {
  if (cancelled && !args.includes('down')) throw new Error();
  const result = spawnSync(program, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 360_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.equal(result.status, rejection ? 1 : 0);
  if (rejection) assert.match(result.stderr, rejection);
  return result.stdout.trim();
}

const docker = (...args) => run('docker', args);
const copy = (file, folder) => {
  const to = join(folder, file);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(join(root, file), to, constants.COPYFILE_EXCL);
};

function prepare(folder, source) {
  copy('compose.stack.yaml', folder);
  for (const file of [
    'New-LocalStack.ps1',
    'New-InternalTls.ps1',
    'StackTools.ps1',
    'internal-tls.mjs',
    'broker/definitions.mjs',
    'broker/99-taskflow.conf',
    'broker/enabled_plugins',
    'observability/blackbox.yaml',
  ])
    copy('infrastructure/ops/' + file, folder);
  run('pwsh', ['-NoProfile', '-File', 'infrastructure/ops/New-LocalStack.ps1'], folder);
  const jvm = (service) => `
  ${service}:
    image: eclipse-temurin:21-jre
    build: !reset null
    user: "10001:10001"
    entrypoint: [java, "-XX:MaxRAMPercentage=70", "-jar", "/app/test.jar"]
    volumes: ["../${service}.jar:/app/test.jar:ro"]
    environment:
      TASKFLOW_OTLP_ENDPOINT: ""
      TASKFLOW_EVENTS_DELAY: "300"
      TASKFLOW_REMINDERS_DELAY: "300"
      TASKFLOW_RECEIPTS_DELAY: "300"
      TASKFLOW_RECEIPTS_ENABLED: "${!source}"`;
  // Keep the server probes out of the databases checked for other clients during the cut.
  const database = (service, user) => `
  ${service}:
    healthcheck:
      test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "${user}", "-d", "postgres"]`;
  writeFileSync(
    join(folder, 'lab.yaml'),
    `services:
  mail:
    ports: !reset []
${database('db', 'taskflow')}
${database('notifications-db', 'notifications')}
${jvm('api')}
${jvm('notifications')}
`,
    { flag: 'wx' },
  );
}

async function project(temp, source, exercise) {
  const project = 'taskflow-restore-' + randomUUID();
  const folder = join(temp, project);
  const args = [
    '-p',
    project,
    '--env-file',
    join(folder, '.local/stack.env'),
    '-f',
    join(folder, 'compose.stack.yaml'),
    '-f',
    join(folder, 'lab.yaml'),
    '--profile',
    'local',
  ];
  const compose = (...cmd) => docker('compose', ...args, ...cmd);
  const up = (...services) =>
    compose('up', '-d', '--no-build', '--wait', '--wait-timeout', '240', ...services);
  const db = databaseCommands(args, env);
  const api = (sql) => db.query('db', sql);
  const worker = (sql) => db.query('notifications-db', sql);
  const backup = (action, rejection) =>
    run(
      process.execPath,
      [
        join(root, 'infrastructure/ops/backup.mjs'),
        action,
        '--dir',
        join(temp, 'cut'),
        ...(action === 'verify' ? [] : ['--project', project]),
      ],
      root,
      rejection,
    );
  const inbox = (path) =>
    JSON.parse(
      compose(
        'exec',
        '-T',
        'api',
        'curl',
        '--noproxy',
        '*',
        '-fsS',
        '--max-time',
        '5',
        'http://mail:8025/api/v1/' + path,
      ),
    );
  function delivered(title) {
    const { total, messages } = inbox('messages');
    assert.equal(total, 1);
    assert.equal(messages[0].To[0].Address, 'restore@example.test');
    assert.ok(inbox('message/' + messages[0].ID).Text.includes(title));
  }

  stage = 'aislamiento de ' + project;
  prepare(folder, source);
  const config = JSON.parse(compose('config', '--format', 'json'));
  assert.equal(config.name, project);
  for (const resource of [...Object.values(config.networks), ...Object.values(config.volumes)]) {
    assert.ok(!resource.external && resource.name.startsWith(project + '_'));
  }
  for (const service of ['db', 'notifications-db', 'broker', 'mail', 'api', 'notifications']) {
    assert.ok(!config.services[service].ports?.length);
  }
  for (const service of ['api', 'notifications']) {
    assert.equal(config.services[service].environment.SMTP_HOST, 'mail');
    assert.equal(config.services[service].environment.SMTP_AUTH, 'false');
  }
  const label = 'label=com.docker.compose.project=' + project;
  assert.equal(docker('ps', '-aq', '--filter', label), '');
  for (const kind of ['volume', 'network']) {
    assert.equal(docker(kind, 'ls', '-q', '--filter', label), '');
    assert.equal(docker(kind, 'ls', '-q', '--filter', 'name=' + project), '');
  }

  // Only these random projects pass all ownership checks and enter the cleanup scope.
  try {
    stage = 'inicio de PostgreSQL y RabbitMQ en ' + project;
    up('db', 'notifications-db', 'broker', 'mail');
    if (source) await transferNotifications(db);
    await exercise({
      api,
      worker,
      backup,
      delivered,
      compose,
      start: () => up('api', 'notifications'),
    });
  } finally {
    try {
      compose('down', '--volumes', '--timeout', '30');
    } catch {
      console.error('Revisa la limpieza del proyecto temporal ' + project + '.');
      throw new Error();
    }
  }
}

async function until(check) {
  const end = Date.now() + 60_000;
  do {
    if (cancelled) throw new Error();
    if (check()) return;
    await delay(500);
  } while (Date.now() < end);
  throw new Error();
}

// The public schema's reminder trigger creates the event, including with the JVMs stopped.
const schedule = `
  INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
  SELECT gen_random_uuid(),id,owner_id,now()-interval '1 second','UTC' FROM tasks
  WHERE id NOT IN (SELECT task_id FROM task_reminders);`;
const seed =
  `
  INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
  VALUES(gen_random_uuid(),'Ensayo','restore@example.test','unused','ACTIVE',true,now());
  INSERT INTO user_preferences(user_id,email_notifications) SELECT id,true FROM users;
  INSERT INTO tasks(id,owner_id,title,status,created_at)
  SELECT gen_random_uuid(),id,'Antes del corte','PENDING',now() FROM users;` + schedule;
const pending =
  `
  INSERT INTO tasks(id,owner_id,title,status,created_at)
  SELECT gen_random_uuid(),id,'Pendiente al copiar','PENDING',now() FROM users;` + schedule;
const accepted = `SELECT reminder_id,delivery_id,smtp_accepted_at FROM notification_delivery
  WHERE state='SENT' AND attempts=1 AND smtp_accepted_at IS NOT NULL ORDER BY smtp_accepted_at`;
const receipts = 'SELECT count(*) FROM notification_receipt_outbox';
const events = 'SELECT count(*),count(published_at) FROM task_event_outbox';
const identity = `SELECT t.id,t.owner_id,t.title,r.id,e.event_id FROM tasks t
  JOIN task_reminders r ON r.task_id=t.id JOIN task_event_outbox e ON e.reminder_id=r.id
  ORDER BY t.title`;

// Queue statistics can still show the last consumer after both JVMs have exited.
// Only the disposable lab waits. The backup itself rechecks everything before writing.
async function waitForQueues(compose) {
  const rabbit = ['exec', '-T', 'broker', 'rabbitmqctl', '-q', '--timeout', '5'];
  const list = (...args) => JSON.parse(compose(...rabbit, ...args, '--formatter=json'));
  await until(() => {
    try {
      requireIdleBroker(list);
      return true;
    } catch (error) {
      if (error instanceof BackupError) return false;
      throw error;
    }
  });
}

async function exercise(temp) {
  let first, original;
  await project(temp, true, async ({ api, worker, backup, delivered, compose, start }) => {
    stage = 'arranque del origen y rechazo de copia en caliente';
    start();
    backup('create', /Detén api/);
    stage = 'primera aceptación SMTP con el recibo pendiente';
    api(seed);
    await until(() => worker(receipts) === '1' && api(events) === '1|1');
    assert.equal(api('SELECT email_status FROM task_reminders'), 'CLAIMED');
    first = worker(accepted);
    assert.ok(first);
    delivered('Antes del corte');

    stage = 'cierre de los servicios y preparación del segundo aviso';
    compose('stop', '-t', '45', 'notifications', 'api');
    api(pending);
    assert.equal(api(events), '2|1');
    original = api(identity);
    stage = 'espera de las colas vacías y sin consumidores en el origen';
    await waitForQueues(compose);
    stage = 'creación de la copia';
    backup('create');
    stage = 'verificación de la copia';
    backup('verify');
    console.log('Copia verificada con un recibo y un evento pendientes.');
  });

  await project(temp, false, async ({ api, worker, backup, delivered, compose, start }) => {
    stage = 'espera de las dos colas disponibles y vacías en el destino';
    await waitForQueues(compose);
    stage = 'restauración y rechazo de destino ocupado';
    backup('restore');
    backup('restore', /bases vacías/);
    assert.equal(api(identity), original);
    assert.equal(
      api("SELECT title FROM tasks WHERE search_document LIKE '%corte%'"),
      'Antes del corte',
    );
    stage = 'comprobación de los índices de búsqueda y etiquetas tras la restauración';
    for (const index of ['tasks_search_document', 'tasks_project_with_tags']) {
      assert.equal(
        api(
          `SELECT indisvalid AND indisready FROM pg_index WHERE indexrelid='public.${index}'::regclass`,
        ),
        't',
        index,
      );
    }
    // Verify the restored trigger without changing the version of a recovered task.
    stage = 'comprobación del canal de cambios tras la restauración';
    const received = api(`LISTEN taskflow_live;
      BEGIN;
      INSERT INTO tasks(id,owner_id,title,status,created_at)
        SELECT gen_random_uuid(),id,'Prueba del canal','PENDING',now() FROM users;
      DELETE FROM tasks WHERE title='Prueba del canal';
      COMMIT;
      SELECT 1;`);
    assert.ok(received.includes('taskflow_live') && received.includes('tasks:'));
    assert.equal(api(identity), original);
    assert.equal(worker(accepted), first);
    assert.equal(worker(receipts), '1');
    assert.equal(api(events), '2|1');

    stage = 'recuperación de los recibos sin repetir SMTP';
    start();
    await until(
      () =>
        api("SELECT count(*) FROM task_reminders WHERE email_status='SENT'") === '2' &&
        worker(receipts) === '0' &&
        api(events) === '2|2',
    );
    // Observe further dispatch cycles to detect accidental duplicates.
    await delay(1500);
    assert.equal(api(events), '2|2');
    assert.equal(worker('SELECT count(*) FROM notification_inbox'), '2');
    const sent = worker(accepted).split('\n');
    assert.equal(sent.length, 2);
    assert.equal(sent[0], first);
    delivered('Pendiente al copiar');
  });
}

try {
  assert.equal(process.platform, 'linux');
  const host =
    env.DOCKER_HOST || docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}');
  assert.ok(host.startsWith('unix://'));
  delete env.DOCKER_CONTEXT;
  env.DOCKER_HOST = host;
  process.umask(0o077);
  const temp = mkdtempSync(join(tmpdir(), 'taskflow-restore-'));
  try {
    for (const service of ['api', 'notifications']) {
      const file = service === 'api' ? 'taskflow.jar' : 'taskflow-notifications.jar';
      const target = join(temp, service + '.jar');
      copyFileSync(
        join(root, 'backend/taskflow-' + service, 'build/libs', file),
        target,
        constants.COPYFILE_FICLONE,
      );
      chmodSync(target, 0o444);
    }
    await exercise(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  console.log('Pareja restaurada. Dos recibos confirmados y solo un mensaje nuevo en Mailpit.');
} catch {
  console.error('Falló el ensayo de restauración durante ' + stage + '.');
  process.exitCode = 1;
}
