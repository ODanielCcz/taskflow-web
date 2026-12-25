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
import { imageSet, rehearsalOptions } from './release-images.mjs';
import { angularAssets, checkClosed, checkWeb, loopback, startSession } from './release-probe.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const project = 'taskflow-release-' + randomUUID();
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !/^(COMPOSE_|TASKFLOW_|SPRING_|SMTP_|GRAFANA_|TLS_DIR$|MAIL_PORT$|HTTPS_BIND$|BUILDX_BUILDER$|BUILDKIT_HOST$)/i.test(
        key,
      ),
  ),
);
const docker = (...args) => command('docker', args, { cwd: root, env, timeout: 360_000 });
const applications = ['api', 'notifications', 'web'];
let stage = 'aislamiento del motor';
let teardown;
let observer;
let cancelled = false;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    cancelled = true;
  });

function isolated() {
  assert.equal(process.platform, 'linux');
  const host =
    env.DOCKER_HOST || docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}');
  assert.match(host, /^unix:\/\/\/[^\s?#]+$/);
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

function prepare(temp) {
  const local = join(temp, '.local');
  cpSync(join(root, 'infrastructure/ops'), join(temp, 'infrastructure/ops'), { recursive: true });
  for (const file of ['compose.stack.yaml', 'compose.web.yaml', 'compose.release.yaml'])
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

async function exercise(temp, builds, withBrowser) {
  stage = 'preparación de la pila';
  const local = prepare(temp);
  stage = 'preparación de las tres imágenes de cada versión';
  const versions = builds.build();
  const store = releaseStore(temp, project, (_, images) =>
    Object.values(versions).some((v) => applications.every((name) => v[name] === images[name])),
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
  const request = loopback(ports.TASKFLOW_WEB_PORT, ca);
  if (withBrowser) {
    stage = 'inicio de Chromium para el ensayo de la web';
    const { observeRelease } =
      await import('../../../frontend/taskflow-web/checks/release-browser.mjs');
    observer = await observeRelease(ports.TASKFLOW_WEB_PORT, ca);
  }
  const refused = new Set();
  const pages = new Map();
  let session;
  const commit = (label) => label.repeat(40);
  const make = (images, label) =>
    store.stage(temp, { images, commit: commit(label), hostname: host });
  const a = make(versions.a, 'a');
  const b = make(versions.b, 'b');
  const badWeb = make(versions.broken, 'd');
  const path = join(temp, 'infrastructure/ops/nginx.conf');
  const nginx = readFileSync(path, 'utf8');
  const broken = nginx.replace('proxy_pass https://$backend/readyz;', 'return 503;');
  assert.notEqual(broken, nginx);
  writeFileSync(path, broken);
  const bad = make(versions.b, 'c');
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
      join(cwd, 'compose.web.yaml'),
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
      assert.equal(config.services[service].environment.SMTP_TLS, 'true');
      assert.equal(config.services[service].environment.SMTP_AUTH, 'true');
    }
    for (const service of applications) {
      assert.equal(config.services[service].image, images[service]);
      assert.ok(!config.services[service].build && !config.services[service].ports?.length);
    }
    const initialize = first;
    if (first) {
      teardown = () => compose('down', '--volumes', '--timeout', '30');
      const support = Object.keys(config.services).filter((name) => !applications.includes(name));
      compose('pull', '--policy', 'missing', ...support);
      compose('up', '-d', '--no-build', '--pull', 'never', '--wait', 'mail');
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
        const at = error.stack?.match(/(?:release\/|lab\/)[a-z-]+\.mjs:\d+/)?.[0];
        console.error(
          'Control rechazado durante «' +
            stage +
            '» ' +
            (error instanceof ReleaseError ? error.message : (at ?? '')),
        );
      },
      prepare: () => stack.prepare(false),
      verify: async () => {
        let failure;
        try {
          await stack.verify();
        } catch (error) {
          if (![bad.id, badWeb.id].includes(record.id)) throw error;
          failure = error;
        }
        // Even a passing release must still be in maintenance until the strategy commits it.
        const privateGet = (path, ...parts) =>
          compose(
            'exec',
            '-T',
            'proxy',
            'curl',
            '-q',
            '--noproxy',
            '*',
            '--silent',
            '--max-time',
            '5',
            '--max-filesize',
            '2097152',
            ...parts,
            'http://127.0.0.1:8081' + path,
          );
        const page = privateGet('/login', '--fail');
        const assets = angularAssets(page, record.id === a.id ? 'A' : 'B');
        await checkClosed(request, assets);
        if (record.id === bad.id) {
          assert.match(failure?.message ?? '', /salud pública/);
          assert.equal((await request('/actuator/health')).status, 503);
        } else if (record.id === badWeb.id) {
          assert.match(failure?.message ?? '', /web y sus archivos/);
          const health = await request('/actuator/health');
          assert.equal(health.status, 200);
          assert.equal(JSON.parse(health.body).status, 'UP');
          assert.equal(assets.main, pages.get(a.id).main);
          // Confirm the precise web fault independently of the release verifier.
          const result = privateGet(
            assets.main,
            '--output',
            '/dev/null',
            '--write-out',
            '%{http_code}',
          );
          assert.equal(result, '404');
        }
        if (failure) {
          refused.add(record.id);
          throw failure;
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
    builds.check();
    const before = store.read();
    const isolate = () => {
      since = performance.now();
      isolateProject(docker, project, gate.close);
    };
    const call = changeRelease({ action, store, open, candidate, isolate });
    if (candidate === bad || candidate === badWeb) {
      await assert.rejects(call, /anterior verificada/);
      assert.ok(refused.has(candidate.id));
      assert.deepEqual(store.read(), before);
    } else await call;
    const { current, pending } = store.read();
    assert.equal(pending, null);
    stage = 'comprobación de los recursos web y de la sesión tras la apertura del tráfico';
    assert.equal((await request('/api/users/me')).status, 401);
    const version = current.id === a.id ? 'A' : 'B';
    const web = await checkWeb(request, version);
    if (pages.has(current.id)) assert.deepEqual(web, pages.get(current.id));
    else pages.set(current.id, web);
    if (session) await session.renew();
    else session = await startSession(request);
    if (observer) {
      stage = 'sesión y tarea en Chromium después del cambio';
      await observer.check(version);
    }
    builds.check();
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
  console.log(
    'La candidata devolvió 503 en salud y en el acceso de usuarios. A volvió a exigir sesión.',
  );
  log('Candidata sin el JavaScript principal. La API debe estar sana y el acceso cerrado.');
  assert.equal((await change('deploy', badWeb)).id, a.id);
  assert.equal(refused.size, 2);
  log('La comprobación web detectó el recurso ausente y se recuperaron las tres imágenes de A.');
  log('Actualización a B.');
  assert.equal((await change('deploy', b)).id, b.id);
  assert.notEqual(pages.get(a.id).fingerprint, pages.get(b.id).fingerprint);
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
  await observer?.remove(request);
  await session.remove();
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
  builds.check();
  console.log('Sesión conservada, tres imágenes restauradas y entrega autenticada verificada.');
}

try {
  const { verified, browser } = rehearsalOptions(process.argv.slice(2));
  isolated();
  process.umask(0o077);
  const temp = mkdtempSync(join(tmpdir(), 'taskflow-release-'));
  const builds = imageSet({
    root,
    project,
    verified,
    docker: (args, input) => command('docker', args, { cwd: root, env, timeout: 360_000, input }),
  });
  try {
    await exercise(temp, builds, browser);
  } finally {
    try {
      await observer?.close();
    } catch {
      console.error('No se pudo confirmar el cierre de Chromium.');
      process.exitCode = 1;
    }
    try {
      teardown?.();
    } catch {
      console.error('Revisa los recursos temporales de ' + project + '.');
      process.exitCode = 1;
    }
    try {
      builds.cleanup();
    } catch {
      console.error('Revisa las imágenes temporales de ' + project + '.');
      process.exitCode = 1;
    }
    rmSync(temp, { recursive: true, force: true });
  }
} catch (error) {
  if (error instanceof ReleaseError) console.error(error.message);
  const location = error.stack?.match(/lab\/release(?:-[a-z]+)?\.mjs:\d+/)?.[0];
  if (location) console.error(location);
  console.error('Falló el ensayo de despliegue durante la etapa «' + stage + '».');
  process.exitCode = 1;
}
