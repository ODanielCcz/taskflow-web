import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validateSmtpConfig } from './smtp-check.mjs';

export function validateProduction({ api, notifications, grafana }, env) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY || ''))
    throw new Error('Repositorio de origen inválido.');
  const repository = 'ghcr.io/' + env.GITHUB_REPOSITORY.toLowerCase();
  for (const [service, expected, name] of [
    [api, env.TASKFLOW_IMAGE, repository],
    [notifications, env.TASKFLOW_NOTIFICATIONS_IMAGE, repository + '-notifications'],
  ]) {
    if (
      service.image !== expected ||
      !expected?.startsWith(name + '@') ||
      !/^sha256:[0-9a-f]{64}$/.test(expected.slice(name.length + 1))
    ) {
      throw new Error('La referencia debe incluir el paquete esperado y su digest SHA-256.');
    }
    const { TASKFLOW_OTLP_ENDPOINT: endpoint, TASKFLOW_TRACE_SAMPLE_RATE: rate } =
      service.environment;
    if (!['', 'http://otel-collector:4318'].includes(endpoint))
      throw new Error('TASKFLOW_OTLP_ENDPOINT debe usar el Collector privado o permanecer vacío.');
    if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(rate))
      throw new Error('TASKFLOW_TRACE_SAMPLE_RATE debe estar entre 0 y 1.');
    validateSmtpConfig(service.environment);
  }
  const config = api.environment;
  for (const [service, role] of [
    [api, 'publisher'],
    [notifications, 'consumer'],
  ]) {
    const transport = service.environment;
    if (
      transport.TASKFLOW_INTERNAL_CA !== '/run/tls/ca.pem' ||
      transport.TASKFLOW_RABBIT_PORT !== '5671' ||
      transport.TASKFLOW_RABBIT_HOST !== 'broker' ||
      transport.TASKFLOW_RABBIT_USER !== 'taskflow-' + role ||
      !/^[!-~]{32,}$/.test(transport.TASKFLOW_RABBIT_PASSWORD)
    ) {
      throw new Error('Comprueba la identidad, la CA y las claves de AMQPS.');
    }
  }
  if (
    config.SERVER_SSL_ENABLED !== 'true' ||
    notifications.environment.TASKFLOW_API_URL !== 'https://api:8080'
  ) {
    throw new Error('La comunicación con la API requiere HTTPS interno.');
  }
  const previous = config.TASKFLOW_PREVIOUS_SERVICE_KEY;
  if (previous != null && !/^[!-~]{32,}$/.test(previous))
    throw new Error('Clave de transición inválida.');
  const keys = [
    ...(previous == null ? [] : [previous]),
    notifications.environment.TASKFLOW_RABBIT_PASSWORD,
    config.TASKFLOW_SERVICE_KEY,
    config.TASKFLOW_JWT_SECRET,
    ...new Set([config.SMTP_PASSWORD, notifications.environment.SMTP_PASSWORD]),
    grafana.environment.GF_SECURITY_ADMIN_PASSWORD,
    config.TASKFLOW_RABBIT_PASSWORD,
    config.SPRING_DATASOURCE_PASSWORD,
    notifications.environment.SPRING_DATASOURCE_PASSWORD,
  ];
  if (
    !/^[!-~]{32,}$/.test(config.TASKFLOW_SERVICE_KEY) ||
    keys.some((key) => !key) ||
    new Set(keys).size !== keys.length ||
    config.TASKFLOW_SERVICE_KEY !== notifications.environment.TASKFLOW_SERVICE_KEY
  ) {
    throw new Error(
      'Utiliza secretos distintos y una clave interna de al menos 32 caracteres ASCII visibles.',
    );
  }
  const health = URL.parse(env.TASKFLOW_HEALTH_URL);
  if (
    !health ||
    health.protocol !== 'https:' ||
    health.username ||
    health.password ||
    health.pathname !== '/actuator/health' ||
    health.search ||
    health.hash ||
    health.port === '0' ||
    !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/actuator\/health$/i.test(env.TASKFLOW_HEALTH_URL) ||
    !health.hostname
      .split('.')
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  ) {
    throw new Error('Configura TASKFLOW_HEALTH_URL con la URL HTTPS de /actuator/health.');
  }
  return health.hostname;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Never print the expanded Compose file. It includes the production credentials.
  let stack;
  try {
    stack = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    throw new Error('No se pudo leer la configuración de producción.');
  }
  const hostname = validateProduction(stack.services, process.env);
  if (process.argv[2] === '--probe-host') process.stdout.write(hostname);
}
