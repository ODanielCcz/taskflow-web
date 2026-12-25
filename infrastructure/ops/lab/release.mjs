import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testSettings } from '../../dev/environment.mjs';
import { databaseCommands, transferNotifications } from '../../dev/transfer.mjs';
import { trafficGate } from '../release/traffic.mjs';
import {
  command,
  composeRelease,
  environment,
  checkDatabaseAccess,
  isolateProject,
} from '../release/docker.mjs';
import { releaseStore } from '../release/store.mjs';
import { changeRelease, ReleaseError } from '../release/strategy.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const project = 'taskflow-release-' + randomUUID();
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !/^(COMPOSE_|TASKFLOW_|SPRING_|SMTP_|GRAFANA_|TLS_DIR$|MAIL_PORT$|HTTPS_BIND$)/i.test(key),
  ),
);
const docker = (...args) => command('docker', args, { cwd: root, env, timeout: 360_000 });
const tags = [];
let stage = 'aislamiento del motor';
let teardown;
let cancelled = false;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    cancelled = true;
  });

function isolated() {
  assert.equal(process.platform, 'linux');
  const host =
    env.DOCKER_HOST || docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}');
  assert.ok(host.startsWith('unix://'));
  delete env.DOCKER_CONTEXT;
  env.DOCKER_HOST = host;
  const label = 'label=com.docker.compose.project=' + project;
  assert.equal(docker('ps', '-aq', '--filter', label), '');
  for (const kind of ['volume', 'network']) {
    assert.equal(docker(kind, 'ls', '-q', '--filter', label), '');
    assert.equal(docker(kind, 'ls', '-q', '--filter', 'name=' + project), '');
  }
  assert.equal(docker('image', 'ls', '-q', project), '');
}

// Two distinct local image IDs per service, built with the same verified JAR.
function build() {
  const pairs = [{}, {}];
  for (const service of ['api', 'notifications']) {
    const context = join(root, 'backend', 'taskflow-' + service);
    const a = project + ':' + service + '-a';
    const b = project + ':' + service + '-b';
    docker('build', '--pull=false', '--network', 'none', '-q', '-t', a, context);
    tags.push(a);
    command('docker', ['build', '--pull=false', '--network', 'none', '-q', '-t', b, '-'], {
      cwd: root,
      env,
      timeout: 180_000,
      input: 'FROM ' + a + '\nLABEL taskflow.lab="B"\n',
    });
    tags.unshift(b);
    const id = (ref) => docker('image', 'inspect', '--format', '{{.Id}}', ref);
    assert.notEqual(id(a), id(b));
    pairs[0][service] = a;
    pairs[1][service] = b;
  }
  return pairs;
}

function prepare(temp) {
  const local = join(temp, '.local');
  cpSync(join(root, 'infrastructure/ops'), join(temp, 'infrastructure/ops'), { recursive: true });
  for (const file of ['compose.stack.yaml', 'compose.release.yaml'])
    cpSync(join(root, file), join(temp, file));
  for (const script of ['New-LocalStack', 'New-LocalMail']) {
    command('pwsh', ['-NoProfile', '-File', 'infrastructure/ops/' + script + '.ps1'], {
      cwd: temp,
      env,
      timeout: 60_000,
    });
  }
  const overlay = readFileSync(join(root, 'compose.smtp.yaml'), 'utf8').replaceAll(
    './.local/smtp/',
    local + '/smtp/',
  );
  writeFileSync(join(temp, 'smtp.yaml'), overlay, { flag: 'wx' });
  writeFileSync(
    join(temp, 'probe.json'),
    JSON.stringify({
      services: {
        blackbox: {
          volumes: [
            {
              type: 'bind',
              source: join(local, 'blackbox.yaml'),
              target: '/etc/blackbox_exporter/config.yml',
              read_only: true,
            },
          ],
        },
      },
    }),
    { flag: 'wx' },
  );
  return local;
}

async function exercise(temp) {
  stage = 'preparación de la pila';
  const local = prepare(temp);
  stage = 'construcción de las dos parejas';
  const pairs = build();
  const store = releaseStore(temp, project, (_, images) =>
    pairs.some((p) => p.api === images.api && p.notifications === images.notifications),
  );
  store.read();
  const ports = await testSettings();
  const host = '127.0.0.1';
  const bind = host + ':' + ports.TASKFLOW_WEB_PORT;
  const url = 'https://' + bind + '/actuator/health';
  const cert = join(local, 'tls/cert.pem');
  const ca = readFileSync(cert);
  const traffic = join(local, 'traffic');
  const gate = trafficGate(traffic);
  const status = (path, extra = []) =>
    command(
      'curl',
      [
        '--noproxy',
        '*',
        '-sS',
        '--max-time',
        '6',
        '--cacert',
        cert,
        '-o',
        '/dev/null',
        '-w',
        '%{http_code}',
        ...extra,
        'https://' + bind + path,
      ],
      { cwd: temp, env },
    );
  let refused = 0;
  const commit = (label) => label.repeat(40);
  const make = (images, label) =>
    store.stage(temp, { images, commit: commit(label), hostname: host });
  const a = make(pairs[0], 'a');
  const b = make(pairs[1], 'b');
  const path = join(temp, 'infrastructure/ops/nginx.conf');
  const nginx = readFileSync(path, 'utf8');
  const broken = nginx.replace('proxy_pass https://$backend/readyz;', 'return 503;');
  assert.notEqual(broken, nginx);
  writeFileSync(path, broken);
  const bad = make(pairs[1], 'c');
  const log = (message) => {
    stage = message;
    console.log(message);
  };
  let since;
  let first = true;
  function open(record) {
    const { images } = record;
    const cwd = store.directory(record);
    const args = [
      '-p',
      project,
      '--profile',
      'local',
      '--env-file',
      join(local, 'stack.env'),
      '--env-file',
      join(local, 'smtp.env'),
      '-f',
      join(cwd, 'compose.stack.yaml'),
      '-f',
      join(cwd, 'compose.release.yaml'),
      '-f',
      join(temp, 'smtp.yaml'),
      '-f',
      join(temp, 'probe.json'),
    ];
    const settings = {
      ...environment(env, images, join(local, 'security')),
      TASKFLOW_TRAFFIC_DIR: traffic,
      TLS_DIR: join(local, 'tls'),
      HTTPS_BIND: bind,
      MAIL_PORT: ports.MAIL_PORT,
      GRAFANA_PORT: ports.TASKFLOW_DB_PORT,
    };
    const run = (...parts) => command('docker', parts, { cwd, env: settings, timeout: 300_000 });
    const compose = (...parts) => run('compose', ...args, ...parts);
    const config = JSON.parse(compose('config', '--format', 'json'));
    assert.equal(config.name, project);
    for (const resource of [...Object.values(config.networks), ...Object.values(config.volumes)]) {
      assert.ok(!resource.external && resource.name.startsWith(project + '_'));
    }
    for (const service of Object.values(config.services)) {
      assert.ok((service.ports ?? []).every((port) => port.host_ip === '127.0.0.1'));
    }
    for (const service of ['api', 'notifications']) {
      assert.equal(config.services[service].environment.SMTP_HOST, 'mail');
      assert.equal(config.services[service].image, images[service]);
    }
    const initialize = first;
    if (first) {
      teardown = () => compose('down', '--volumes', '--timeout', '30');
      compose('pull', '--policy', 'missing', '--ignore-buildable');
      compose('up', '-d', '--no-build', '--wait', 'mail');
      first = false;
    }
    const db = databaseCommands(args, settings);
    const exec = (password, ...args) =>
      command('docker', args, { cwd, env: { ...settings, PGPASSWORD: password } });
    const stack = composeRelease({
      args,
      docker: run,
      images,
      url,
      install: () => {},
      transfer: initialize ? () => transferNotifications(db) : null,
      gate,
      checkAccess: () => checkDatabaseAccess(compose, exec, config.services),
      verification: { ca, attempts: 4, retryMs: 1000 },
      progress: (message) => {
        stage = message;
        console.log(message);
      },
    });
    return {
      ...stack,
      report: (error) => {
        const at = error.stack?.match(/(?:release\/|lab\/)[a-z]+\.mjs:\d+/)?.[0];
        console.error(
          'Control rechazado durante «' +
            stage +
            '» ' +
            (error instanceof ReleaseError ? error.message : (at ?? '')),
        );
      },
      prepare: () => stack.prepare(false),
      verify: async () => {
        try {
          await stack.verify();
        } finally {
          // Probe a normal POST while health is being decided. Never use a real credential.
          assert.equal(
            status('/api/auth/login', ['-H', 'Content-Type: application/json', '--data', '{}']),
            '503',
          );
          if (record.id === bad.id) {
            assert.equal(status('/actuator/health'), '503');
            refused++;
          }
        }
      },
      stop: () => {
        since ??= performance.now();
        stack.stop();
      },
      query: (sql) => db.query('db', sql),
    };
  }
  const change = async (action, candidate) => {
    if (cancelled) throw new Error();
    since = null;
    const isolate = () => {
      since = performance.now();
      isolateProject(docker, project, gate.close);
    };
    const call = changeRelease({ action, store, open, candidate, isolate });
    if (candidate === bad) await assert.rejects(call, /anterior verificada/);
    else await call;
    const { current, pending } = store.read();
    assert.equal(pending, null);
    assert.equal(status('/api/users/me'), '401');
    assert.ok(since !== null);
    console.log(
      'Activa ' +
        current.commit[0].toUpperCase() +
        '. Desde el inicio del corte hasta la comprobación final pasaron ' +
        ((performance.now() - since) / 1000).toFixed(1) +
        ' s.',
    );
    return current;
  };
  log('Primera instalación de A.');
  const initial = await change('deploy', a);
  assert.equal(initial.id, a.id);
  const sql = open(a).query;
  const marker = randomUUID();
  sql(
    "INSERT INTO users(id,name,email,password_hash,status,verified,created_at) VALUES ('" +
      marker +
      "','Prueba','release@example.test','unused','ACTIVE',true,now());",
  );
  log('Candidata con HTTP 503. Se espera un fallo de despliegue y la recuperación de A.');
  assert.equal((await change('deploy', bad)).id, a.id);
  assert.equal(refused, 1);
  console.log(
    'La candidata devolvió 503 en salud y en el acceso de usuarios. A volvió a exigir sesión.',
  );
  log('Actualización a B.');
  assert.equal((await change('deploy', b)).id, b.id);
  log('Reversión manual a A.');
  const restored = await change('rollback');
  assert.deepEqual(restored, initial);
  assert.equal(sql("SELECT id FROM users WHERE email='release@example.test'"), marker);
  log('Recuperación de un cambio interrumpido tras iniciar B.');
  store.save({ ...store.read(), pending: b });
  const interrupted = open(b);
  interrupted.stop();
  await interrupted.start();
  await interrupted.verify();
  assert.deepEqual(await change('recover'), initial);
  assert.equal(sql("SELECT id FROM users WHERE email='release@example.test'"), marker);
  log('Prueba funcional después de la reversión.');
  command(
    'pwsh',
    [
      '-NoProfile',
      '-File',
      'infrastructure/ops/Test-LocalStack.ps1',
      '-Port',
      ports.TASKFLOW_WEB_PORT,
      '-Inbox',
      ports.MAIL_PORT,
      '-Grafana',
      ports.TASKFLOW_DB_PORT,
      '-CheckTrace',
      '-CheckSlo',
    ],
    { cwd: temp, env, timeout: 240_000 },
  );
  console.log('Datos conservados, imágenes restauradas y entrega autenticada verificada.');
}

try {
  isolated();
  process.umask(0o077);
  const temp = mkdtempSync(join(tmpdir(), 'taskflow-release-'));
  try {
    await exercise(temp);
  } finally {
    try {
      teardown?.();
      for (const tag of tags) docker('image', 'rm', tag);
    } catch {
      console.error('Revisa los recursos temporales de ' + project + '.');
      process.exitCode = 1;
    }
    rmSync(temp, { recursive: true, force: true });
  }
} catch (error) {
  if (error instanceof ReleaseError) console.error(error.message);
  if (error.code === 'ERR_ASSERTION')
    console.error(error.stack?.match(/lab\/release\.mjs:\d+/)?.[0]);
  console.error('Falló el ensayo de despliegue durante la etapa «' + stage + '».');
  process.exitCode = 1;
}
