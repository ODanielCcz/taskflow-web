import { createPrivateKey, randomUUID, X509Certificate } from 'node:crypto';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { prepareBroker } from './broker/definitions.mjs';

const windows = process.platform === 'win32';

function readPem(directory, name) {
  const path = join(directory, name + '.pem');
  const info = lstatSync(path);
  const key = name.endsWith('-key');
  // Mailpit reads the individual bind mount as a different uid. Its host directory stays private.
  const localMount =
    name === 'mail-key' &&
    (info.mode & 0o777) === 0o444 &&
    (lstatSync(directory).mode & 0o077) === 0;
  if (!info.isFile() || info.size > 65536 || (key && !windows && !localMount && info.mode & 0o077))
    throw new Error('Comprueba el tipo y los permisos del archivo de ' + name + '.');
  const data = readFileSync(path, 'utf8').trim();
  const type = key ? 'PRIVATE KEY' : 'CERTIFICATE';
  if (
    !data.startsWith('-----BEGIN ' + type + '-----') ||
    !data.endsWith('-----END ' + type + '-----') ||
    data.split('-----BEGIN ').length !== 2
  )
    throw new Error('Se esperaba un único PEM de ' + name + '.');
  return data + '\n';
}

function certificate(data, service) {
  const x509 = new X509Certificate(data);
  const now = Date.now();
  if (x509.validFromDate.getTime() > now || x509.validToDate.getTime() <= now)
    throw new Error('El certificado de ' + service + ' no está vigente.');
  return x509;
}

function material(directory, services = ['api', 'broker']) {
  const source = lstatSync(directory);
  if (!source.isDirectory()) throw new Error('La carpeta de certificados internos debe ser local.');
  const files = new Map();
  let firstKey;
  const authority = readPem(directory, 'ca');
  const ca = certificate(authority, 'la CA');
  if (!ca.ca) throw new Error('Se requiere la CA que firma los certificados internos.');
  files.set('ca.pem', authority);
  for (const service of services) {
    const pem = readPem(directory, service);
    const privatePem = readPem(directory, service + '-key');
    const cert = certificate(pem, service);
    if (
      cert.ca ||
      !cert.checkIssued(ca) ||
      !cert.verify(ca.publicKey) ||
      !cert.checkHost(service, { subject: 'never', wildcards: false }) ||
      (service !== 'broker' && !cert.checkIP('127.0.0.1')) ||
      !cert.checkPrivateKey(createPrivateKey(privatePem)) ||
      (cert.keyUsage && !cert.keyUsage.includes('1.3.6.1.5.5.7.3.1'))
    )
      throw new Error('Comprueba la CA, la identidad, el uso TLS y la clave de ' + service + '.');
    if (firstKey?.equals(cert.publicKey))
      throw new Error('La API y RabbitMQ deben tener claves privadas distintas.');
    firstKey = cert.publicKey;
    files.set(service + '.pem', pem);
    files.set(service + '-key.pem', privatePem);
  }
  return files;
}

function mountFile(directory, name, data) {
  const path = join(directory, name);
  const previous = lstatSync(path, { throwIfNoEntry: false });
  if (previous && !previous.isFile()) throw new Error('Destino de montaje inválido.');
  const temp = join(directory, '.new-' + randomUUID());
  try {
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true });
    // Only individual files are mounted read-only. The containing directory remains private on the host.
    chmodSync(temp, 0o444);
    if (windows && previous) chmodSync(path, 0o600);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function installSecurity(source, directory, credentials) {
  if (resolve(source) === resolve(directory))
    throw new Error('Separa los originales de los montajes.');
  const files = material(source);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  prepareBroker(directory, credentials);
  for (const [name, data] of files) mountFile(directory, name, data);
}

// Use the same interpolation as Compose, including quoted passwords and dollar signs.
function composeCredentials(raw, directory) {
  let services;
  try {
    services = JSON.parse(raw).services;
  } catch {
    throw new Error('No se pudo leer la configuración de la pila.');
  }
  const mount = services.api.volumes.find((v) => v.target === '/run/tls/ca.pem');
  if (!mount || resolve(mount.source) !== resolve(directory, 'ca.pem'))
    throw new Error('La configuración usa otro directorio de seguridad.');
  return {
    publisher: services.api.environment.TASKFLOW_RABBIT_PASSWORD,
    consumer: services.notifications.environment.TASKFLOW_RABBIT_PASSWORD,
  };
}

function credentials(mode, output) {
  if (mode === '--compose') return composeCredentials(readFileSync(0, 'utf8'), output);
  if (mode === '--load')
    return {
      publisher: process.env.TASKFLOW_RABBIT_PUBLISHER_PASSWORD,
      consumer: process.env.TASKFLOW_RABBIT_CONSUMER_PASSWORD,
    };
  if (mode !== '--local') throw new Error('Indica el modo de preparación de TLS interno.');
  const config = spawnSync(
    'docker',
    [
      'compose',
      '--env-file',
      '.local/stack.env',
      '-f',
      'compose.stack.yaml',
      'config',
      '--format',
      'json',
    ],
    {
      cwd: new URL('../../', import.meta.url),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  );
  if (config.status !== 0)
    throw new Error('Revisa las variables de .local/stack.env antes de preparar el broker.');
  return composeCredentials(config.stdout, output);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, source, output] = process.argv.slice(2);
  if (mode === '--check') material(source);
  else if (mode === '--check-mail') material(source, ['mail']);
  else installSecurity(source, output, credentials(mode, output));
}
