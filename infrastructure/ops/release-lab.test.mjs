import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { normalize } from 'node:path';
import { test } from 'node:test';
import { imageSet, rehearsalOptions } from './lab/release-images.mjs';
import { checkClosed, checkWeb, startSession } from './lab/release-probe.mjs';

const originals = {
  api: 'taskflow:local',
  notifications: 'taskflow-notifications:local',
  web: 'taskflow-web:local',
};

function builds(verified, { failAt, manifestIds = false } = {}) {
  const calls = [];
  const project = 'taskflow-release-' + randomUUID();
  const images = new Map();
  const id = (ref) => 'sha256:' + createHash('sha256').update(ref).digest('hex');
  if (verified) for (const ref of Object.values(originals)) images.set(ref, id(ref));
  function docker(args, input) {
    const ref = args.at(-1);
    if (args[0] === 'build') {
      const tag = args[args.indexOf('-t') + 1];
      assert.ok(tag.startsWith(project + ':'));
      assert.equal(args[args.indexOf('--network') + 1], 'none');
      assert.ok(args.includes('--pull=false'));
      calls.push({ args, input });
      if (calls.length === failAt) throw new Error('Falló la compilación simulada.');
      images.set(tag, id(tag));
      return manifestIds ? id('manifest-' + tag) : images.get(tag);
    }
    if (args[1] === 'inspect') return images.get(ref);
    assert.deepEqual(args, ['image', 'rm', ref]);
    assert.ok(ref.startsWith(project + ':'));
    images.delete(ref);
    return '';
  }
  const set = imageSet({ root: '/source', project, verified, docker });
  return { set, calls, images };
}

test('el navegador es optativo en los dos modos de ensayo y cada opción se admite una sola vez', () => {
  assert.deepEqual(rehearsalOptions([]), { verified: false, browser: false });
  assert.deepEqual(rehearsalOptions(['--verified-images']), { verified: true, browser: false });
  assert.deepEqual(rehearsalOptions(['--browser']), { verified: false, browser: true });
  assert.deepEqual(rehearsalOptions(['--browser', '--verified-images']), {
    verified: true,
    browser: true,
  });
  for (const args of [
    ['--verified'],
    ['--verified-images', 'another'],
    ['--verified-images=true'],
    ['--browser', '--browser'],
    ['--verified-images', '--verified-images'],
    ['--browser', 'https://external.test'],
  ]) {
    assert.throws(() => rehearsalOptions(args));
  }
});

test('solo deriva B y la web rota de las imágenes verificadas, que conserva al limpiar', () => {
  const { set, calls, images } = builds(true);
  const before = new Map(images);
  const { a, b, broken } = set.build();
  assert.deepEqual(a, originals);
  assert.equal(calls.length, 4);
  for (const [service, ref] of Object.entries(a)) {
    assert.notEqual(a[service], b[service]);
    assert.ok(calls.some(({ input }) => input.startsWith('FROM ' + ref + '\n')));
  }
  assert.deepEqual(broken, { ...b, web: broken.web });
  assert.notEqual(broken.web, b.web);
  assert.ok(calls.some(({ input }) => input.includes('taskflow-lab-version')));
  const webFault = calls.find(({ input }) => input.startsWith('FROM ' + b.web + '\n'));
  assert.match(webFault.input, /main-\*\.js/);
  set.check();
  set.cleanup();
  assert.deepEqual(images, before);
});

test('sin bandera compila los tres artefactos locales y retira solo sus propias etiquetas', () => {
  const { set, calls, images } = builds(false);
  const { a } = set.build();
  assert.equal(calls.length, 7);
  assert.equal(Object.keys(a).length, 3);
  const base = calls.filter(({ input }) => !input).map(({ args }) => args.at(-1));
  assert.deepEqual(
    base,
    [
      '/source/backend/taskflow-api',
      '/source/backend/taskflow-notifications',
      '/source/frontend/taskflow-web',
    ].map(normalize),
  );
  assert.ok(
    calls.some(({ args }) =>
      args.includes(normalize('/source/frontend/taskflow-web/Dockerfile.release')),
    ),
  );
  set.cleanup();
  assert.equal(images.size, 0);
});

test('detecta cambios de identidad y deja intacta una etiqueta reasignada', () => {
  const { set, images } = builds(true);
  const { b } = set.build();
  images.set(b.web, 'sha256:' + 'f'.repeat(64));
  assert.throws(set.check);
  assert.throws(set.cleanup);
  assert.deepEqual([...images.keys()].sort(), [...Object.values(originals), b.web].sort());
});

test('las tres imágenes verificadas deben existir antes de crear cualquier derivada', () => {
  const { set, calls, images } = builds(true);
  images.delete(originals.web);
  assert.throws(set.build, /Falta una imagen local/);
  assert.equal(calls.length, 0);
  set.cleanup();
  assert.deepEqual([...images.keys()], [originals.api, originals.notifications]);
});

test('usa la identidad local aun si el constructor imprime el digest de manifiesto y limpia ante fallos parciales', () => {
  const { set, images } = builds(true, { manifestIds: true, failAt: 3 });
  const before = new Map(images);
  assert.throws(set.build, /compilación simulada/);
  assert.equal(images.size, before.size + 2);
  set.check();
  set.cleanup();
  assert.deepEqual(images, before);
});

const browserHeaders = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'content-security-policy': "default-src 'none'; script-src 'self'; frame-ancestors 'none'",
};

function web(version, brokenPath) {
  const marker = version === 'B' ? '<meta name="taskflow-lab-version" content="B">' : '';
  const page =
    '<html><head>' +
    marker +
    '<link rel="stylesheet" href="styles-Q7XOM446.css"></head>' +
    '<body><app-root></app-root><script src="main-GGKC6JEV.js" type="module"></script></body></html>';
  const resources = {
    '/login': ['text/html', page],
    '/offline.html': ['text/html', '<html lang="es"><body>Sin conexión</body></html>'],
    '/main-GGKC6JEV.js': ['application/javascript', 'bootstrap()'],
    '/styles-Q7XOM446.css': ['text/css', 'body{}'],
    '/manifest.webmanifest': [
      'application/manifest+json',
      '{"name":"TaskFlow","start_url":"/inicio"}',
    ],
    '/sw.js': ['application/javascript', 'self.addEventListener("fetch",fn)'],
  };
  return async (path) => {
    if (!Object.hasOwn(resources, path)) return { status: 404 };
    const [type, body] = resources[path];
    return {
      status: path === brokenPath ? 404 : 200,
      headers: { ...browserHeaders, 'content-type': type },
      body,
    };
  };
}

test('distingue A y B por el documento y exige los activos Angular y PWA en cada vuelta', async () => {
  const a = await checkWeb(web('A'), 'A');
  assert.equal(a.main, '/main-GGKC6JEV.js');
  await checkWeb(web('B'), 'B');
  await assert.rejects(checkWeb(web('A'), 'B'));
  await assert.rejects(checkWeb(web('B'), 'A'));
  for (const path of [a.main, '/styles-Q7XOM446.css', '/manifest.webmanifest', '/sw.js']) {
    await assert.rejects(checkWeb(web('B', path), 'B'));
  }
  for (const type of ['text/html', 'application/javascript-invalid', 'application/javascript']) {
    const response = async (path) =>
      path !== a.main
        ? web('A')(path)
        : {
            status: 200,
            headers: { 'content-type': type },
            body: type === 'application/javascript' ? '<html>SPA</html>' : 'bootstrap()',
          };
    await assert.rejects(checkWeb(response, 'A'));
  }
});

test('el ensayo HTTPS exige las cabeceras del login y de la página sin conexión', async () => {
  for (const path of ['/login', '/offline.html']) {
    for (const header of Object.keys(browserHeaders)) {
      const serve = web('A');
      await assert.rejects(
        checkWeb(async (url) => {
          const response = await serve(url);
          if (url === path) delete response.headers[header];
          return response;
        }, 'A'),
        header,
      );
    }
  }
});

test('un módulo o estilo ausente con guiones en el nombre debe devolver 404 en lugar del índice', async () => {
  for (const missing of ['/absent/chunk-AB_D-X12.js', '/absent/styles-AB_D-X12.css']) {
    const request = web('A');
    await assert.rejects(checkWeb((path) => request(path === missing ? '/login' : path), 'A'));
  }
});

test('el cierre de tráfico debe cubrir la SPA, sus activos y la API antes de confirmar', async () => {
  const main = '/main-GGKC6JEV.js';
  const styles = '/styles-Q7XOM446.css';
  for (const visible of [
    '/',
    '/login',
    main,
    styles,
    '/manifest.webmanifest',
    '/sw.js',
    '/api/users/me',
    '/api/auth/login',
  ]) {
    await assert.rejects(
      checkClosed(
        async (path) => ({
          status: path === visible ? 200 : 503,
          headers: browserHeaders,
        }),
        { main, styles },
      ),
    );
  }
  await assert.rejects(checkClosed(async () => ({ status: 503, headers: {} }), { main, styles }));
  await checkClosed(async () => ({ status: 503, headers: browserHeaders }), { main, styles });
});

test('la misma sesión de navegador rota la cookie sin repetir la contraseña y se elimina al terminar', async () => {
  const id = randomUUID();
  const calls = [];
  let cookie;
  let token;
  async function request(path, { method = 'GET', headers = {}, body } = {}) {
    calls.push(path);
    if (path === '/api/auth/register') return { status: 201, body: JSON.stringify({ id }) };
    if (path === '/api/users/me') {
      assert.ok(headers.Authorization === 'Bearer ' + token);
      if (method === 'DELETE') return { status: 204 };
      return { status: 200, body: JSON.stringify({ id }) };
    }
    assert.equal(headers['X-TaskFlow-Web'], '1');
    if (path === '/api/auth/refresh') {
      assert.ok(headers.Cookie === cookie);
      assert.ok(!body?.password);
    }
    cookie = '__Host-taskflow=' + randomUUID().replaceAll('-', '') + '0123456789a';
    token = randomUUID();
    return {
      status: 200,
      headers: { 'set-cookie': [cookie + '; Path=/; Secure; HttpOnly; SameSite=Strict'] },
      body: JSON.stringify({ accessToken: token }),
    };
  }
  const session = await startSession(request);
  await session.renew();
  await session.renew();
  await session.remove();
  assert.deepEqual(calls, [
    '/api/auth/register',
    '/api/auth/login',
    '/api/users/me',
    '/api/auth/refresh',
    '/api/users/me',
    '/api/auth/refresh',
    '/api/users/me',
    '/api/users/me',
  ]);
});

test('una cookie insegura o repetida y los perfiles de otra cuenta se rechazan sin volcar datos', async () => {
  const cookie = '__Host-taskflow=' + 'a'.repeat(43);
  const id = randomUUID();
  const secret = randomUUID();
  for (const fault of ['attributes', 'domain', 'duplicate', 'rotation', 'identity', 'malformed']) {
    const request = async (path) => {
      if (path === '/api/auth/register') return { status: 201, body: JSON.stringify({ id }) };
      if (path === '/api/users/me')
        return { status: 200, body: JSON.stringify({ id: fault === 'identity' ? secret : id }) };
      const attrs = fault === 'attributes' ? '' : '; Path=/; Secure; HttpOnly; SameSite=Strict';
      const pairs = [cookie + attrs + (fault === 'domain' ? '; Domain=localhost' : '')];
      if (fault === 'duplicate') pairs.push(cookie + attrs);
      const body = fault === 'malformed' ? secret : JSON.stringify({ accessToken: secret });
      return { status: 200, headers: { 'set-cookie': pairs }, body };
    };
    await assert.rejects(
      async () => {
        const session = await startSession(request);
        await session.renew();
      },
      (error) =>
        /respuesta de laboratorio/.test(error.message) &&
        !error.message.includes(cookie) &&
        !error.message.includes(secret),
    );
  }
});
