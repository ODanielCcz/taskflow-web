import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { services, testSettings } from './environment.mjs';

const root = new URL('../../', import.meta.url);
const web = new URL('frontend/taskflow-web/', root);
const api = new URL('backend/taskflow-api/', root);
const mode = process.argv[2];
if (!['dev', 'api', 'web', 'test', 'stop'].includes(mode))
  throw new Error('Usa dev, api, web, test o stop.');
const test = mode === 'test';
const stack = services(mode, test ? await testSettings() : undefined);
const children = new Set();
let stopping = false;

function stop() {
  stopping = true;
  for (const child of children) child.kill();
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    if (test) process.exitCode = 1;
    stop();
  });
}

function launch(cwd, executable, args, env) {
  const child = spawn(executable, args, { cwd, env, stdio: 'inherit' });
  children.add(child);
  const done = once(child, 'exit').finally(() => children.delete(child));
  return done.then(([code]) => {
    if (code !== 0 && !stopping) throw new Error(executable + ' terminó con código ' + code);
  });
}

async function port(requested) {
  const server = createServer();
  server.listen(Number(requested), '127.0.0.1');
  await once(server, 'listening');
  const value = String(server.address().port);
  await new Promise((resolve) => server.close(resolve));
  return value;
}

async function ready(url, check) {
  for (let attempt = 0; attempt < 120 && !stopping; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (response.ok && check(await response.text())) return;
    } catch {
      // Spring and the Angular compiler start asynchronously.
    }
    await delay(750);
  }
  if (!stopping) throw new Error('El servicio no respondió a tiempo en ' + url);
}

function startWeb(webPort, webEnv) {
  return launch(
    web,
    process.execPath,
    [
      'node_modules/@angular/cli/bin/ng.js',
      'serve',
      '--proxy-config',
      'proxy.conf.mjs',
      '--host',
      '127.0.0.1',
      '--port',
      webPort,
      ...(test ? ['--configuration', 'production', '--no-hmr', '--no-prebundle'] : []),
    ],
    webEnv,
  );
}

async function run() {
  const system = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(SPRING_|TASKFLOW_|SMTP_|SERVER_|MAIL_PORT$)/i.test(key),
    ),
  );
  const webPort = mode === 'api' ? null : await port(stack.webPort);
  const apiPort = mode === 'web' ? stack.apiPort : await port(stack.apiPort);
  const webEnv = { ...system, TASKFLOW_API_PORT: apiPort };
  if (stopping) return;
  if (apiPort === webPort) throw new Error('La API y la web necesitan puertos distintos.');
  if (mode === 'web') return startWeb(webPort, webEnv);
  const config = stack.up();
  const url = 'http://127.0.0.1:' + webPort;
  const javaEnv = {
    ...system,
    ...config,
    SERVER_ADDRESS: '127.0.0.1',
    SERVER_PORT: apiPort,
    SPRING_PROFILES_ACTIVE: 'local',
    SPRING_DATASOURCE_USERNAME: 'taskflow',
    SPRING_DATASOURCE_PASSWORD: config.TASKFLOW_DB_PASSWORD,
    SMTP_AUTH: 'false',
    SMTP_TLS: 'false',
    // Chromium creates multiple accounts from one loopback address in under a minute.
    ...(test && { TASKFLOW_AUTH_LIMIT: '120' }),
  };
  const java = launch(api, 'java', ['-jar', 'build/libs/taskflow.jar'], javaEnv);
  if (mode === 'api') return java;
  const angular = startWeb(webPort, webEnv);
  const servers = Promise.race([java, angular]).then(() => {
    if (!stopping) throw new Error('Un servidor se detuvo antes de terminar.');
  });

  const workflow = async () => {
    await Promise.all([
      ready(
        'http://127.0.0.1:' + apiPort + '/actuator/health',
        (body) => JSON.parse(body).status === 'UP',
      ),
      ready(url + '/login', (body) => body.includes('<app-root')),
    ]);
    if (stopping) return;
    console.log(
      'TaskFlow disponible en ' + url + '/login. Mailpit en http://127.0.0.1:' + config.MAIL_PORT,
    );
    if (!test) return servers;
    const env = {
      ...webEnv,
      TASKFLOW_TEST_PORT: apiPort,
      TASKFLOW_TEST_WEB_PORT: webPort,
      MAIL_PORT: config.MAIL_PORT,
    };
    await launch(
      web,
      process.execPath,
      ['node_modules/@playwright/test/cli.js', 'test', '--workers=1'],
      env,
    );
    if (!stopping)
      await launch(
        web,
        process.execPath,
        ['--test', '--test-concurrency=1', 'checks/collaboration.mjs', 'checks/roles-browser.mjs'],
        env,
      );
  };
  await Promise.race([workflow(), servers]);
}

if (mode === 'stop') {
  stack.down();
} else {
  try {
    await run();
  } finally {
    stop();
    await Promise.allSettled([...children].map((child) => once(child, 'exit')));
    if (test) stack.down();
  }
}
