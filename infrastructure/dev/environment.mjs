import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { parseEnv } from 'node:util';

const root = new URL('../../', import.meta.url);
const localFile = new URL('.local/dev.env', root);

function newKeys() {
  return {
    TASKFLOW_DB_PASSWORD: randomBytes(24).toString('hex'),
    TASKFLOW_JWT_SECRET: randomBytes(32).toString('base64'),
  };
}

const defaultPorts = {
  TASKFLOW_API_PORT: '8080',
  TASKFLOW_WEB_PORT: '4200',
  TASKFLOW_DB_PORT: '55432',
  SMTP_PORT: '1025',
  MAIL_PORT: '8025',
};

export function developmentSettings(local, shell) {
  const settings = {};
  for (const [key, fallback] of Object.entries(defaultPorts)) {
    const value = shell[key] || local[key] || fallback;
    if (!/^[1-9][0-9]{0,4}$/.test(value) || Number(value) > 65535)
      throw new Error(key + ' debe estar entre 1 y 65535.');
    settings[key] = value;
  }
  const project = shell.COMPOSE_PROJECT_NAME || local.COMPOSE_PROJECT_NAME || 'taskflow';
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(project))
    throw new Error('COMPOSE_PROJECT_NAME debe usar minúsculas, números, guiones o guiones bajos.');
  return { ...settings, COMPOSE_PROJECT_NAME: project };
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
  return parseEnv(readFileSync(localFile, 'utf8'));
}

function developmentKeys({ TASKFLOW_DB_PASSWORD, TASKFLOW_JWT_SECRET }) {
  if (!TASKFLOW_DB_PASSWORD || Buffer.from(TASKFLOW_JWT_SECRET || '', 'base64').length !== 32) {
    throw new Error('Revisa la contraseña y la clave JWT de 32 bytes en .local/dev.env.');
  }
  return { TASKFLOW_DB_PASSWORD, TASKFLOW_JWT_SECRET };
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

// The disposable project has separate keys and never reads the developer's file.
export function services(mode, isolated) {
  const test = mode === 'test';
  const local = test ? {} : developmentFile(mode);
  const settings = test ? isolated : developmentSettings(local, process.env);
  const ports = { apiPort: settings.TASKFLOW_API_PORT, webPort: settings.TASKFLOW_WEB_PORT };
  if (mode === 'web') return ports;
  const name = settings.COMPOSE_PROJECT_NAME;
  const keys = test ? newKeys() : developmentKeys(local);
  const env = {
    ...process.env,
    ...settings,
    TASKFLOW_DB_PASSWORD: keys.TASKFLOW_DB_PASSWORD,
  };

  function compose(...args) {
    return execFileSync('docker', ['compose', '-p', name, '-f', 'compose.yaml', ...args], {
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
    up() {
      compose('up', '-d', '--wait', 'db', 'mail');
      return {
        ...keys,
        SPRING_DATASOURCE_URL:
          'jdbc:postgresql://127.0.0.1:' + publishedPort('db', '5432') + '/taskflow',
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
