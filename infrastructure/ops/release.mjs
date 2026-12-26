import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, createPrivateKey, X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import { validateProduction } from './validate-production.mjs';
import {
  command,
  composeRelease,
  environment,
  isolateProject,
  checkDatabaseAccess,
} from './release/docker.mjs';
import { changeRelease, ReleaseError } from './release/strategy.mjs';
import { trafficGate } from './release/traffic.mjs';
import { healthHost } from './release/health.mjs';
import { configurationFingerprint, releaseStore } from './release/store.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const settings = '/etc/taskflow/production.env';
const internal = '/etc/taskflow/internal';
const base = '/opt/taskflow';
const paths = { base, settings, internal };
const project = 'taskflow-stack';

function checkPublicCertificate(services, hostname) {
  const directory = services.proxy.volumes.find((v) => v.target === '/etc/nginx/tls')?.source;
  if (!directory || !lstatSync(directory).isDirectory()) throw new Error();
  const cert = new X509Certificate(readFileSync(join(directory, 'cert.pem')));
  const key = createPrivateKey(readFileSync(join(directory, 'key.pem')));
  const name = isIP(hostname)
    ? cert.checkIP(hostname)
    : cert.checkHost(hostname, { subject: 'never' });
  const now = Date.now();
  if (
    !name ||
    cert.validFromDate.getTime() > now ||
    cert.validToDate.getTime() <= now ||
    !cert.checkPrivateKey(key)
  ) {
    throw new ReleaseError('Revisa la vigencia, la identidad y la clave del certificado público.');
  }
  return directory;
}

// Detect an edit during the cut without ever persisting secret material or its hashes.
function guardInputs(files) {
  const snapshot = () =>
    files.map((file) => createHash('sha256').update(readFileSync(file)).digest('hex')).join('');
  const before = snapshot();
  return () => {
    if (before !== snapshot())
      throw new ReleaseError('Han cambiado los secretos o certificados durante la operación.');
  };
}

export function production(record, directory, source, first, { base, settings, internal } = paths) {
  const security = join(base, '.local/security');
  const checkSettings = guardInputs([settings]);
  const info = lstatSync(settings);
  if (!info.isFile() || info.mode & 0o077)
    throw new ReleaseError('Protege production.env con permisos 0600.');
  const { images, hostname } = record;
  const legacy = record.format === undefined;
  const env = environment(source, images, security);
  env.TASKFLOW_TRAFFIC_DIR = join(base, '.local/traffic');
  const gate = trafficGate(env.TASKFLOW_TRAFFIC_DIR);
  const args = [
    '-p',
    project,
    '--env-file',
    settings,
    '-f',
    join(directory, 'compose.stack.yaml'),
    ...(legacy ? [] : ['-f', join(directory, 'compose.web.yaml')]),
    '-f',
    join(directory, 'compose.release.yaml'),
  ];
  const docker = (...parts) => {
    const operation = parts[0] === 'compose' ? parts[args.length + 1] : parts[0];
    const timeout = { pull: 420_000, up: 240_000, stop: 90_000 }[operation] ?? 30_000;
    return command('docker', parts, { env, cwd: directory, timeout });
  };
  const node = (tool, params, options = {}) =>
    command(process.execPath, [join(root, 'infrastructure', tool), ...params], {
      cwd: root,
      env: { ...env, COMPOSE_PROJECT_NAME: project },
      ...options,
    });
  const config = docker('compose', ...args, 'config', '--format', 'json');
  const { services, name } = JSON.parse(config);
  const url = source.TASKFLOW_HEALTH_URL;
  const host = validateProduction(
    services,
    {
      ...env,
      GITHUB_REPOSITORY: source.GITHUB_REPOSITORY,
      TASKFLOW_HEALTH_URL: url,
    },
    // Only confirmed records have the schema captured after a successful deployment.
    { legacy, directory, archived: record.schema !== undefined },
  );
  if (name !== project || services.mail || host !== hostname) {
    throw new ReleaseError(
      'Comprueba el proyecto, el dominio y los perfiles de la instalación de producción.',
    );
  }
  const tls = checkPublicCertificate(services, hostname);
  const checkTls = guardInputs([
    ...['api', 'api-key', 'broker', 'broker-key', 'ca'].map((file) =>
      join(internal, file + '.pem'),
    ),
    join(tls, 'cert.pem'),
    join(tls, 'key.pem'),
  ]);
  const checkInputs = () => {
    checkSettings();
    checkTls();
    // Compose reads the archive again on every invocation, including after a long pull.
    if (configurationFingerprint(directory) !== record.config)
      throw new ReleaseError('Ha cambiado la configuración archivada durante la operación.');
  };
  checkInputs();
  node('ops/internal-tls.mjs', ['--check', internal]);
  const install = () =>
    node('ops/internal-tls.mjs', ['--compose', internal, security], { input: config });
  const transfer = first
    ? () => node('dev/transfer.mjs', ['--stack', settings], { timeout: 600_000 })
    : null;
  const execute = (password, ...args) =>
    command('docker', args, { cwd: directory, env: { ...env, PGPASSWORD: password } });
  const checkAccess = (compose) => checkDatabaseAccess(compose, execute, services);
  const runtime = composeRelease({
    docker,
    args,
    images,
    url,
    install,
    transfer,
    gate,
    checkAccess,
    progress: console.log,
  });
  return {
    ...runtime,
    checkInputs,
    start: async () => {
      checkInputs();
      await runtime.start();
    },
    allowTraffic: () => {
      checkInputs();
      runtime.allowTraffic();
    },
    report: (error) =>
      console.error(
        error instanceof ReleaseError ? error.message : 'La versión no superó la etapa anterior.',
      ),
  };
}

export async function release(action, source) {
  if (!['deploy', 'rollback', 'recover'].includes(action))
    throw new ReleaseError('Usa deploy, rollback o recover.');
  const repo = source.GITHUB_REPOSITORY;
  const store = releaseStore(base, repo);
  const state = store.read();
  if (state.pending && action !== 'recover')
    throw new ReleaseError('Hay una operación pendiente. Revisa el estado antes de usar recover.');
  const candidate =
    action === 'deploy'
      ? store.stage(root, {
          images: {
            api: source.TASKFLOW_IMAGE,
            notifications: source.TASKFLOW_NOTIFICATIONS_IMAGE,
            web: source.TASKFLOW_WEB_IMAGE,
          },
          commit: source.GITHUB_SHA,
          hostname: healthHost(source.TASKFLOW_HEALTH_URL),
        })
      : null;
  const open = (record) => production(record, store.directory(record), source, !state.current);
  const isolate = () => {
    const env = environment(source, {}, join(base, '.local/security'));
    isolateProject(
      (...args) => command('docker', args, { env, cwd: root, timeout: 90_000 }),
      project,
      () => trafficGate(join(base, '.local/traffic')).close(),
    );
  };
  await changeRelease({ action, store, open, candidate, isolate });
  console.log('Versión comprobada y activa en el commit ' + store.read().current.commit + '.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new ReleaseError('Se espera una operación.');
    await release(process.argv[2], process.env);
  } catch (error) {
    console.error(
      error instanceof ReleaseError
        ? error.message
        : 'No se pudo preparar la versión. Revisa el estado, los certificados, las imágenes y la configuración de producción.',
    );
    process.exitCode = 1;
  }
}
