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
import { verifyWeb } from './release/web-health.mjs';

const digest = (char) => 'sha256:' + char.repeat(64);
const images = {
  api: 'ghcr.io/org/taskflow@' + digest('1'),
  notifications: 'ghcr.io/org/taskflow-notifications@' + digest('2'),
  web: 'ghcr.io/org/taskflow-web@' + digest('3'),
};
const url = 'https://tasks.example.org/actuator/health';
const marker = randomBytes(24).toString('hex');

const bundle = '/main-Zp6bY9nR.js';
const stylesheet = '/styles-Q7XOM446.css';
const index = `<!doctype html><html><head><base href="/">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="stylesheet" href="${stylesheet.slice(1)}" media="print" data-beasties-media="all">
  <noscript><link rel="stylesheet" href="${stylesheet.slice(1)}"></noscript></head>
  <body><app-root></app-root><script src="${bundle.slice(1)}" type="module"></script></body></html>`;
const javascript = 'application/javascript';
const asset = (file) =>
  readFileSync(new URL('../../frontend/taskflow-web/' + file, import.meta.url));
function response(mime, data, status = 200, length = Buffer.byteLength(data)) {
  const headers = `HTTP/1.1 ${status} Response\r\nContent-Type: ${mime}\r\nContent-Length: ${length}\r\n\r\n`;
  return Buffer.concat([Buffer.from(headers), Buffer.from(data)]).toString('base64');
}

const files = {
  '/': response('text/html; charset=utf-8', index),
  '/login': response('text/html', index),
  [stylesheet]: response('text/css', 'html{height:100%}'),
  [bundle]: response(
    javascript,
    'const root = "app-root"; navigator.serviceWorker.register("/sw.js");',
  ),
  '/manifest.webmanifest': response(
    'application/manifest+json',
    asset('public/manifest.webmanifest'),
  ),
  '/sw.js': response('text/javascript', asset('public/sw.js')),
  '/offline.html': response('text/html', asset('public/offline.html')),
  '/offline.js': response(javascript, asset('public/offline.js')),
  '/drafts.js': response(javascript, asset('src/pwa/drafts.js')),
  '/icons/taskflow-192.png': response('image/png', asset('public/icons/taskflow-192.png')),
  '/icons/taskflow-512.png': response('image/png', asset('public/icons/taskflow-512.png')),
};

function fixture() {
  const replies = { ...files };
  const containers = { api: 'a'.repeat(64), notifications: 'b'.repeat(64), web: 'c'.repeat(64) };
  const expected = {
    [images.api]: digest('c'),
    [images.notifications]: digest('d'),
    [images.web]: digest('f'),
  };
  const actual = {
    [containers.api]: 'running|healthy|' + expected[images.api],
    [containers.notifications]: 'running|healthy|' + expected[images.notifications],
    [containers.web]: 'running|healthy|' + expected[images.web],
  };
  const consumers = [
    { queue_name: 'taskflow.notifications', active: true, channel_pid: '<pid.1>' },
  ];
  const channels = [{ pid: '<pid.1>', user: 'taskflow-consumer', vhost: '/' }];
  const calls = [];
  const compose = (...args) => {
    calls.push(args);
    if (args.slice(0, 3).join(' ') === 'exec -T proxy') {
      const data = replies[args.at(-2)];
      if (typeof data !== 'string') throw new Error(marker);
      return data.replace(/.{76}/g, '$&\n').trim();
    }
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
  return { containers, expected, actual, consumers, channels, calls, options, replies };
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

test('comprueba las tres imágenes locales, estados, suscripción y URL antes de confirmar', async () => {
  const { options, calls } = fixture();
  await verifyRelease(options);
  assert.deepEqual(
    calls.filter(([kind]) => kind === 'probe'),
    [['probe', url]],
  );
  assert.equal(calls.filter(([kind]) => kind === 'image').length, 3);
  assert.equal(calls.filter(([kind]) => kind === 'container').length, 3);
});

test('un contenedor ausente, duplicado, sin salud o con otra imagen bloquea el despliegue', async () => {
  for (const service of ['api', 'notifications', 'web']) {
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

test('reintenta un arranque incompleto y vuelve a comprobar la versión antes de darla por disponible', async () => {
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
  assert.equal(calls.filter(([kind]) => kind === 'container').length, 9);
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
    ...['', ' ', undefined, null, '--format', 'bad ref'].map((web) => ({
      images: { ...images, web },
    })),
    { ca: '' },
    { ca: Buffer.alloc(0) },
  ]) {
    await assert.rejects(verifyRelease({ ...options, ...invalid }));
  }
  assert.deepEqual(calls, []);
});

test('comprueba Angular y los archivos públicos de la PWA a través del proxy local', async () => {
  const { options, calls } = fixture();
  await verifyRelease({ ...options, publish: () => calls.push(['start-proxy']) });
  const web = calls.filter((args) => args[2] === 'proxy');
  assert.deepEqual(web.map((args) => args.at(-2)).sort(), Object.keys(files).sort());
  assert.ok(calls.findIndex(([kind]) => kind === 'start-proxy') < calls.indexOf(web[0]));
  for (const args of web) {
    assert.equal(args.slice(0, 3).join(' '), 'exec -T proxy');
    assert.equal(args.at(-1), '5');
    const command = args.find((arg) => arg.includes('http://127.0.0.1:8081'));
    assert.match(command, /curl -q .*--noproxy '\*'/);
    assert.match(command, /--max-time "\$2"/);
    assert.doesNotMatch(command, /--location|-L\b/);
    assert.ok(!args.slice(0, -2).join(' ').includes(bundle));
  }
});

test('permite recuperar una versión anterior sin imagen web', async () => {
  const { options, calls } = fixture();
  await verifyRelease({
    ...options,
    images: { api: images.api, notifications: images.notifications },
  });
  assert.equal(calls.filter(([kind]) => kind === 'container').length, 2);
  assert.ok(!calls.some((args) => args[2] === 'proxy'));
  assert.ok(calls.some(([kind]) => kind === 'probe'));
});

test('rechaza redirecciones, respuestas incompletas y contenido equivocado sin revelar cuerpos', async () => {
  const manifest = JSON.parse(asset('public/manifest.webmanifest'));
  for (const [path, data] of [
    ['/', response('text/html', index, 302)],
    ['/', response('text/html', index, 404)],
    ['/', response('text/html', index, 200, 9000)],
    ['/', response('text/html', index.replaceAll('app-root', 'another-app'))],
    ['/', response('text/html', index.replace('type="module"', 'type="text/plain"'))],
    ['/', response('text/html', index.replace('/manifest.webmanifest', '/other'))],
    ['/login', response('text/html', index, 503)],
    ['/login', response('text/html', index.replace('app-root', 'another-app'))],
    ['/', response('text/html', index.replaceAll('rel="stylesheet"', 'rel="preload"'))],
    [stylesheet, response('text/css', index)],
    [stylesheet, response('text/html', index)],
    [stylesheet, response('text/css', 'not css')],
    [stylesheet, response('text/css', 'html{height:100%}', 404)],
    [bundle, response('text/html', index)],
    [bundle, response(javascript, index)],
    [bundle, response(javascript, marker)],
    [bundle, response(javascript, 'app-root', 404)],
    ['/sw.js', response(javascript, index)],
    ['/sw.js', response(javascript, 'console.log("ok")')],
    ['/manifest.webmanifest', response('text/html', JSON.stringify(manifest))],
    ['/manifest.webmanifest', response('application/manifest+json', marker)],
    ...[{ name: 'Other' }, { start_url: 'https://invalid.test' }, { icons: [] }].map((bad) => [
      '/manifest.webmanifest',
      response('application/manifest+json', JSON.stringify({ ...manifest, ...bad })),
    ]),
    ['/offline.html', response('text/html', index)],
    ['/offline.js', response(javascript, index)],
    ['/drafts.js', undefined],
    ['/icons/taskflow-512.png', files['/icons/taskflow-192.png']],
    ['/icons/taskflow-192.png', response('image/png', marker)],
  ]) {
    const { options, replies } = fixture();
    replies[path] = data;
    await assert.rejects(
      verifyRelease(options),
      (error) => /web/i.test(error.message) && !error.stack.includes(marker) && !error.cause,
      path,
    );
  }
});

test('un índice manipulado no puede dirigir la comprobación a otro destino', async () => {
  for (const path of [
    'https://other.test/main-12345678.js',
    '../main-12345678.js',
    'main-12345678.js?' + marker,
    'main-$(id).js',
    '/api/main-12345678.js',
  ]) {
    const { options, replies, calls } = fixture();
    replies['/'] = response('text/html', index.replace(bundle.slice(1), path));
    await assert.rejects(verifyRelease(options), /web/i);
    assert.deepEqual(
      calls.filter((args) => args[2] === 'proxy').map((args) => args.at(-2)),
      ['/'],
    );
  }
});

test('rechaza estilos externos o ambiguos sin consultar la ruta que declara la página', () => {
  for (const path of [
    '//external.test/styles-Q7XOM446.css',
    '../styles-Q7XOM446.css',
    'styles-Q7XOM446.css?q',
    'styles-XXXXXXXX.css',
  ]) {
    const { options, replies, calls } = fixture();
    replies['/'] = replies['/login'] = response(
      'text/html',
      index.replace(stylesheet.slice(1), path),
    );
    assert.throws(() => verifyWeb(options.compose), /web/i);
    assert.deepEqual(
      calls.filter((args) => args[2] === 'proxy').map((args) => args.at(-2)),
      ['/'],
    );
  }
});

test('un fallo pasajero de la PWA repite las tres comprobaciones sin arrancar otro proxy', async () => {
  const { options, calls } = fixture();
  let probes = 0;
  const compose = (...args) => {
    if (args.at(-2) === '/sw.js' && ++probes === 1) throw new Error(marker);
    return options.compose(...args);
  };
  let published = 0;
  await verifyRelease({ ...options, compose, attempts: 2, publish: () => published++ });
  assert.equal(published, 1);
  assert.equal(probes, 2);
  assert.equal(calls.filter(([kind]) => kind === 'container').length, 6);
});

test('la comprobación interna tampoco expone errores de transporte ni JSON al usarse directamente', () => {
  for (const data of [undefined, response('application/manifest+json', marker)]) {
    const { replies, options } = fixture();
    replies['/manifest.webmanifest'] = data;
    assert.throws(
      () => verifyWeb(options.compose, 5000),
      (error) => /web/i.test(error.message) && !error.stack.includes(marker) && !error.cause,
    );
  }
});
