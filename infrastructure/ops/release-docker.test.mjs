import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  composeRelease,
  environment,
  isolateProject,
  checkDatabaseAccess,
} from './release/docker.mjs';

const legacy = { api: 'local-api', notifications: 'local-worker' };
const images = { ...legacy, web: 'local-web' };
const url = 'https://example.test/actuator/health';
test('el proceso de Compose no hereda los secretos, perfiles ni paquetes de otro contexto', () => {
  const env = environment(
    {
      HOME: '/home/test',
      COMPOSE_PROJECT_NAME: 'foreign',
      COMPOSE_PROFILES: 'local',
      SMTP_HOST: 'mail',
      TASKFLOW_JWT_SECRET: 's',
      TASKFLOW_WEB_IMAGE: 'from-another-deployment',
      GRAFANA_PORT: '123',
      TLS_DIR: 'secret',
      HTTPS_BIND: 'x',
      GITHUB_TOKEN: 's',
      GH_TOKEN: 'secret',
      DOCKER_CONFIG: '/private',
      PATH: '/bin',
    },
    images,
    '/srv/security',
  );
  assert.deepEqual(env, {
    HOME: '/home/test',
    DOCKER_CONFIG: '/private',
    PATH: '/bin',
    DOCKER_HOST: 'unix:///var/run/docker.sock',
    COMPOSE_PARALLEL_LIMIT: '1',
    TASKFLOW_IMAGE: 'local-api',
    TASKFLOW_NOTIFICATIONS_IMAGE: 'local-worker',
    TASKFLOW_WEB_IMAGE: 'local-web',
    TASKFLOW_SECURITY_DIR: '/srv/security',
  });
});
function site(bad = '', references = images) {
  const log = [];
  const docker = (...args) => {
    const line = args.join(' ');
    log.push(line);
    if (bad && line.includes(bad)) throw new Error('SECRET');
    if (args[0] === 'image') return 'sha256:' + 'a'.repeat(64);
    if (args[0] === 'container') return 'running|healthy|sha256:' + 'a'.repeat(64);
    if (line.includes('ps --all --quiet')) return '0'.repeat(64);
    if (line.includes('psql'))
      return JSON.stringify({
        database: line.includes('notifications-db') ? 'notifications' : 'taskflow',
        primary: true,
        paired: false,
        migrated: false,
        empty: true,
      });
    if (line.includes('list_consumers'))
      return '[{"queue_name":"taskflow.notifications","active":true,"channel_pid":"fake"}]';
    if (line.includes('list_channels'))
      return '[{"pid":"fake","user":"taskflow-consumer","vhost":"/"}]';
    return '';
  };
  const stack = composeRelease({
    docker,
    args: ['-p', 'test'],
    images: references,
    url,
    install: () => log.push('mount'),
    gate: { close: () => log.push('close'), open: () => log.push('open') },
    transfer: async () => log.push('transfer'),
    checkAccess: () => log.push('login'),
    verification: {
      attempts: 1,
      probe: async () => {
        log.push('https');
        return true;
      },
    },
  });
  return { log, stack };
}
test('el corte comprueba la versión bajo mantenimiento y conserva los volúmenes si la web falla', async () => {
  const { log, stack } = site();
  await stack.prepare(true);
  await stack.stop();
  await stack.start();
  await assert.rejects(stack.verify(), /web/i);
  const starts = log.filter((line) => line.includes(' up '));
  assert.ok(starts.every((line) => line.includes('--no-build') && line.includes('--pull never')));
  assert.ok(starts[0].endsWith(' db notifications-db') && starts[0].includes('--no-recreate'));
  assert.ok(starts.at(-1).endsWith(' proxy'));
  for (const unit of ['loki', 'tempo', 'otel-collector', 'grafana', 'prometheus blackbox']) {
    assert.ok(
      starts.some((line) => line.endsWith('--force-recreate ' + unit)),
      unit,
    );
  }
  const ordered = [
    /pull api notifications web/,
    /stop .+ proxy$/,
    /stop .+ notifications$/,
    /stop .+ api$/,
    /stop .+ web$/,
    /up .+ db notifications-db$/,
    /^transfer$/,
    /up .+ broker$/,
    /up .+ api$/,
    /up .+ notifications$/,
    /up .+ web$/,
    /list_consumers/,
    /up .+ proxy$/,
    /exec -T proxy /,
  ];
  let index = -1;
  for (const re of ordered) {
    const next = log.findIndex((line) => re.test(line));
    assert.ok(next > index, String(re));
    index = next;
  }
  assert.ok(!log.includes('open'));
  assert.ok(log.indexOf('close') < log.findIndex((line) => line.includes(' stop ')));
  assert.ok(!log.some((line) => / down |--volumes/.test(line)));
});
test('una reversión utiliza únicamente imágenes locales y un corte intenta detener a los dos escritores aunque falle el proxy', async () => {
  const { log, stack } = site('stop -t 60 proxy');
  await stack.prepare(false);
  assert.ok(!log.some((line) => line.includes('pull')));
  assert.ok(log.some((line) => line.endsWith(' local-worker')));
  assert.ok(log.some((line) => line.endsWith(' local-web')));
  await assert.rejects(async () => stack.stop());
  assert.ok(log.some((line) => line.includes('stop -t 60 api')));
  assert.ok(log.some((line) => line.includes('stop -t 60 web')));
});
test('sin suscripción el proxy no llega a abrirse', async () => {
  const { log, stack } = site('list_consumers');
  await assert.rejects(stack.verify());
  assert.ok(!log.some((line) => line.endsWith(' proxy') || line === 'https'));
});

test('el cierre de emergencia se limita al proxy, las dos JVM y la web del proyecto y confirma su parada', () => {
  for (const fails of [false, true]) {
    const stopped = [];
    const services = ['proxy', 'notifications', 'api', 'web'];
    const ids = services.map((_, i) => String(i + 1).repeat(64));
    function docker(...args) {
      if (args[0] === 'stop') {
        stopped.push(args.at(-1));
        return '';
      }
      assert.ok(args.includes('label=com.docker.compose.project=test-lab'));
      const name = services.find((s) => args.includes('label=com.docker.compose.service=' + s));
      assert.ok(name);
      const id = ids[services.indexOf(name)];
      return stopped.includes(id) && !(fails && name === 'api') ? '' : id;
    }
    if (fails) assert.throws(() => isolateProject(docker, 'test-lab', () => stopped.push('gate')));
    else isolateProject(docker, 'test-lab', () => stopped.push('gate'));
    assert.deepEqual(stopped, ['gate', ...ids]);
  }
});

test('deploy y recuperación usan el mismo socket local aunque cambie DOCKER_CONFIG', () => {
  const host = 'unix:///run/user/500/docker.sock';
  for (const dir of ['/opt/runner/.docker', '/tmp/config']) {
    const e = environment(
      { DOCKER_HOST: host, DOCKER_CONFIG: dir, DOCKER_CONTEXT: 'remote' },
      images,
      '/srv/tls',
    );
    assert.equal(e.DOCKER_HOST, host);
    assert.ok(!('DOCKER_CONTEXT' in e));
  }
  for (const value of ['tcp://foreign:2376', 'ssh://other', 'unix://relative']) {
    assert.throws(() => environment({ DOCKER_HOST: value }, images, '/srv/tls'));
  }
});

test('comprueba ambas claves por TCP sin imprimirlas ni pasarlas como argumentos', () => {
  const id = 'a'.repeat(64);
  const api = { environment: { SPRING_DATASOURCE_PASSWORD: 'secret-a' } };
  const notifications = { environment: { SPRING_DATASOURCE_PASSWORD: 'secret-b' } };
  const config = { api, notifications };
  const seen = [];
  const run = (password, ...args) => {
    assert.ok(!args.join(' ').includes(password));
    assert.ok(args.includes('PGPASSWORD'));
    seen.push([password, args[args.indexOf('-h') + 1]]);
    return '1';
  };
  checkDatabaseAccess(() => id, run, config);
  assert.deepEqual(seen, [
    ['secret-a', 'db'],
    ['secret-b', 'notifications-db'],
  ]);
  assert.throws(
    () =>
      checkDatabaseAccess(
        () => id,
        () => {
          throw new Error('secret-a');
        },
        config,
      ),
    /PostgreSQL/,
  );
  assert.throws(() => checkDatabaseAccess(() => '', run, config));
});

test('solo una recuperación heredada puede utilizar dos imágenes', async () => {
  const env = environment({ TASKFLOW_WEB_IMAGE: 'unrelated' }, legacy, '/srv/security');
  assert.ok(!Object.hasOwn(env, 'TASKFLOW_WEB_IMAGE'));
  const { log, stack } = site('', legacy);
  assert.throws(() => stack.prepare(true), /web/i);
  assert.equal(log.length, 0);
  stack.prepare(false);
  stack.stop();
  await stack.start();
  await stack.verify();
  assert.ok(log.includes('https'));
  assert.ok(!log.some((line) => / web$|exec -T proxy | pull /.test(line)));
});

test('rechaza una imagen web vacía o ausente en la caché antes del corte', () => {
  for (const web of ['', ' ', undefined, null, '--format']) {
    assert.throws(() => site('', { ...legacy, web }).stack.prepare(false));
  }
  for (const pull of [false, true]) {
    const { stack, log } = site(' local-web');
    assert.throws(() => stack.prepare(pull));
    assert.ok(!log.includes('close') && !log.some((line) => line.includes(' stop ')));
  }
});
