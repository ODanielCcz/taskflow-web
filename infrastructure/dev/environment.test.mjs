import assert from 'node:assert/strict';
import { test } from 'node:test';
import { developmentSettings } from './environment.mjs';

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
