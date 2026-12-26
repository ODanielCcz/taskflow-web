import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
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
  TASKFLOW_RABBIT_PUBLISHER_PASSWORD: secret(),
  TASKFLOW_RABBIT_CONSUMER_PASSWORD: secret(),
  TASKFLOW_SERVICE_KEY: secret(),
  GRAFANA_PASSWORD: secret(),
  TASKFLOW_MAIL_FROM: 'mail@example.org',
  SMTP_HOST: 'mail',
  SMTP_USER: 'smtp-user',
  SMTP_PASSWORD: secret(),
  TASKFLOW_LAB_SMTP_PASSWORD: secret(),
  TASKFLOW_TRAFFIC_DIR: join(temp, 'traffic'),
  TASKFLOW_WEB_IMAGE: 'ghcr.io/grupo/taskflow-web@sha256:' + 'c'.repeat(64),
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

function copyTools(scripts) {
  mkdirSync(join(scripts, 'observability'), { recursive: true });
  mkdirSync(join(scripts, 'broker'), { recursive: true });
  copyFileSync(join(root, 'compose.stack.yaml'), join(scripts, '../..', 'compose.stack.yaml'));
  for (const name of [
    'New-LocalStack.ps1',
    'New-LocalMail.ps1',
    'StackTools.ps1',
    'New-InternalTls.ps1',
    'internal-tls.mjs',
    'broker/definitions.mjs',
    'broker/enabled_plugins',
    'broker/99-taskflow.conf',
    'observability/blackbox.yaml',
  ]) {
    copyFileSync(join(root, 'infrastructure', 'ops', name), join(scripts, name));
  }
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
    assert.deepEqual(app.cap_drop, ['ALL']);
    assert.ok(networks(app).some((name) => networks(database).includes(name)));
    assert.ok(!networks(app).some((name) => networks(forbidden).includes(name)));
    assert.ok(!Object.values(app.environment).includes(forbidden.environment.POSTGRES_PASSWORD));
    assert.ok(
      app.environment.SPRING_DATASOURCE_PASSWORD === database.environment.POSTGRES_PASSWORD,
    );
    const publisher = app === api;
    assert.equal(app.environment.TASKFLOW_RABBIT_PORT, '5671');
    assert.equal(
      app.environment.TASKFLOW_RABBIT_USER,
      publisher ? 'taskflow-publisher' : 'taskflow-consumer',
    );
    const user = publisher ? 'PUBLISHER' : 'CONSUMER';
    assert.ok(
      app.environment.TASKFLOW_RABBIT_PASSWORD ===
        settings['TASKFLOW_RABBIT_' + user + '_PASSWORD'],
    );
    assert.equal(app.environment.TASKFLOW_INTERNAL_CA, '/run/tls/ca.pem');
    assert.ok(app.volumes.some((v) => v.read_only && v.target === '/run/tls/ca.pem'));
    assert.ok(
      !app.volumes.some(
        (v) => v.source.endsWith('definitions.json') || v.source.endsWith('broker-key.pem'),
      ),
    );
    assert.equal(app.environment.TASKFLOW_RABBIT_HOST, 'broker');
    assert.ok(app.environment.TASKFLOW_SERVICE_KEY === settings.TASKFLOW_SERVICE_KEY);
    assert.ok(networks(app).some((name) => networks(broker).includes(name)));
  }
  assert.ok(!Object.values(notifications.environment).includes(settings.TASKFLOW_JWT_SECRET));
  assert.equal(notifications.environment.TASKFLOW_API_URL, 'https://api:8080');
  assert.ok(!('TASKFLOW_PREVIOUS_SERVICE_KEY' in notifications.environment));
  assert.equal(api.environment.SERVER_SSL_ENABLED, 'true');
  assert.equal(api.environment.MANAGEMENT_SERVER_SSL_ENABLED, 'false');
  assert.ok(api.healthcheck.test.includes('https://127.0.0.1:8080/readyz'));
  assert.ok(api.volumes.some((v) => v.read_only && v.target === '/run/tls/api-key.pem'));
  assert.ok(!notifications.volumes.some((v) => v.target.endsWith('-key.pem')));
  assert.ok(!broker.environment?.RABBITMQ_DEFAULT_PASS);
  assert.ok(broker.volumes.some((v) => v.read_only && v.target === '/run/tls/definitions.json'));
  assert.ok(!broker.volumes.some((v) => v.target === '/run/tls/api-key.pem'));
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

test('solo Prometheus puede solicitar la sonda HTTPS y el contenedor no recibe claves', () => {
  const { blackbox, prometheus, proxy } = config(['stack']);
  assert.ok(blackbox);
  assert.equal(blackbox.network_mode, 'service:prometheus');
  assert.ok(blackbox.command.includes('--web.listen-address=127.0.0.1:9115'));
  assert.equal(blackbox.depends_on.prometheus.restart, true);
  assert.ok(!blackbox.ports && !prometheus.ports && !blackbox.privileged);
  assert.ok(blackbox.read_only && /^[1-9]\d*(:\d+)?$/.test(blackbox.user));
  const credentials = Object.values(settings);
  assert.ok(!Object.values(blackbox.environment ?? {}).some((v) => credentials.includes(v)));
  assert.equal(blackbox.volumes.length, 1);
  const [configFile] = blackbox.volumes;
  assert.equal(configFile.source, join(root, '.local', 'blackbox.yaml'));
  assert.ok(configFile.read_only);
  assert.ok(Object.keys(proxy.networks).some((network) => network in prometheus.networks));
});

test('Prometheus solicita una única sonda por la ruta HTTPS fija cada diez segundos', () => {
  const { prometheus } = config(['stack']);
  const file = prometheus.volumes.find((v) => v.target === '/etc/prometheus/prometheus.yml');
  const targets = JSON.parse(
    execFileSync(
      'docker',
      [
        'run',
        '--rm',
        '-i',
        '--read-only',
        '--network',
        'none',
        '--entrypoint',
        '/bin/promtool',
        prometheus.image,
        'check',
        'service-discovery',
        '--timeout=1s',
        '/dev/stdin',
        'taskflow-https',
      ],
      { input: readFileSync(file.source), encoding: 'utf8' },
    ),
  );
  assert.equal(targets.length, 1);
  const { labels } = targets[0];
  assert.equal(labels.__address__, '127.0.0.1:9115');
  assert.equal(labels.__metrics_path__, '/probe');
  assert.equal(labels.__param_module, 'taskflow');
  assert.equal(labels.__param_target, 'https://proxy/actuator/health');
  assert.equal(labels.__scrape_interval__, '10s');
});

test('la sonda de laboratorio recupera solo la confianza pública al restaurar claves privadas', () => {
  const folder = join(temp, 'probe');
  const scripts = join(folder, 'infrastructure', 'ops');
  copyTools(scripts);
  const prepare = () =>
    execFileSync('pwsh', ['-NoProfile', '-File', join(scripts, 'New-LocalStack.ps1')], {
      cwd: folder,
      stdio: 'pipe',
    });
  prepare();
  const local = join(folder, '.local');
  const cert = join(local, 'tls', 'cert.pem');
  const key = join(local, 'tls', 'key.pem');
  const file = join(local, 'blackbox.yaml');
  const original = readFileSync(file, 'utf8');
  const pem = readFileSync(cert, 'utf8');
  const privateKey = readFileSync(key);
  // A restored bundle may include other PEM blocks. Never mount it into the probe.
  writeFileSync(cert, pem + '\n' + privateKey);
  chmodSync(cert, 0o600);
  rmSync(file);
  prepare();
  const result = readFileSync(file, 'utf8');
  assert.ok(result === original && !result.includes('PRIVATE KEY'));
  assert.ok(result.includes(pem.split(/\r?\n/)[1]));
  assert.ok(privateKey.equals(readFileSync(key)));
  if (process.platform !== 'win32') {
    assert.equal(statSync(key).mode & 0o077, 0);
    assert.equal(statSync(cert).mode & 0o077, 0);
    assert.ok(statSync(file).mode & 0o004);
  }
  const { blackbox } = config(['stack']);
  execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      'none',
      '--read-only',
      '--user',
      blackbox.user,
      '-v',
      file + ':' + blackbox.volumes[0].target + ':ro',
      blackbox.image,
      ...blackbox.command,
      '--config.check',
    ],
    { stdio: 'pipe' },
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
    TASKFLOW_MAIL_FROM: 'example@example.org',
    SMTP_HOST: 'mail',
    SMTP_USER: 'smtp-user',
    SMTP_PASSWORD: secret(),
    TASKFLOW_DB_PASSWORD: secret(),
    TASKFLOW_JWT_SECRET: secret(),
    GRAFANA_PASSWORD: secret(),
  };
  const original = Object.entries(old)
    .map(([key, value]) => key + '=' + value)
    .join('\n');
  writeFileSync(file, original);
  copyTools(scripts);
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
    env.TASKFLOW_RABBIT_PUBLISHER_PASSWORD,
    env.TASKFLOW_RABBIT_CONSUMER_PASSWORD,
    env.TASKFLOW_SERVICE_KEY,
  ];
  assert.ok(keys.every((value) => value?.length >= 32));
  assert.equal(new Set(keys).size, 4);
  prepare();
  assert.ok(first === readFileSync(file, 'utf8'));
  const legacy =
    original +
    '\nTASKFLOW_SERVICE_KEY=' +
    secret() +
    '\nTASKFLOW_NOTIFICATIONS_DB_PASSWORD=' +
    secret() +
    '\nTASKFLOW_RABBIT_PASSWORD=' +
    secret();
  writeFileSync(file, legacy);
  prepare();
  const migrated = readFileSync(file, 'utf8');
  assert.ok(migrated.startsWith(legacy));
  const next = parseEnv(migrated);
  assert.ok(next.TASKFLOW_RABBIT_PUBLISHER_PASSWORD && next.TASKFLOW_RABBIT_CONSUMER_PASSWORD);
  assert.equal(
    new Set([
      next.TASKFLOW_RABBIT_PUBLISHER_PASSWORD,
      next.TASKFLOW_RABBIT_CONSUMER_PASSWORD,
      next.TASKFLOW_RABBIT_PASSWORD,
    ]).size,
    3,
  );
  prepare();
  assert.ok(migrated === readFileSync(file, 'utf8'));
  const partial = original + '\nTASKFLOW_RABBIT_PUBLISHER_PASSWORD=' + secret();
  writeFileSync(file, partial);
  assert.throws(prepare);
  assert.ok(partial === readFileSync(file, 'utf8'));
});

function productionStack() {
  const services = config(['stack', 'web', 'release']);
  const env = {
    GITHUB_REPOSITORY: 'Grupo/TaskFlow',
    TASKFLOW_WEB_IMAGE: settings.TASKFLOW_WEB_IMAGE,
    TASKFLOW_TRAFFIC_DIR: settings.TASKFLOW_TRAFFIC_DIR,
    TASKFLOW_HEALTH_URL: 'https://tasks.example.org/actuator/health',
    TASKFLOW_IMAGE: 'ghcr.io/grupo/taskflow@sha256:' + 'a'.repeat(64),
    TASKFLOW_NOTIFICATIONS_IMAGE: 'ghcr.io/grupo/taskflow-notifications@sha256:' + 'b'.repeat(64),
  };
  services.api.image = env.TASKFLOW_IMAGE;
  services.notifications.image = env.TASKFLOW_NOTIFICATIONS_IMAGE;
  return { services, env };
}

test('solo el proxy y Grafana en loopback pueden publicar puertos en producción', async () => {
  const { validateProduction } = await import('./validate-production.mjs');
  const { services, env } = productionStack();
  assert.equal(validateProduction(services, env), 'tasks.example.org');
  assert.equal(services.proxy.read_only, true);
  assert.ok(services.proxy.tmpfs.includes('/run'));
  assert.ok(!services.proxy.tmpfs.includes('/var/run'));
  assert.ok(services.proxy.security_opt.includes('no-new-privileges:true'));
  for (const tmpfs of [['/var/cache/nginx', '/var/run'], ['/var/cache/nginx'], ['/run']]) {
    const changed = structuredClone(services);
    changed.proxy.tmpfs = tmpfs;
    assert.throws(() => validateProduction(changed, env), /montajes/);
  }
  // Archived releases with a writable proxy predate both temporary filesystems.
  const archived = structuredClone(services);
  delete archived.proxy.tmpfs;
  delete archived.proxy.read_only;
  delete archived.proxy.security_opt;
  assert.throws(() => validateProduction(archived, env), /montajes/);
  delete archived.api.cap_drop;
  delete archived.notifications.cap_drop;
  assert.equal(validateProduction(archived, env, { archived: true }), 'tasks.example.org');
  for (const name of ['api', 'notifications', 'db', 'notifications-db', 'broker', 'prometheus']) {
    const changed = structuredClone(services);
    changed[name].ports = [{ target: 9091, published: '9091' }];
    assert.throws(() => validateProduction(changed, env), /puertos/, name);
  }
  const publicGrafana = structuredClone(services);
  delete publicGrafana.grafana.ports[0].host_ip;
  assert.throws(() => validateProduction(publicGrafana, env), /puertos/);
  for (const name of ['proxy', 'api', 'notifications', 'db', 'broker', 'grafana']) {
    for (const patch of [{ network_mode: 'host' }, { privileged: true }]) {
      const changed = structuredClone(services);
      Object.assign(changed[name], patch);
      assert.throws(() => validateProduction(changed, env), /aislamiento/, name);
    }
  }
});

test('producción comprueba el perfil y el aislamiento de cada servicio antes del arranque', async () => {
  const { validateProduction } = await import('./validate-production.mjs');
  const { services, env } = productionStack();
  for (const name of ['api', 'notifications']) {
    for (const patch of [
      { read_only: false },
      { security_opt: [] },
      { cap_add: ['ALL'] },
      { cap_drop: [] },
      { build: { context: '.' } },
      { healthcheck: { disable: true } },
    ]) {
      const changed = structuredClone(services);
      Object.assign(changed[name], patch);
      assert.throws(() => validateProduction(changed, env), /aislamiento/, name);
    }
    const local = structuredClone(services);
    local[name].environment.SPRING_PROFILES_ACTIVE = 'local';
    assert.throws(() => validateProduction(local, env), /perfil/, name);
  }
  const separated = structuredClone(services);
  separated.notifications.environment.TASKFLOW_JWT_SECRET =
    services.api.environment.TASKFLOW_JWT_SECRET;
  assert.throws(() => validateProduction(separated, env), /sesión/);
  const database = structuredClone(services);
  database.api.networks['notifications-database'] = {};
  assert.throws(() => validateProduction(database, env), /redes/);
});

test('producción rechaza referencias mutables, imágenes de otros paquetes y secretos compartidos', async () => {
  const { validateProduction } = await import('./validate-production.mjs');
  const { services, env } = productionStack();
  assert.equal(validateProduction(services, env), 'tasks.example.org');
  for (const ref of [
    undefined,
    env.TASKFLOW_IMAGE,
    'ghcr.io/grupo/taskflow-web:main',
    env.TASKFLOW_WEB_IMAGE.replace('grupo', 'ajeno'),
  ]) {
    const altered = structuredClone(services);
    altered.web.image = ref;
    assert.throws(() => validateProduction(altered, { ...env, TASKFLOW_WEB_IMAGE: ref }));
  }
  assert.throws(() =>
    validateProduction(services, {
      ...env,
      TASKFLOW_WEB_IMAGE: 'ghcr.io/grupo/taskflow-web@sha256:' + 'd'.repeat(64),
    }),
  );
  const backendOnly = config(['stack']);
  backendOnly.api.image = env.TASKFLOW_IMAGE;
  backendOnly.notifications.image = env.TASKFLOW_NOTIFICATIONS_IMAGE;
  const { TASKFLOW_WEB_IMAGE, ...legacy } = env;
  assert.throws(() => validateProduction(backendOnly, legacy));
  assert.throws(() => validateProduction(backendOnly, legacy, { legacy: true }), /mantenimiento/);
  const gate = ['/etc/nginx/taskflow/maintenance.conf', '/run/taskflow-traffic'];
  backendOnly.proxy.volumes.push(...services.proxy.volumes.filter((v) => gate.includes(v.target)));
  assert.equal(validateProduction(backendOnly, legacy, { legacy: true }), 'tasks.example.org');
  for (const target of [
    ...gate,
    '/etc/nginx/conf.d/default.conf',
    '/etc/nginx/taskflow/web.conf',
    '/etc/nginx/conf.d/web-probe.conf',
  ]) {
    const changed = structuredClone(services);
    changed.proxy.volumes = changed.proxy.volumes.filter((v) => v.target !== target);
    assert.throws(() => validateProduction(changed, env), /mantenimiento/);
    for (const patch of [
      { source: join(temp, 'elsewhere') },
      { read_only: false },
      { type: 'volume' },
    ]) {
      const changed = structuredClone(services);
      Object.assign(
        changed.proxy.volumes.find((v) => v.target === target),
        patch,
      );
      assert.throws(() => validateProduction(changed, env), /mantenimiento/);
    }
  }
  assert.throws(
    () => validateProduction(services, { ...env, TASKFLOW_TRAFFIC_DIR: undefined }),
    /mantenimiento/,
  );
  assert.throws(() => validateProduction(services, env, { legacy: true }));
  for (const option of [
    { ports: [{ target: 8080 }] },
    { environment: { SMTP_PASSWORD: 'secret' } },
    { networks: { edge: {}, services: {} } },
    { build: { context: '.' } },
    { volumes: [{ target: '/run/secrets' }] },
    { read_only: false },
  ]) {
    const altered = structuredClone(services);
    Object.assign(altered.web, option);
    assert.throws(() => validateProduction(altered, env));
  }
  assert.equal(
    validateProduction(services, {
      ...env,
      TASKFLOW_HEALTH_URL: 'https://OPS.example.org:8443/actuator/health',
    }),
    'ops.example.org',
  );
  for (const url of [
    'https://user@tasks.example.org/actuator/health',
    'https://tasks.example.org/actuator/health?target=other',
    'https://tasks.example.org/api/../actuator/health',
    'https://invalid&host/actuator/health',
  ]) {
    assert.throws(() => validateProduction(services, { ...env, TASKFLOW_HEALTH_URL: url }));
  }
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
  for (const edit of [
    ({ api }) => {
      api.environment.SERVER_SSL_ENABLED = 'false';
    },
    ({ notifications }) => {
      notifications.environment.TASKFLOW_API_URL = 'http://api:8080';
    },
    ({ api, notifications }) => {
      api.environment.TASKFLOW_RABBIT_PASSWORD = notifications.environment.TASKFLOW_RABBIT_PASSWORD;
    },
    ({ api }) => {
      api.environment.TASKFLOW_PREVIOUS_SERVICE_KEY = api.environment.TASKFLOW_SERVICE_KEY;
    },
    ({ api }) => {
      api.environment.TASKFLOW_RABBIT_PORT = '5672';
    },
    ({ notifications }) => {
      notifications.environment.TASKFLOW_RABBIT_USER = 'taskflow';
    },
    ({ notifications }) => {
      notifications.environment.TASKFLOW_INTERNAL_CA = '';
    },
  ]) {
    const altered = structuredClone(services);
    edit(altered);
    assert.throws(() => validateProduction(altered, env));
  }
  for (const [field, value] of [
    ['SMTP_AUTH', 'false'],
    ['SMTP_PORT', '465'],
    ['SMTP_HOST', 'https://mail.invalid'],
    ['SMTP_USER', ''],
    ['SMTP_PASSWORD', ''],
    ['TASKFLOW_MAIL_FROM', 'from@example.org,other@example.org'],
  ]) {
    const altered = structuredClone(services);
    altered.notifications.environment[field] = value;
    assert.throws(() => validateProduction(altered, env));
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
  for (const secret of [
    'invalid',
    '!'.repeat(43),
    randomBytes(31).toString('base64'),
    randomBytes(33).toString('base64'),
  ]) {
    const invalid = structuredClone(services);
    invalid.api.environment.TASKFLOW_JWT_SECRET = secret;
    assert.throws(() => validateProduction(invalid, env), /JWT/);
  }
  const unpadded = structuredClone(services);
  unpadded.api.environment.TASKFLOW_JWT_SECRET =
    services.api.environment.TASKFLOW_JWT_SECRET.replace(/=$/, '');
  validateProduction(unpadded, env);
  const sharedMail = structuredClone(services);
  for (const service of [sharedMail.api, sharedMail.notifications]) {
    service.environment.SMTP_PASSWORD = services.api.environment.TASKFLOW_JWT_SECRET;
  }
  assert.throws(() => validateProduction(sharedMail, env), /secretos distintos/);
  const insecure = structuredClone(services);
  insecure.notifications.environment.SMTP_TLS = 'false';
  assert.throws(() => validateProduction(insecure, env));
  for (const service of [services.api, services.notifications]) {
    service.environment.TASKFLOW_SERVICE_KEY = services.api.environment.TASKFLOW_JWT_SECRET;
  }
  assert.throws(() => validateProduction(services, env));
});

test('el ensayo de SMTP usa STARTTLS y credenciales exclusivas para Mailpit en ambas JVM', () => {
  const services = config(['stack', 'smtp'], ['--profile', 'local']);
  const { mail, api, notifications } = services;
  assert.equal(mail.environment.MP_SMTP_REQUIRE_STARTTLS, 'true');
  assert.ok(!mail.environment.MP_SMTP_AUTH_ACCEPT_ANY);
  assert.equal(mail.environment.MP_SMTP_AUTH_FILE, '/run/smtp/auth');
  assert.ok(mail.ports.every((p) => Number(p.target) !== 1025));
  for (const app of [api, notifications]) {
    assert.equal(app.environment.SMTP_HOST, 'mail');
    assert.equal(app.environment.SMTP_AUTH, 'true');
    assert.equal(app.environment.SMTP_TLS, 'true');
    assert.equal(app.environment.TASKFLOW_SMTP_CA, '/run/smtp/ca.pem');
    assert.ok(app.environment.SMTP_PASSWORD === settings.TASKFLOW_LAB_SMTP_PASSWORD);
    assert.ok(app.volumes.some((v) => v.target === '/run/smtp/ca.pem' && v.read_only));
    assert.ok(
      !app.volumes.some(
        (v) => v.target.startsWith('/run/smtp/') && v.target !== '/run/smtp/ca.pem',
      ),
    );
  }
});

test('Mailpit conserva su identidad y rechaza archivos parciales o claves diferentes', () => {
  const folder = join(temp, 'smtp');
  const scripts = join(folder, 'infrastructure', 'ops');
  const local = join(folder, '.local');
  copyTools(scripts);
  mkdirSync(local);
  writeFileSync(join(local, 'stack.env'), '');
  const prepare = () =>
    execFileSync('pwsh', ['-NoProfile', '-File', join(scripts, 'New-LocalMail.ps1')], {
      cwd: folder,
      stdio: 'pipe',
    });
  prepare();
  const path = join(local, 'smtp.env');
  const auth = join(local, 'smtp', 'auth');
  const key = join(local, 'smtp', 'mail-key.pem');
  const password = parseEnv(readFileSync(path, 'utf8')).TASKFLOW_LAB_SMTP_PASSWORD;
  const credentials = readFileSync(auth, 'utf8');
  const original = readFileSync(key);
  assert.ok(password?.length === 44 && credentials.trim() === 'taskflow-lab:' + password);
  prepare();
  assert.ok(original.equals(readFileSync(key)) && credentials === readFileSync(auth, 'utf8'));
  if (process.platform !== 'win32') {
    for (const file of [path, local, join(local, 'smtp')]) {
      assert.equal(statSync(file).mode & 0o077, 0);
    }
  }
  const leaf = join(local, 'smtp', 'mail.pem');
  const cert = readFileSync(leaf);
  chmodSync(leaf, 0o600);
  writeFileSync(leaf, readFileSync(join(local, 'smtp', 'ca.pem')));
  assert.throws(prepare);
  writeFileSync(leaf, cert);
  prepare();
  writeFileSync(path, 'TASKFLOW_LAB_SMTP_PASSWORD=' + secret());
  assert.throws(prepare);
  rmSync(path);
  assert.throws(prepare);
  assert.ok(credentials === readFileSync(auth, 'utf8'));
});
