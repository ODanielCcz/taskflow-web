import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'taskflow-ops-'));
after(() => rmSync(temp, { recursive: true, force: true }));
const emptyEnv = join(temp, 'empty.env');
writeFileSync(emptyEnv, '');
const secret = () => randomBytes(32).toString('base64');
const settings = {
  TASKFLOW_DB_PASSWORD: secret(),
  TASKFLOW_NOTIFICATIONS_DB_PASSWORD: secret(),
  TASKFLOW_JWT_SECRET: secret(),
  TASKFLOW_RABBIT_PASSWORD: secret(),
  TASKFLOW_SERVICE_KEY: secret(),
  GRAFANA_PASSWORD: secret(),
  TASKFLOW_MAIL_FROM: 'mail@example.org',
  SMTP_HOST: 'mail',
};

function config(files, extra = []) {
  const args = [
    'compose',
    '-p',
    'ops-check',
    '--env-file',
    emptyEnv,
    ...files.flatMap((file) => ['-f', 'compose.' + file + '.yaml']),
    ...extra,
    'config',
    '--format',
    'json',
  ];
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !/^(TASKFLOW_|SMTP_|GRAFANA_|COMPOSE_|BENCH_|STACK_|HTTPS_BIND|TLS_DIR|MAIL_PORT)/i.test(
          key,
        ),
    ),
  );
  return JSON.parse(
    execFileSync('docker', args, { cwd: root, env: { ...env, ...settings }, encoding: 'utf8' }),
  ).services;
}

function assertIsolation(services) {
  const { api, notifications, db, broker } = services;
  const privateDb = services['notifications-db'];
  assert.ok(notifications && privateDb && broker, 'Faltan servicios de notificaciones');
  const networks = (service) => Object.keys(service.networks);
  for (const [app, database, forbidden] of [
    [api, db, privateDb],
    [notifications, privateDb, db],
  ]) {
    assert.ok(networks(app).some((name) => networks(database).includes(name)));
    assert.ok(!networks(app).some((name) => networks(forbidden).includes(name)));
    assert.ok(!Object.values(app.environment).includes(forbidden.environment.POSTGRES_PASSWORD));
    assert.ok(
      app.environment.SPRING_DATASOURCE_PASSWORD === database.environment.POSTGRES_PASSWORD,
    );
    assert.ok(
      app.environment.TASKFLOW_RABBIT_PASSWORD === broker.environment.RABBITMQ_DEFAULT_PASS,
    );
    assert.equal(app.environment.TASKFLOW_RABBIT_HOST, 'broker');
    assert.ok(app.environment.TASKFLOW_SERVICE_KEY === settings.TASKFLOW_SERVICE_KEY);
    assert.ok(networks(app).some((name) => networks(broker).includes(name)));
  }
  assert.ok(!Object.values(notifications.environment).includes(settings.TASKFLOW_JWT_SECRET));
  assert.equal(notifications.environment.TASKFLOW_API_URL, 'http://api:8080');
  assert.ok(!api.depends_on.broker && !api.depends_on.notifications);
  assert.ok(!broker.ports && broker.healthcheck && broker.hostname);
}

test('la pila HTTPS mantiene los datos separados y los puertos privados', () => {
  const services = config(['stack']);
  assertIsolation(services);
  for (const name of ['api', 'notifications', 'db', 'notifications-db', 'prometheus']) {
    assert.ok(!services[name].ports, name);
  }
  assert.ok(
    services.broker.volumes.some(
      (volume) => volume.type === 'volume' && volume.target === '/var/lib/rabbitmq',
    ),
  );
});

test('la variante local conecta ambas bases a DBeaver solo por loopback', () => {
  const services = config(['stack', 'dbeaver', 'web'], ['--profile', 'local']);
  assertIsolation(services);
  const ports = ['db', 'notifications-db'].map((name) => services[name].ports[0]);
  assert.ok(ports.every((port) => port.host_ip === '127.0.0.1'));
  assert.notEqual(ports[0].published, ports[1].published);
  assert.ok(services.web && services.mail);
});

test('la carga usa dos bases en memoria e imágenes locales exclusivas del proyecto', () => {
  const services = config(['stack', 'load']);
  assertIsolation(services);
  for (const name of ['db', 'notifications-db']) {
    assert.equal(services[name].volumes[0].type, 'tmpfs');
  }
  for (const name of ['api', 'notifications']) {
    assert.ok(!services[name].image);
    assert.equal(services[name].environment.TASKFLOW_OTLP_ENDPOINT, '');
  }
  assert.equal(services.api.ports[0].host_ip, '127.0.0.1');
  assert.ok(!services.api.ports[0].published);
  assert.ok(!services['bench-mail'].ports);
});

test('al ampliar stack.env conserva las claves antiguas y solo genera una vez las nuevas', () => {
  const folder = join(temp, 'update');
  const scripts = join(folder, 'infrastructure', 'ops');
  mkdirSync(scripts, { recursive: true });
  const local = join(folder, '.local');
  mkdirSync(local);
  const file = join(local, 'stack.env');
  const old = {
    TASKFLOW_DB_PASSWORD: secret(),
    TASKFLOW_JWT_SECRET: secret(),
    GRAFANA_PASSWORD: secret(),
  };
  const original = Object.entries(old)
    .map(([key, value]) => key + '=' + value)
    .join('\n');
  writeFileSync(file, original);
  for (const name of ['New-LocalStack.ps1', 'StackTools.ps1']) {
    const source = join(root, 'infrastructure', 'ops', name);
    copyFileSync(source, join(scripts, name));
  }
  const prepare = () =>
    execFileSync('pwsh', ['-NoProfile', '-File', join(scripts, 'New-LocalStack.ps1')], {
      cwd: folder,
      stdio: 'pipe',
    });
  prepare();
  const first = readFileSync(file, 'utf8');
  const env = parseEnv(first);
  for (const [key, value] of Object.entries(old)) assert.ok(env[key] === value);
  const keys = [
    env.TASKFLOW_NOTIFICATIONS_DB_PASSWORD,
    env.TASKFLOW_RABBIT_PASSWORD,
    env.TASKFLOW_SERVICE_KEY,
  ];
  assert.ok(keys.every((value) => value?.length >= 32));
  assert.equal(new Set(keys).size, 3);
  prepare();
  assert.ok(first === readFileSync(file, 'utf8'));
  const partial = original + '\nTASKFLOW_RABBIT_PASSWORD=' + secret();
  writeFileSync(file, partial);
  assert.throws(prepare);
  assert.ok(partial === readFileSync(file, 'utf8'));
});

test('producción rechaza referencias mutables, imágenes de otros paquetes y secretos compartidos', async () => {
  const { validateProduction } = await import('./validate-production.mjs');
  const services = config(['stack']);
  const env = {
    GITHUB_REPOSITORY: 'Grupo/TaskFlow',
    TASKFLOW_HEALTH_URL: 'https://tasks.example.org/actuator/health',
    TASKFLOW_IMAGE: 'ghcr.io/grupo/taskflow@sha256:' + 'a'.repeat(64),
    TASKFLOW_NOTIFICATIONS_IMAGE: 'ghcr.io/grupo/taskflow-notifications@sha256:' + 'b'.repeat(64),
  };
  services.api.image = env.TASKFLOW_IMAGE;
  services.notifications.image = env.TASKFLOW_NOTIFICATIONS_IMAGE;
  validateProduction(services, env);
  for (const rate of ['2', 'invalid', '-0.1', '0.5.8']) {
    const broken = structuredClone(services);
    broken.notifications.environment.TASKFLOW_TRACE_SAMPLE_RATE = rate;
    assert.throws(() => validateProduction(broken, env), /SAMPLE_RATE/);
  }
  for (const endpoint of [
    'http://external.invalid',
    'http://user@otel-collector:4318',
    'https://unexpected.example.org',
  ]) {
    const broken = structuredClone(services);
    broken.api.environment.TASKFLOW_OTLP_ENDPOINT = endpoint;
    assert.throws(() => validateProduction(broken, env), /OTLP_ENDPOINT/);
  }
  const disabled = structuredClone(services);
  for (const name of ['api', 'notifications'])
    disabled[name].environment.TASKFLOW_OTLP_ENDPOINT = '';
  validateProduction(disabled, env);
  assert.throws(() =>
    validateProduction(services, { ...env, TASKFLOW_HEALTH_URL: 'http://example.org' }),
  );
  for (const image of ['ghcr.io/grupo/taskflow-notifications:latest', env.TASKFLOW_IMAGE]) {
    const altered = structuredClone(services);
    altered.notifications.image = image;
    assert.throws(() =>
      validateProduction(altered, { ...env, TASKFLOW_NOTIFICATIONS_IMAGE: image }),
    );
  }
  for (const secret of ['short', 'x'.repeat(32) + ' ', 'ñ'.repeat(32)]) {
    const altered = structuredClone(services);
    altered.api.environment.TASKFLOW_SERVICE_KEY = secret;
    altered.notifications.environment.TASKFLOW_SERVICE_KEY = secret;
    assert.throws(() => validateProduction(altered, env));
  }
  const shared = structuredClone(services);
  shared.grafana.environment.GF_SECURITY_ADMIN_PASSWORD =
    services.api.environment.TASKFLOW_SERVICE_KEY;
  assert.throws(() => validateProduction(shared, env), /secretos distintos/);
  const insecure = structuredClone(services);
  insecure.notifications.environment.SMTP_TLS = 'false';
  assert.throws(() => validateProduction(insecure, env));
  for (const service of [services.api, services.notifications]) {
    service.environment.TASKFLOW_SERVICE_KEY = services.api.environment.TASKFLOW_JWT_SECRET;
  }
  assert.throws(() => validateProduction(services, env));
});
