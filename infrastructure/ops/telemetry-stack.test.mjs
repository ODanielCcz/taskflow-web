import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const credentials = {
  TASKFLOW_DB_PASSWORD: 'test-db',
  TASKFLOW_NOTIFICATIONS_DB_PASSWORD: 'test-notifications-db',
  TASKFLOW_RABBIT_PUBLISHER_PASSWORD: 'test-publisher',
  TASKFLOW_RABBIT_CONSUMER_PASSWORD: 'test-consumer',
  TASKFLOW_SERVICE_KEY: 'test-service',
  TASKFLOW_JWT_SECRET: 'test-jwt',
  GRAFANA_PASSWORD: 'test-grafana',
  SMTP_PASSWORD: 'test-mail',
};

function stack(overrides = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(TASKFLOW_|SMTP_|GRAFANA_|COMPOSE_|HTTPS_BIND|TLS_DIR)/i.test(key),
    ),
  );
  const args = [
    'compose', '-p', 'telemetry-check', '-f', 'compose.stack.yaml', 'config', '--format', 'json',
  ];
  return JSON.parse(
    execFileSync('docker', args, {
      cwd: new URL('../../', import.meta.url),
      env: {
        ...env,
        ...credentials,
        COMPOSE_DISABLE_ENV_FILE: '1',
        TASKFLOW_MAIL_FROM: 'ops@example.org',
        SMTP_HOST: 'mail',
        ...overrides,
      },
      encoding: 'utf8',
    }),
  );
}

const { networks, services } = stack();
const connected = (a, b) => Object.keys(a.networks).some((name) => name in b.networks);

test('Prometheus recibe el directorio de alertas de TaskFlow en modo de solo lectura', () => {
  const rules = services.prometheus.volumes.find((v) => v.target === '/etc/prometheus/alerts');
  assert.ok(rules && rules.type === 'bind' && rules.read_only);
  assert.equal(rules.source, fileURLToPath(new URL('alerts', import.meta.url)));
});

test('ambas JVM alcanzan el receptor OTLP sin esperar a los almacenes ni acceder a ellos', () => {
  const collector = services['otel-collector'];
  assert.ok(collector && services.loki && services.tempo);
  for (const name of ['otel-collector', 'loki', 'tempo']) {
    const service = services[name];
    assert.ok(!service.ports && !service.privileged && service.read_only, name);
    assert.ok(Object.keys(service.networks).every((key) => networks[key].internal), name);
    assert.ok(connected(service, services.prometheus), name);
    const values = Object.values(service.environment ?? {});
    assert.ok(!Object.values(credentials).some((value) => values.includes(value)), name);
    for (const volume of service.volumes) {
      if (volume.type !== 'bind') continue;
      assert.ok(volume.read_only && !volume.source.endsWith('.sock'), name);
    }
    if (service !== collector) {
      assert.ok(connected(collector, service) && connected(services.grafana, service), name);
      assert.ok(service.volumes.some((v) => v.type === 'volume' && !v.read_only), name);
    }
    for (const app of [services.api, services.notifications]) {
      assert.ok(!(name in app.depends_on), name);
      assert.equal(connected(app, service), service === collector, name);
    }
  }
  for (const app of [services.api, services.notifications]) {
    assert.equal(app.environment.TASKFLOW_OTLP_ENDPOINT, 'http://otel-collector:4318');
    assert.equal(app.environment.TASKFLOW_TRACE_SAMPLE_RATE, '1.0');
  }
});

test('las imágenes de la pila admiten sus configuraciones sin acceso a la red', () => {
  for (const [name, ...args] of [
    ['otel-collector', 'validate', '--config=file:/dev/stdin'],
    ['loki', '-config.file=/dev/stdin', '-verify-config=true'],
    ['tempo', '-config.file=/dev/stdin', '-config.verify=true'],
  ]) {
    const { image, volumes } = services[name];
    const config = volumes.find((volume) => volume.type === 'bind');
    execFileSync(
      'docker',
      ['run', '--rm', '-i', '--network', 'none', '--read-only', image, ...args],
      { input: readFileSync(config.source) },
    );
  }
});

test('una URL vacía desactiva ambas exportaciones y se puede reducir el muestreo', () => {
  const { services } = stack({ TASKFLOW_OTLP_ENDPOINT: '', TASKFLOW_TRACE_SAMPLE_RATE: '0.25' });
  for (const app of [services.api, services.notifications]) {
    assert.equal(app.environment.TASKFLOW_OTLP_ENDPOINT, '');
    assert.equal(app.environment.TASKFLOW_TRACE_SAMPLE_RATE, '0.25');
  }
});
