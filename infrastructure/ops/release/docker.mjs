import { spawnSync } from 'node:child_process';
import { releaseApplications, verifyRelease } from './health.mjs';
import { readSchema, initializeDatabases } from './schema.mjs';
import { ReleaseError } from './strategy.mjs';

const databases = ['db', 'notifications-db'];
// Compose stages replacement filesystems before removing old containers. Bound peak
// space on copy-based storage drivers. Blackbox shares Prometheus's network namespace.
const telemetry = [
  ['loki'],
  ['tempo'],
  ['otel-collector'],
  ['prometheus', 'blackbox'],
  ['grafana'],
];
const support = [...databases, 'broker', 'proxy', ...telemetry.flat()];

export function environment(env, images, security) {
  const socket = env.DOCKER_HOST || 'unix:///var/run/docker.sock';
  if (!/^unix:\/\/\/[^\s?#]+$/.test(socket))
    throw new ReleaseError('Selecciona el socket Unix del motor local de Docker.');
  const keys = [
    'PATH',
    'HOME',
    'DOCKER_CONFIG',
    'XDG_RUNTIME_DIR',
    'LANG',
    'TMPDIR',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
  ];
  return {
    ...Object.fromEntries(keys.filter((k) => env[k] !== undefined).map((k) => [k, env[k]])),
    DOCKER_HOST: socket,
    COMPOSE_PARALLEL_LIMIT: '1',
    TASKFLOW_IMAGE: images.api,
    TASKFLOW_NOTIFICATIONS_IMAGE: images.notifications,
    ...(Object.hasOwn(images, 'web') ? { TASKFLOW_WEB_IMAGE: images.web } : {}),
    TASKFLOW_SECURITY_DIR: security,
  };
}

// Compose config, process errors and PostgreSQL output may contain credentials.
export function command(program, args, { cwd, env, timeout = 30_000, input }) {
  const result = spawnSync(program, args, {
    cwd,
    env,
    timeout,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
    input,
    killSignal: 'SIGKILL',
  });
  if (/no space left on device|disk quota exceeded/i.test(result.stderr) && result.status !== 0) {
    throw new ReleaseError(
      'El motor o el servidor no tienen espacio de almacenamiento suficiente.',
    );
  }
  if (result.error?.code === 'ETIMEDOUT')
    throw new ReleaseError('Se superó el tiempo máximo de una operación.');
  if (result.status !== 0) throw new Error('Falló una operación de despliegue.');
  return result.stdout.trim();
}

export function isolateProject(docker, project, closeGate) {
  const ids = (service) =>
    docker(
      'ps',
      '--quiet',
      '--no-trunc',
      '--filter',
      'label=com.docker.compose.project=' + project,
      '--filter',
      'label=com.docker.compose.service=' + service,
    )
      .split(/\r?\n/)
      .filter(Boolean);
  let failed = false;
  try {
    closeGate();
  } catch {
    failed = true;
  }
  // A pending trial may have introduced the web service over a pre-web release.
  for (const name of ['proxy', 'notifications', 'api', 'web']) {
    try {
      const active = ids(name);
      if (active.some((id) => !/^[0-9a-f]{64}$/.test(id))) throw new Error();
      if (active.length) docker('stop', '-t', '60', ...active);
      if (ids(name).length) failed = true;
    } catch {
      failed = true;
    }
  }
  if (failed)
    throw new ReleaseError('No se ha confirmado el cierre del acceso y de las aplicaciones.');
}

// The database socket is trusted by the container. Use the service DNS name instead
// to prove that the applications can log in with the currently configured passwords.
export function checkDatabaseAccess(compose, execute, services) {
  for (const [service, app, name] of [
    ['db', 'api', 'taskflow'],
    ['notifications-db', 'notifications', 'notifications'],
  ]) {
    try {
      const id = compose('ps', '--status', 'running', '--quiet', service);
      if (!/^[a-f0-9]{12,64}$/.test(id)) throw new Error();
      const password = services[app].environment.SPRING_DATASOURCE_PASSWORD;
      if (
        execute(
          password,
          'exec',
          '-e',
          'PGPASSWORD',
          '-e',
          'PGCONNECT_TIMEOUT=5',
          id,
          'psql',
          '-XqAtw',
          '-h',
          service,
          '-d',
          name,
          '-U',
          name,
          '-c',
          'SELECT 1',
        ) !== '1'
      )
        throw new Error();
    } catch {
      throw new ReleaseError('No se pudo confirmar el acceso de ' + app + ' a PostgreSQL.');
    }
  }
}

export function composeRelease({
  docker,
  args,
  images,
  url,
  install,
  transfer,
  verification,
  gate,
  checkAccess,
  progress = () => {},
}) {
  const applications = releaseApplications(images);
  const web = applications.includes('web');
  const stopping = ['proxy', 'notifications', 'api', ...(web ? ['web'] : [])];
  const compose = (...parts) => docker('compose', ...args, ...parts);
  const query = (service, sql) => {
    const name = service === 'db' ? 'taskflow' : 'notifications';
    return compose(
      'exec',
      '-T',
      service,
      'psql',
      '-XqAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      name,
      '-d',
      name,
      '-c',
      sql,
    );
  };
  const up = (services, options = ['--no-deps', '--force-recreate']) =>
    compose(
      'up',
      '-d',
      '--no-build',
      '--pull',
      'never',
      '--wait',
      '--wait-timeout',
      '180',
      ...options,
      ...services,
    );

  function prepare(pull) {
    if (pull && !web) throw new ReleaseError('Falta la imagen web de la nueva versión.');
    if (!transfer) checkAccess(compose);
    progress(
      pull
        ? 'Preparando las imágenes nuevas.'
        : 'Comprobando las imágenes locales de recuperación.',
    );
    if (pull) {
      compose('pull', ...applications);
      compose('pull', '--policy', 'missing', ...support);
    }
    const refs = new Set([
      ...applications.map((name) => images[name]),
      ...compose('config', '--images').split(/\r?\n/).filter(Boolean),
    ]);
    for (const reference of refs) {
      const id = docker('image', 'inspect', '--format', '{{.Id}}', reference);
      if (!/^sha256:[0-9a-f]{64}$/.test(id)) throw new Error('Falta una imagen de la pila.');
    }
  }
  function stop() {
    progress('Cerrando el acceso y deteniendo las aplicaciones.');
    let failed = false;
    try {
      gate.close();
    } catch {
      failed = true;
    }
    for (const service of stopping) {
      try {
        compose('stop', '-t', '60', service);
      } catch {
        failed = true;
      }
    }
    if (failed || compose('ps', '--status', 'running', '-q', ...stopping)) {
      throw new ReleaseError('No se pudo confirmar la parada de las aplicaciones y del proxy.');
    }
  }
  async function start() {
    progress('Comprobando las bases y la configuración de transporte.');
    up(databases, ['--no-recreate']);
    checkAccess(compose);
    if (transfer) await initializeDatabases(query, transfer);
    install();
    progress('Iniciando RabbitMQ y la observabilidad.');
    up(['broker']);
    for (const group of telemetry) up(group, ['--force-recreate']);
    progress(
      web ? 'Iniciando la API, Notificaciones y la web.' : 'Iniciando la API y Notificaciones.',
    );
    for (const service of applications) up([service]);
  }
  const verify = () =>
    verifyRelease({
      compose,
      docker,
      images,
      url,
      ...verification,
      publish: () => {
        progress('Imágenes y consumidor comprobados. Verificando el proxy en mantenimiento.');
        gate.close();
        up(['proxy']);
      },
    });
  return { prepare, stop, start, schema: () => readSchema(query), verify, allowTraffic: gate.open };
}
