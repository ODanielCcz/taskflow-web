import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareBroker } from './broker/definitions.mjs';

const password = () => randomBytes(32).toString('base64');

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'taskflow-broker-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'definitions.json');
  const credentials = { publisher: password(), consumer: password() };
  return { directory, credentials, file };
}

test('las cuentas AMQPS solo publican eventos o leen la cola de entrada', (t) => {
  const { directory, file, credentials } = fixture(t);
  prepareBroker(directory, credentials);
  const { users, permissions, vhosts } = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(
    vhosts.map((v) => v.name),
    ['/'],
  );
  assert.deepEqual(users.map((u) => u.name).sort(), ['taskflow-consumer', 'taskflow-publisher']);
  assert.equal(permissions.length, 2);
  const resources = [
    'taskflow.tasks',
    'taskflow.notifications',
    'taskflow.notifications.dead',
    'taskflowXtasks',
    'taskflowXnotifications',
    'amq.default',
    'amq.direct',
    'other',
  ];
  for (const user of users) {
    assert.deepEqual(user.tags, []);
    const acl = permissions.find((entry) => entry.user === user.name && entry.vhost === '/');
    const allowed = (action) => resources.filter((name) => new RegExp(acl[action]).test(name));
    const publishing = user.name === 'taskflow-publisher';
    assert.deepEqual(allowed('configure'), []);
    assert.deepEqual(allowed('write'), publishing ? ['taskflow.tasks'] : []);
    assert.deepEqual(allowed('read'), publishing ? [] : ['taskflow.notifications']);
  }
});

test('se conserva la topología de cuórum v1 y el desvío de rechazos a la cola de errores', (t) => {
  const { directory, file, credentials } = fixture(t);
  prepareBroker(directory, credentials);
  const { queues, exchanges, bindings } = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(exchanges, [
    {
      name: 'taskflow.tasks',
      vhost: '/',
      type: 'direct',
      durable: true,
      internal: false,
      auto_delete: false,
      arguments: {},
    },
  ]);
  assert.deepEqual(bindings, [
    {
      source: 'taskflow.tasks',
      vhost: '/',
      destination: 'taskflow.notifications',
      destination_type: 'queue',
      routing_key: 'task.v1',
      arguments: {},
    },
  ]);
  assert.equal(queues.length, 2);
  for (const queue of queues) {
    assert.equal(queue.vhost, '/');
    assert.ok(queue.durable && !queue.auto_delete);
  }
  assert.deepEqual(queues.find((q) => q.name === 'taskflow.notifications.dead').arguments, {
    'x-queue-type': 'quorum',
  });
  assert.deepEqual(queues.find((q) => q.name === 'taskflow.notifications').arguments, {
    'x-queue-type': 'quorum',
    'x-delivery-limit': 5,
    'x-dead-letter-exchange': '',
    'x-dead-letter-routing-key': 'taskflow.notifications.dead',
    'x-dead-letter-strategy': 'at-least-once',
    'x-overflow': 'reject-publish',
  });
});

test('la rotación produce hashes con sal de RabbitMQ y sustituye el archivo de solo lectura', (t) => {
  const { directory, file, credentials } = fixture(t);
  const rotated = { publisher: password(), consumer: password() };
  const salts = new Set();
  for (const keys of [credentials, credentials, rotated]) {
    prepareBroker(directory, keys);
    const contents = readFileSync(file, 'utf8');
    assert.ok(
      ![...Object.values(credentials), ...Object.values(rotated)].some((s) => contents.includes(s)),
    );
    assert.deepEqual(readdirSync(directory), ['definitions.json']);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o444);
    for (const user of JSON.parse(contents).users) {
      assert.ok(!('password' in user));
      assert.equal(user.hashing_algorithm, 'rabbit_password_hashing_sha256');
      const bytes = Buffer.from(user.password_hash, 'base64');
      assert.equal(bytes.length, 36);
      salts.add(bytes.toString('hex', 0, 4));
      const secret = user.name === 'taskflow-publisher' ? keys.publisher : keys.consumer;
      const digest = createHash('sha256').update(bytes.subarray(0, 4)).update(secret).digest();
      assert.ok(digest.equals(bytes.subarray(4)));
    }
  }
  assert.ok(salts.size > 2, 'La sal se renueva al regenerar las definiciones');
});

test('las entradas inválidas no reemplazan definiciones ni revelan las credenciales', (t) => {
  const { directory, file, credentials } = fixture(t);
  writeFileSync(file, 'original');
  for (const consumer of ['', '  ', null, credentials.publisher, 'invalid\0password', '\ud800']) {
    assert.throws(
      () => prepareBroker(directory, { ...credentials, consumer }),
      (error) => !error.message.includes(credentials.publisher),
    );
  }
  if (process.platform !== 'win32') {
    for (const mode of [0o755, 0o710, 0o500]) {
      chmodSync(directory, mode);
      assert.throws(() => prepareBroker(directory, credentials), /0700/);
    }
    chmodSync(directory, 0o700);
    rmSync(file);
    const target = join(directory, 'other');
    writeFileSync(target, 'original');
    symlinkSync(target, file);
    assert.throws(() => prepareBroker(directory, credentials));
  }
  assert.equal(readFileSync(file, 'utf8'), 'original');
});

test('el nodo importa las cuentas en cada arranque y ofrece AMQPS sin gestión HTTP', () => {
  const read = (name) => readFileSync(new URL('./broker/' + name, import.meta.url), 'utf8');
  assert.equal(read('enabled_plugins').trim(), '[rabbitmq_prometheus].');
  const settings = Object.fromEntries(
    read('99-taskflow.conf')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.split(/\s*=\s*/)),
  );
  assert.equal(settings['definitions.import_backend'], 'local_filesystem');
  assert.equal(settings['definitions.local.path'], '/run/tls/definitions.json');
  assert.equal(settings['definitions.skip_if_unchanged'], 'false');
  assert.equal(settings['loopback_users.taskflow'], 'true');
  assert.equal(settings['loopback_users.guest'], 'true');
  assert.equal(settings['listeners.tcp'], 'none');
  assert.equal(settings['listeners.ssl.default'], '5671');
  assert.equal(settings['ssl_options.cacertfile'], '/run/tls/ca.pem');
  assert.equal(settings['ssl_options.certfile'], '/run/tls/broker.pem');
  assert.equal(settings['ssl_options.keyfile'], '/run/tls/broker-key.pem');
  assert.equal(settings['ssl_options.verify'], 'verify_peer');
  assert.equal(settings['ssl_options.fail_if_no_peer_cert'], 'false');
  const versions = Object.entries(settings).filter(([key]) =>
    key.startsWith('ssl_options.versions.'),
  );
  assert.deepEqual(versions.map(([, version]) => version).sort(), ['tlsv1.2', 'tlsv1.3']);
  assert.equal(settings['prometheus.tcp.port'], '15692');
});
