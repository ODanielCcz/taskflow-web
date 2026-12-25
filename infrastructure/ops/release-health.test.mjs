import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { healthHost, verifyRelease } from './release/health.mjs';

const digest = (char) => 'sha256:' + char.repeat(64);
const images = {
  api: 'ghcr.io/org/taskflow@' + digest('1'),
  notifications: 'ghcr.io/org/taskflow-notifications@' + digest('2'),
};
const url = 'https://tasks.example.org/actuator/health';
const marker = randomBytes(24).toString('hex');

function fixture() {
  const containers = { api: 'a'.repeat(64), notifications: 'b'.repeat(64) };
  const expected = { [images.api]: digest('c'), [images.notifications]: digest('d') };
  const actual = {
    [containers.api]: 'running|healthy|' + expected[images.api],
    [containers.notifications]: 'running|healthy|' + expected[images.notifications],
  };
  const consumers = [
    { queue_name: 'taskflow.notifications', active: true, channel_pid: '<pid.1>' },
  ];
  const channels = [{ pid: '<pid.1>', user: 'taskflow-consumer', vhost: '/' }];
  const calls = [];
  const compose = (...args) => {
    calls.push(args);
    if (args[0] === 'ps' && args.includes('--quiet')) return containers[args.at(-1)] + '\n';
    if (
      args.slice(0, 5).join(' ') === 'exec -T broker rabbitmqctl -q' &&
      args.at(-1) === '--formatter=json'
    ) {
      if (args.slice(5, -1).join(' ') === 'list_consumers -p /') return JSON.stringify(consumers);
      if (args.slice(5, -1).join(' ') === 'list_channels pid user vhost')
        return JSON.stringify(channels);
    }
    throw new Error(marker);
  };
  const docker = (...args) => {
    calls.push(args);
    const request = args.slice(0, -1).join(' ');
    if (request === 'image inspect --format {{.Id}}') return expected[args.at(-1)];
    if (
      request === 'container inspect --format {{.State.Status}}|{{.State.Health.Status}}|{{.Image}}'
    )
      return actual[args.at(-1)];
    throw new Error(marker);
  };
  const probe = async (target) => {
    calls.push(['probe', target]);
    return target === url;
  };
  const options = { compose, docker, images, url, probe, attempts: 1, retryMs: 0 };
  return { containers, expected, actual, consumers, channels, calls, options };
}

test('el destino HTTPS exige la ruta exacta sin credenciales, parámetros ni redirecciones de ruta', async () => {
  assert.equal(healthHost(url), 'tasks.example.org');
  assert.equal(healthHost('https://OPS.example.org:8443/actuator/health'), 'ops.example.org');
  for (const invalid of [
    undefined,
    'http://example.org/actuator/health',
    'https://a:b@example.org/actuator/health',
    'https://example.org:0/actuator/health',
    'https://example.org/api/../actuator/health',
    'https://-bad.domain/actuator/health',
    url + '?q=' + marker,
    url + '#fragment',
    url + '/',
  ]) {
    const { options, calls } = fixture();
    assert.throws(() => healthHost(invalid), /TASKFLOW_HEALTH_URL/);
    await assert.rejects(verifyRelease({ ...options, url: invalid }), /TASKFLOW_HEALTH_URL/);
    assert.equal(calls.length, 0);
  }
});

test('comprueba ambas imágenes locales, estados, suscripción y URL antes de confirmar', async () => {
  const { options, calls } = fixture();
  await verifyRelease(options);
  assert.deepEqual(
    calls.filter(([kind]) => kind === 'probe'),
    [['probe', url]],
  );
  assert.equal(calls.filter(([kind]) => kind === 'image').length, 2);
  assert.equal(calls.filter(([kind]) => kind === 'container').length, 2);
});

test('un contenedor ausente, duplicado, sin salud o con otra imagen bloquea el despliegue', async () => {
  for (const service of ['api', 'notifications']) {
    for (const failure of ['missing', 'duplicate', 'starting', 'stopped', 'stale', 'empty']) {
      const { options, calls, containers, expected, actual } = fixture();
      const id = containers[service];
      if (failure === 'missing') containers[service] = '';
      if (failure === 'duplicate') containers[service] += '\n' + 'e'.repeat(64);
      if (failure === 'starting') actual[id] = actual[id].replace('healthy', 'starting');
      if (failure === 'stopped') actual[id] = actual[id].replace('running', 'exited');
      if (failure === 'stale') actual[id] = 'running|healthy|' + digest('e');
      if (failure === 'empty') {
        expected[images[service]] = '';
        actual[id] = 'running|healthy|';
      }
      await assert.rejects(verifyRelease(options), new RegExp(service));
      assert.ok(!calls.some(([kind]) => kind === 'probe'));
    }
  }
});

test('la suscripción activa de la cola correcta debe pertenecer al canal de Notificaciones', async () => {
  for (const failure of ['missing', 'inactive', 'another', 'user', 'vhost', 'pid', 'unknown']) {
    const { options, consumers, channels } = fixture();
    if (failure === 'missing') consumers.length = 0;
    if (failure === 'inactive') consumers[0].active = false;
    if (failure === 'another') consumers[0].queue_name += '.dead';
    if (failure === 'user') channels[0].user = 'taskflow-publisher';
    if (failure === 'vhost') channels[0].vhost = '/other';
    if (failure === 'pid') channels[0].pid = '<pid.2>';
    if (failure === 'unknown') {
      delete consumers[0].channel_pid;
      delete channels[0].pid;
    }
    await assert.rejects(verifyRelease(options), /RabbitMQ/);
  }
});

test('reintenta un arranque incompleto y vuelve a comprobar la pareja antes de darla por disponible', async () => {
  const { options, calls, consumers } = fixture();
  const compose = (...args) => {
    if (args.includes('list_consumers')) {
      consumers[0].active = calls.some((call) => call.includes('list_consumers'));
    }
    return options.compose(...args);
  };
  let attempts = 0;
  const probe = () => ++attempts === 2;
  await verifyRelease({ ...options, compose, probe, attempts: 3 });
  assert.equal(attempts, 2);
  assert.equal(calls.filter(([kind]) => kind === 'container').length, 6);
});

test('acota los reintentos y descarta errores privados de Docker, RabbitMQ y del servidor', async () => {
  for (const stage of ['docker', 'rabbit', 'probe', 'status']) {
    const { options } = fixture();
    let attempts = 0;
    const fail = () => {
      attempts++;
      throw new Error(marker);
    };
    const compose = (...args) => {
      if (!args.includes('list_consumers')) return options.compose(...args);
      attempts++;
      return marker;
    };
    const inconclusive = () => {
      attempts++;
      return { status: 'UP' };
    };
    const overrides =
      stage === 'docker'
        ? { docker: fail }
        : stage === 'rabbit'
          ? { compose }
          : { probe: stage === 'probe' ? fail : inconclusive };
    await assert.rejects(
      verifyRelease({ ...options, ...overrides, attempts: 2 }),
      (error) => !error.stack.includes(marker) && !error.cause,
    );
    assert.equal(attempts, 2);
  }
});

test('la petición real verifica CA y SAN, exige 200 JSON UP y no sigue redirecciones', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'taskflow-release-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tls = join(directory, 'tls');
  execFileSync(
    'pwsh',
    [
      '-NoProfile',
      '-NonInteractive',
      '-File',
      fileURLToPath(new URL('./New-InternalTls.ps1', import.meta.url)),
      '-Directory',
      tls,
    ],
    { stdio: 'pipe' },
  );
  const pem = (name) => readFileSync(join(tls, name + '.pem'));
  const ca = pem('ca');
  let scenario = 'ok';
  const requests = [];
  const server = createServer({ key: pem('api-key'), cert: pem('api') }, (req, res) => {
    requests.push(req.url);
    res.setHeader('Content-Type', 'application/vnd.spring-boot.actuator.v3+json;charset=UTF-8');
    if (scenario === 'redirect') {
      res.writeHead(302, { Location: '/different' });
    }
    if (scenario === 'stall') return;
    if (scenario === 'partial') return res.write('{');
    if (scenario === 'status') res.statusCode = 503;
    if (scenario === 'type') res.setHeader('Content-Type', 'text/plain');
    if (scenario === 'malformed') return res.end(marker);
    if (scenario === 'down') return res.end('{"status":"DOWN"}');
    if (scenario === 'nested') return res.end('{"other":{"status":"UP"}}');
    if (scenario === 'oversized') return res.end(' '.repeat(65536) + '{"status":"UP"}');
    res.end('{"status":"UP"}');
  });
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const target = 'https://127.0.0.1:' + server.address().port + '/actuator/health';
  const options = { ...fixture().options, probe: undefined, url: target, ca };
  await verifyRelease(options);
  await assert.rejects(verifyRelease({ ...options, ca: undefined }), /HTTPS/);
  assert.deepEqual(requests, ['/actuator/health']);
  for (scenario of [
    'redirect',
    'status',
    'type',
    'malformed',
    'down',
    'nested',
    'oversized',
    'stall',
    'partial',
  ]) {
    const timeoutMs = ['stall', 'partial'].includes(scenario) ? 200 : 2000;
    await assert.rejects(
      verifyRelease({ ...options, timeoutMs }),
      (error) => error.message.includes('HTTPS') && !error.stack.includes(marker),
    );
  }
  assert.ok(requests.every((path) => path === '/actuator/health'));
  server.setSecureContext({ key: pem('broker-key'), cert: pem('broker') });
  scenario = 'ok';
  await assert.rejects(verifyRelease(options), /HTTPS/);
});

test('rechaza límites inválidos y referencias incompletas antes de consultar Docker', async () => {
  const { options, calls } = fixture();
  for (const invalid of [
    { attempts: 0 },
    { attempts: 1.5 },
    { attempts: Infinity },
    { attempts: 21 },
    { retryMs: -1 },
    { retryMs: 30001 },
    { timeoutMs: 0 },
    { timeoutMs: 30001 },
    { images: { api: images.api } },
    { images: { ...images, notifications: '--format' } },
    { ca: '' },
    { ca: Buffer.alloc(0) },
  ]) {
    await assert.rejects(verifyRelease({ ...options, ...invalid }));
  }
  assert.deepEqual(calls, []);
});
