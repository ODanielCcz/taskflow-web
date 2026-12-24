import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, lstatSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const exchange = 'taskflow.tasks';
const inbox = 'taskflow.notifications';
const dead = inbox + '.dead';
const publisherUser = 'taskflow-publisher';
const consumerUser = 'taskflow-consumer';
const vhost = '/';

function user(name, password) {
  // RabbitMQ's built-in SHA-256 format is Base64(salt[4] || SHA256(salt || UTF-8 password)).
  const salt = randomBytes(4);
  const digest = createHash('sha256').update(salt).update(password, 'utf8').digest();
  return {
    name,
    password_hash: Buffer.concat([salt, digest]).toString('base64'),
    hashing_algorithm: 'rabbit_password_hashing_sha256',
    tags: [],
  };
}

function definitions(publisher, consumer) {
  const durableResource = { vhost, durable: true, auto_delete: false };
  return {
    users: [user(publisherUser, publisher), user(consumerUser, consumer)],
    vhosts: [{ name: vhost }],
    permissions: [
      { user: publisherUser, vhost, configure: '^$', write: '^taskflow\\.tasks$', read: '^$' },
      {
        user: consumerUser,
        vhost,
        configure: '^$',
        write: '^$',
        read: '^taskflow\\.notifications$',
      },
    ],
    exchanges: [
      {
        ...durableResource,
        name: exchange,
        type: 'direct',
        internal: false,
        arguments: {},
      },
    ],
    // Match TaskTopology.kt exactly, including the default exchange for dead-letter routing.
    queues: [
      { ...durableResource, name: dead, arguments: { 'x-queue-type': 'quorum' } },
      {
        ...durableResource,
        name: inbox,
        arguments: {
          'x-queue-type': 'quorum',
          'x-delivery-limit': 5,
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': dead,
          'x-dead-letter-strategy': 'at-least-once',
          'x-overflow': 'reject-publish',
        },
      },
    ],
    bindings: [
      {
        vhost,
        source: exchange,
        destination: inbox,
        destination_type: 'queue',
        routing_key: 'task.v1',
        arguments: {},
      },
    ],
  };
}

export function prepareBroker(directory, { publisher, consumer }) {
  for (const password of [publisher, consumer]) {
    if (
      typeof password !== 'string' ||
      !password.trim() ||
      password.includes('\0') ||
      !password.isWellFormed()
    )
      throw new Error('Las credenciales de RabbitMQ deben ser cadenas de texto válidas.');
  }
  if (publisher === consumer) throw new Error('Usa credenciales distintas para cada servicio.');

  const folder = lstatSync(directory);
  const windows = process.platform === 'win32';
  if (!folder.isDirectory() || (!windows && (folder.mode & 0o777) !== 0o700))
    throw new Error('RabbitMQ requiere un directorio privado (0700).');
  const file = join(directory, 'definitions.json');
  const previous = lstatSync(file, { throwIfNoEntry: false });
  if (previous && !previous.isFile())
    throw new Error('El destino de las definiciones debe ser un archivo normal.');

  // Publish an entire file atomically. A running container keeps its old bind until recreated.
  const temp = join(directory, '.definitions-' + randomUUID());
  try {
    writeFileSync(temp, JSON.stringify(definitions(publisher, consumer)) + '\n', {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    });
    chmodSync(temp, 0o444);
    if (windows && previous) chmodSync(file, 0o600);
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true });
    if (windows && previous) chmodSync(file, 0o444);
    throw error;
  }
}
