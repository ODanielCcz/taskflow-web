import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { databaseCommands, transferNotifications } from './transfer.mjs';

const root = new URL('../../', import.meta.url);
const localFile = new URL('.local/dev.env', root);

const additionalKeys = [
  'TASKFLOW_RABBIT_PASSWORD',
  'TASKFLOW_SERVICE_KEY',
  'TASKFLOW_NOTIFICATIONS_DB_PASSWORD',
];

function serviceKeys() {
  return Object.fromEntries(additionalKeys.map((key) => [key, randomBytes(32).toString('hex')]));
}

function newKeys() {
  return {
    ...serviceKeys(),
    TASKFLOW_DB_PASSWORD: randomBytes(24).toString('hex'),
    TASKFLOW_JWT_SECRET: randomBytes(32).toString('base64'),
  };
}

const defaultPorts = {
  TASKFLOW_API_PORT: '8080',
  TASKFLOW_WEB_PORT: '4200',
  TASKFLOW_DB_PORT: '55432',
  TASKFLOW_NOTIFICATIONS_PORT: '8081',
  TASKFLOW_NOTIFICATIONS_DB_PORT: '55436',
  TASKFLOW_RABBIT_PORT: '5672',
  SMTP_PORT: '1025',
  MAIL_PORT: '8025',
};

export function developmentSettings(local, shell, mode = 'dev') {
  const settings = {};
  for (const [key, fallback] of Object.entries(defaultPorts)) {
    const value = shell[key] || local[key] || fallback;
    if (!/^[1-9][0-9]{0,4}$/.test(value) || Number(value) > 65535)
      throw new Error(key + ' debe estar entre 1 y 65535.');
    settings[key] = value;
  }
  if (new Set(Object.values(settings)).size !== Object.keys(defaultPorts).length)
    throw new Error('Los servicios necesitan puertos distintos.');
  const project = shell.COMPOSE_PROJECT_NAME || local.COMPOSE_PROJECT_NAME || 'taskflow';
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(project))
    throw new Error('COMPOSE_PROJECT_NAME debe usar minúsculas, números, guiones o guiones bajos.');
  if (mode === 'dev' || mode === 'api') Object.assign(settings, telemetrySettings(local, shell));
  return { ...settings, COMPOSE_PROJECT_NAME: project };
}

function telemetrySettings(local, shell) {
  let endpoint = shell.TASKFLOW_OTLP_ENDPOINT ?? local.TASKFLOW_OTLP_ENDPOINT;
  const rate = shell.TASKFLOW_TRACE_SAMPLE_RATE ?? local.TASKFLOW_TRACE_SAMPLE_RATE;
  if (endpoint) {
    const url = URL.parse(endpoint);
    const origin = /^https?:\/\/(?:[a-z\d.-]+|\[[a-f\d:]+\])(?::\d+)?\/?$/i;
    if (!url || !origin.test(endpoint) || url.port === '0')
      throw new Error('TASKFLOW_OTLP_ENDPOINT requiere un origen HTTP o HTTPS sin credenciales.');
    endpoint = url.origin;
  }
  if (rate !== undefined && !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(rate))
    throw new Error('TASKFLOW_TRACE_SAMPLE_RATE debe estar entre 0 y 1.');
  return {
    ...(endpoint && { TASKFLOW_OTLP_ENDPOINT: endpoint }),
    ...(rate && { TASKFLOW_TRACE_SAMPLE_RATE: rate }),
  };
}

function developmentFile(mode) {
  if (!existsSync(localFile)) {
    if (mode === 'web') return {};
    if (mode === 'stop') throw new Error('Este directorio aún no tiene un entorno de desarrollo.');
    mkdirSync(new URL('.local/', root), { recursive: true, mode: 0o700 });
    const lines = Object.entries(newKeys()).map(([name, value]) => name + '=' + value);
    writeFileSync(localFile, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
    console.log('Claves locales guardadas en .local/dev.env. Consérvalas junto al volumen.');
  }
  const local = parseEnv(readFileSync(localFile, 'utf8'));
  if (mode === 'web' || mode === 'stop') return local;
  const added = upgradeKeys(local);
  if (Object.keys(added).length) {
    const lines = Object.entries(added).map(([name, value]) => name + '=' + value);
    appendFileSync(localFile, '\n' + lines.join('\n') + '\n');
    console.log(
      'Claves añadidas a .local/dev.env para RabbitMQ y Notificaciones. Actualiza tu copia privada.',
    );
  }
  return { ...local, ...added };
}

export function upgradeKeys(local) {
  if (
    !local.TASKFLOW_DB_PASSWORD ||
    Buffer.from(local.TASKFLOW_JWT_SECRET || '', 'base64').length !== 32
  )
    throw new Error('Revisa la contraseña y la clave JWT de 32 bytes en .local/dev.env.');
  if (additionalKeys.every((key) => !(key in local))) return serviceKeys();
  if (additionalKeys.some((key) => !local[key]) || !/^[!-~]{32,}$/.test(local.TASKFLOW_SERVICE_KEY))
    throw new Error(
      'Claves de notificaciones incompletas. Restaura .local/dev.env desde tu copia.',
    );
  return {};
}

// Ask the host OS for the full set before releasing any socket. Docker's own
// dynamic allocator can choose a port already in use outside rootless Docker.
export async function testSettings() {
  const settings = { COMPOSE_PROJECT_NAME: 'taskflow-test-' + randomBytes(8).toString('hex') };
  const sockets = [];
  try {
    for (const name of Object.keys(defaultPorts)) {
      const socket = createServer();
      socket.listen(0, '127.0.0.1');
      await once(socket, 'listening');
      sockets.push(socket);
      settings[name] = String(socket.address().port);
    }
    return settings;
  } finally {
    await Promise.all(sockets.map((socket) => new Promise((resolve) => socket.close(resolve))));
  }
}

// Oracle javapath on Windows can launch a second JVM that survives child.kill().
// Resolve the runtime selected by PATH and manage the actual server process.
export function javaExecutable() {
  if (process.platform !== 'win32') return 'java';
  const probe = spawnSync('java', ['-XshowSettings:properties', '-version'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const home = probe.stderr?.match(/^\s*java\.home = (.+)$/m)?.[1].trim();
  if (probe.status !== 0 || !home || !existsSync(join(home, 'bin', 'java.exe')))
    throw new Error('No se encontró el ejecutable del JDK activo en Windows.');
  return join(home, 'bin', 'java.exe');
}

export function systemEnvironment() {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !/^(SPRING_|TASKFLOW_|SMTP_|SERVER_|MAIL_PORT$|NOTIFICATIONS_DATASOURCE_|GRAFANA_PASSWORD$)/i.test(
          key,
        ),
    ),
  );
}

function javaEnvironment(config, port, { isolated = false } = {}) {
  const system = systemEnvironment();
  if (isolated) {
    // Java system properties would override the database and mail settings of the disposable stack.
    for (const key of Object.keys(system)) {
      if (/^(JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)$/i.test(key)) delete system[key];
    }
    system.SPRING_CONFIG_LOCATION = 'classpath:/';
  }
  return {
    ...system,
    ...(!isolated && telemetrySettings(config, {})),
    TASKFLOW_SERVICE_KEY: config.TASKFLOW_SERVICE_KEY,
    TASKFLOW_RABBIT_HOST: '127.0.0.1',
    TASKFLOW_RABBIT_PORT: config.TASKFLOW_RABBIT_PORT,
    TASKFLOW_RABBIT_USER: 'taskflow',
    TASKFLOW_RABBIT_PASSWORD: config.TASKFLOW_RABBIT_PASSWORD,
    SMTP_HOST: config.SMTP_HOST,
    SMTP_PORT: config.SMTP_PORT,
    SERVER_ADDRESS: '127.0.0.1',
    SERVER_PORT: port,
    SPRING_PROFILES_ACTIVE: 'local',
    SMTP_AUTH: 'false',
    SMTP_TLS: 'false',
  };
}

export function apiEnvironment(config, port, options) {
  return {
    ...javaEnvironment(config, port, options),
    ...(config.TASKFLOW_JWT_SECRET && { TASKFLOW_JWT_SECRET: config.TASKFLOW_JWT_SECRET }),
    SPRING_DATASOURCE_URL: config.SPRING_DATASOURCE_URL,
    SPRING_DATASOURCE_USERNAME: 'taskflow',
    SPRING_DATASOURCE_PASSWORD: config.TASKFLOW_DB_PASSWORD,
  };
}

export function notificationsEnvironment(config, apiPort, port, options) {
  return {
    ...javaEnvironment(config, port, options),
    TASKFLOW_API_URL: 'http://127.0.0.1:' + apiPort,
    SPRING_DATASOURCE_URL: config.NOTIFICATIONS_DATASOURCE_URL,
    SPRING_DATASOURCE_USERNAME: 'notifications',
    SPRING_DATASOURCE_PASSWORD: config.TASKFLOW_NOTIFICATIONS_DB_PASSWORD,
  };
}

// The disposable project has separate keys and never reads the developer's file.
export function services(mode, isolated) {
  const test = mode === 'test';
  if (test && !/^taskflow-test-[a-f0-9]{16}$/.test(isolated?.COMPOSE_PROJECT_NAME))
    throw new Error('La integración requiere un proyecto desechable de testSettings.');
  const local = test ? {} : developmentFile(mode);
  const settings = test ? isolated : developmentSettings(local, process.env, mode);
  const ports = {
    apiPort: settings.TASKFLOW_API_PORT,
    webPort: settings.TASKFLOW_WEB_PORT,
    notificationsPort: settings.TASKFLOW_NOTIFICATIONS_PORT,
  };
  if (mode === 'web') return ports;
  const name = settings.COMPOSE_PROJECT_NAME;
  const keys = test ? newKeys() : local;
  const env = {
    ...systemEnvironment(),
    ...settings,
    TASKFLOW_DB_PASSWORD: keys.TASKFLOW_DB_PASSWORD,
    TASKFLOW_NOTIFICATIONS_DB_PASSWORD: keys.TASKFLOW_NOTIFICATIONS_DB_PASSWORD || 'unused',
    TASKFLOW_RABBIT_PASSWORD: keys.TASKFLOW_RABBIT_PASSWORD || 'unused',
  };

  const composeArgs = ['-p', name, '-f', 'compose.yaml'];
  const databases = databaseCommands(composeArgs, env);
  function compose(...args) {
    return execFileSync('docker', ['compose', ...composeArgs, ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }).trim();
  }
  function publishedPort(service, target) {
    const address = compose('port', service, target);
    if (!/^127\.0\.0\.1:\d+$/.test(address))
      throw new Error('Puerto local inválido para ' + service);
    return address.split(':')[1];
  }

  return {
    ...ports,
    ...(test && {
      stopMail: () => compose('stop', 'mail'),
      startMail: () => compose('up', '-d', '--wait', 'mail'),
      stopBroker: () => compose('stop', 'broker'),
      startBroker: () => compose('up', '-d', '--wait', 'broker'),
      sql: (statement) => databases.query('db', statement),
      notificationSql: (statement) => databases.query('notifications-db', statement),
      transfer: () => transferNotifications(databases),
    }),
    async up({ beforeMigration = false } = {}) {
      compose('up', '-d', '--wait', 'db', 'notifications-db', 'broker', 'mail');
      if (!test || !beforeMigration) await transferNotifications(databases);
      return {
        ...(!test && telemetrySettings(settings, {})),
        TASKFLOW_DB_PASSWORD: keys.TASKFLOW_DB_PASSWORD,
        TASKFLOW_NOTIFICATIONS_DB_PASSWORD: keys.TASKFLOW_NOTIFICATIONS_DB_PASSWORD,
        TASKFLOW_JWT_SECRET: keys.TASKFLOW_JWT_SECRET,
        TASKFLOW_RABBIT_PASSWORD: keys.TASKFLOW_RABBIT_PASSWORD,
        TASKFLOW_SERVICE_KEY: keys.TASKFLOW_SERVICE_KEY,
        TASKFLOW_RABBIT_PORT: publishedPort('broker', '5672'),
        SPRING_DATASOURCE_URL:
          'jdbc:postgresql://127.0.0.1:' + publishedPort('db', '5432') + '/taskflow',
        NOTIFICATIONS_DATASOURCE_URL:
          'jdbc:postgresql://127.0.0.1:' +
          publishedPort('notifications-db', '5432') +
          '/notifications',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: publishedPort('mail', '1025'),
        MAIL_PORT: publishedPort('mail', '8025'),
      };
    },
    down() {
      compose('--profile', 'local', 'down', ...(test ? ['--volumes'] : []));
    },
  };
}
