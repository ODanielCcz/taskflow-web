import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import {
  javaExecutable,
  apiEnvironment,
  notificationsEnvironment,
  developmentSettings,
  services,
  testSettings,
  upgradeKeys,
  systemEnvironment,
} from './environment.mjs';

test('los valores predeterminados permiten iniciar una copia nueva', () => {
  assert.deepEqual(developmentSettings({}, {}), {
    TASKFLOW_API_PORT: '8080',
    TASKFLOW_WEB_PORT: '4200',
    TASKFLOW_DB_PORT: '55432',
    TASKFLOW_NOTIFICATIONS_PORT: '8081',
    TASKFLOW_NOTIFICATIONS_DB_PORT: '55436',
    TASKFLOW_RABBIT_PORT: '5672',
    SMTP_PORT: '1025',
    MAIL_PORT: '8025',
    COMPOSE_PROJECT_NAME: 'taskflow',
  });
});

test('el entorno prevalece sobre el archivo privado y se ignoran otras variables', () => {
  const local = {
    COMPOSE_PROJECT_NAME: 'sprint-2',
    TASKFLOW_API_PORT: '8180',
    TASKFLOW_WEB_PORT: '4205',
    NODE_OPTIONS: '--version',
    TASKFLOW_JWT_SECRET: 'never passed to the browser',
  };
  const result = developmentSettings(local, { TASKFLOW_WEB_PORT: '4300' });
  assert.equal(result.TASKFLOW_API_PORT, '8180');
  assert.equal(result.TASKFLOW_WEB_PORT, '4300');
  assert.equal(result.COMPOSE_PROJECT_NAME, 'sprint-2');
  assert.ok(!('NODE_OPTIONS' in result));
  assert.ok(!('TASKFLOW_JWT_SECRET' in result));
});

test('los puertos y el nombre del proyecto se validan antes de levantar servicios', () => {
  for (const port of ['-1', '0', '65536', '8080.5', '1e3', 'localhost:4200']) {
    assert.throws(() => developmentSettings({}, { TASKFLOW_API_PORT: port }), /TASKFLOW_API_PORT/);
  }
  assert.throws(
    () => developmentSettings({ COMPOSE_PROJECT_NAME: '../otro' }, {}),
    /COMPOSE_PROJECT_NAME/,
  );
});

test('la integración obtiene ocho puertos distintos y evita los ocupados', async () => {
  const busy = createServer();
  busy.listen(0, '127.0.0.1');
  await once(busy, 'listening');
  try {
    const { COMPOSE_PROJECT_NAME, ...ports } = await testSettings();
    assert.match(COMPOSE_PROJECT_NAME, /^taskflow-test-[0-9a-f]{16}$/);
    assert.deepEqual(Object.keys(ports).sort(), [
      'MAIL_PORT',
      'SMTP_PORT',
      'TASKFLOW_API_PORT',
      'TASKFLOW_DB_PORT',
      'TASKFLOW_NOTIFICATIONS_DB_PORT',
      'TASKFLOW_NOTIFICATIONS_PORT',
      'TASKFLOW_RABBIT_PORT',
      'TASKFLOW_WEB_PORT',
    ]);
    assert.equal(new Set(Object.values(ports)).size, 8);
    assert.ok(!Object.values(ports).includes(String(busy.address().port)));
    assert.deepEqual(developmentSettings({}, ports), {
      ...ports,
      COMPOSE_PROJECT_NAME: 'taskflow',
    });
  } finally {
    await new Promise((resolve) => busy.close(resolve));
  }
});

test('las operaciones de la prueba de reinicio solo funcionan en proyectos desechables', () => {
  const developer = developmentSettings({}, { COMPOSE_PROJECT_NAME: 'taskflow' });
  assert.throws(() => services('test', developer), /proyecto desechable/);
});

test('la API de prueba aísla las claves y el servidor SMTP de la configuración del equipo', () => {
  const config = {
    TASKFLOW_DB_PASSWORD: 'test-password',
    SMTP_PORT: '1234',
    SMTP_HOST: '127.0.0.1',
  };
  const env = apiEnvironment(config, '4567');
  assert.equal(env.SPRING_DATASOURCE_PASSWORD, config.TASKFLOW_DB_PASSWORD);
  assert.equal(env.SERVER_PORT, '4567');
  assert.equal(env.SERVER_ADDRESS, '127.0.0.1');
  assert.equal(env.SMTP_HOST, config.SMTP_HOST);
  assert.equal(env.SMTP_PORT, config.SMTP_PORT);
  assert.equal(env.SMTP_AUTH, 'false');
  assert.equal(env.SMTP_TLS, 'false');
  assert.ok(!('TASKFLOW_JWT_SECRET' in env));
});

test('las opciones de Java del equipo no pueden cambiar los destinos en pruebas', () => {
  const keys = ['JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS', '_JAVA_OPTIONS'];
  const saved = keys.map((key) => process.env[key]);
  try {
    for (const key of keys) process.env[key] = '-Dspring.mail.host=other.invalid';
    const isolated = apiEnvironment({}, '8090', { isolated: true });
    const local = apiEnvironment({}, '8090');
    for (const key of keys) {
      assert.ok(!(key in isolated));
      assert.equal(local[key], process.env[key]);
    }
    assert.equal(isolated.SPRING_CONFIG_LOCATION, 'classpath:/');
  } finally {
    keys.forEach((key, index) => {
      if (saved[index] === undefined) delete process.env[key];
      else process.env[key] = saved[index];
    });
  }
});

test('los puertos del broker y del segundo servicio también se validan antes de iniciar', () => {
  for (const key of [
    'TASKFLOW_NOTIFICATIONS_PORT',
    'TASKFLOW_NOTIFICATIONS_DB_PORT',
    'TASKFLOW_RABBIT_PORT',
  ]) {
    assert.throws(() => developmentSettings({}, { [key]: '70000' }), new RegExp(key));
    assert.throws(() => developmentSettings({}, { [key]: '8080' }), /distintos/);
  }
});

test('la actualización conserva el JWT y la contraseña de V12 y no regenera claves parciales', () => {
  const previous = {
    TASKFLOW_DB_PASSWORD: 'original',
    TASKFLOW_JWT_SECRET: Buffer.alloc(32, 1).toString('base64'),
  };
  const added = upgradeKeys(previous);
  assert.equal(Object.keys(added).length, 3);
  assert.ok(!('TASKFLOW_DB_PASSWORD' in added));
  assert.ok(!('TASKFLOW_JWT_SECRET' in added));
  assert.ok(Object.values(added).every((key) => key.length >= 32));
  assert.equal(new Set(Object.values(added)).size, 3);
  assert.deepEqual(upgradeKeys({ ...previous, ...added }), {});
  assert.throws(() => upgradeKeys({ ...previous, TASKFLOW_SERVICE_KEY: 'truncated' }), /incomplet/);
  assert.throws(
    () => upgradeKeys({ ...previous, ...added, TASKFLOW_RABBIT_PASSWORD: '' }),
    /incomplet/,
  );
  assert.throws(
    () => upgradeKeys({ ...previous, ...added, TASKFLOW_SERVICE_KEY: '1234' }),
    /incomplet/,
  );
  assert.throws(() => upgradeKeys({}), /JWT/);
});

test('cada JVM recibe únicamente su propia base y la clave JWT permanece en la API', () => {
  const config = {
    TASKFLOW_DB_PASSWORD: 'api-only',
    TASKFLOW_NOTIFICATIONS_DB_PASSWORD: 'notifications-only',
    TASKFLOW_JWT_SECRET: 'jwt-only',
    TASKFLOW_RABBIT_PASSWORD: 'broker',
    TASKFLOW_RABBIT_PORT: '5222',
    TASKFLOW_SERVICE_KEY: 'shared-key',
    SPRING_DATASOURCE_URL: 'jdbc:postgresql://127.0.0.1:6001/taskflow',
    NOTIFICATIONS_DATASOURCE_URL: 'jdbc:postgresql://127.0.0.1:6002/notifications',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1234',
  };
  const api = apiEnvironment(config, '8181', { isolated: true });
  const notifications = notificationsEnvironment(config, '8181', '8182', { isolated: true });
  assert.equal(api.TASKFLOW_JWT_SECRET, 'jwt-only');
  assert.equal(api.SPRING_DATASOURCE_PASSWORD, 'api-only');
  assert.equal(api.SPRING_DATASOURCE_URL, config.SPRING_DATASOURCE_URL);
  assert.ok(!Object.values(api).includes('notifications-only'));
  assert.equal(notifications.SPRING_DATASOURCE_USERNAME, 'notifications');
  assert.equal(notifications.SPRING_DATASOURCE_URL, config.NOTIFICATIONS_DATASOURCE_URL);
  assert.equal(notifications.SPRING_DATASOURCE_PASSWORD, 'notifications-only');
  assert.equal(notifications.TASKFLOW_API_URL, 'http://127.0.0.1:8181');
  assert.ok(!Object.values(notifications).includes('api-only'));
  assert.ok(!Object.values(notifications).includes('jwt-only'));
  for (const env of [api, notifications]) {
    assert.equal(env.TASKFLOW_SERVICE_KEY, 'shared-key');
    assert.equal(env.TASKFLOW_RABBIT_PASSWORD, 'broker');
    assert.equal(env.TASKFLOW_RABBIT_PORT, '5222');
    assert.equal(env.SMTP_PORT, '1234');
  }
});

test('el entorno de la web y los servicios excluye los secretos heredados del lanzador', () => {
  const keys = [
    'NOTIFICATIONS_DATASOURCE_URL',
    'GRAFANA_PASSWORD',
    'SPRING_DATASOURCE_URL',
    'TASKFLOW_SERVICE_KEY',
  ];
  const initial = keys.map((key) => process.env[key]);
  try {
    for (const key of keys) process.env[key] = 'private-test';
    const env = systemEnvironment();
    for (const key of keys) assert.ok(!(key in env), key);
  } finally {
    keys.forEach((key, index) => {
      if (initial[index] === undefined) delete process.env[key];
      else process.env[key] = initial[index];
    });
  }
});

test('OTLP es opcional y se configura en las dos JVM sin heredarlo en las pruebas aisladas', () => {
  const local = {
    TASKFLOW_OTLP_ENDPOINT: 'http://127.0.0.1:4318',
    TASKFLOW_TRACE_SAMPLE_RATE: '1',
  };
  const config = developmentSettings(local, { TASKFLOW_TRACE_SAMPLE_RATE: '0.25' });
  for (const service of [
    (options) => apiEnvironment(config, '8090', options),
    (options) => notificationsEnvironment(config, '8090', '8091', options),
  ]) {
    assert.equal(service().TASKFLOW_OTLP_ENDPOINT, local.TASKFLOW_OTLP_ENDPOINT);
    assert.equal(service().TASKFLOW_TRACE_SAMPLE_RATE, '0.25');
    assert.ok(!service({ isolated: true }).TASKFLOW_OTLP_ENDPOINT);
    assert.ok(!service({ isolated: true }).TASKFLOW_TRACE_SAMPLE_RATE);
  }
  assert.ok(!developmentSettings(local, { TASKFLOW_OTLP_ENDPOINT: '' }).TASKFLOW_OTLP_ENDPOINT);
  for (const endpoint of [
    'http://user:pass@collector',
    'file:///etc',
    'http://host/path',
    'http://host/path/..',
    'http:collector',
    'http://collector:4318/?',
    'http://host/#',
    'invalid',
  ]) {
    assert.throws(
      () => developmentSettings({ TASKFLOW_OTLP_ENDPOINT: endpoint }, {}),
      /OTLP_ENDPOINT/,
    );
  }
  for (const rate of ['2', '-1', 'NaN', '0.25abc']) {
    assert.throws(
      () => developmentSettings({ TASKFLOW_TRACE_SAMPLE_RATE: rate }, {}),
      /SAMPLE_RATE/,
    );
  }
});

test('la configuración OTLP no bloquea el frontend ni el apagado de Docker', () => {
  const local = { TASKFLOW_TRACE_SAMPLE_RATE: 'invalid' };
  for (const mode of ['web', 'stop']) {
    const settings = developmentSettings(local, {}, mode);
    assert.equal(settings.TASKFLOW_WEB_PORT, '4200');
    assert.ok(!settings.TASKFLOW_TRACE_SAMPLE_RATE);
  }
});

test('Windows resuelve la JVM real del JDK activo para detener el proceso correcto', () => {
  const executable = javaExecutable();
  if (process.platform !== 'win32') return assert.equal(executable, 'java');
  assert.ok(isAbsolute(executable));
  assert.ok(existsSync(executable));
  assert.match(executable, /[\\/]bin[\\/]java\.exe$/i);
  assert.doesNotMatch(executable, /[\\/]javapath[\\/]/i);
});
