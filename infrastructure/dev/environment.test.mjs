import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { apiEnvironment, developmentSettings, services, testSettings } from './environment.mjs';

test('los valores predeterminados permiten iniciar una copia nueva', () => {
  assert.deepEqual(developmentSettings({}, {}), {
    TASKFLOW_API_PORT: '8080',
    TASKFLOW_WEB_PORT: '4200',
    TASKFLOW_DB_PORT: '55432',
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

test('la integración obtiene cinco puertos distintos y evita los ocupados', async () => {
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
      'TASKFLOW_WEB_PORT',
    ]);
    assert.equal(new Set(Object.values(ports)).size, 5);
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
