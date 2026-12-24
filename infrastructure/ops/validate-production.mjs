import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function validateProduction({ api, notifications }, env) {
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
    if (service.environment.SMTP_TLS !== 'true') throw new Error('Producción requiere STARTTLS.');
  }
  const config = api.environment;
  const keys = [
    config.TASKFLOW_SERVICE_KEY,
    config.TASKFLOW_JWT_SECRET,
    config.TASKFLOW_RABBIT_PASSWORD,
    config.SPRING_DATASOURCE_PASSWORD,
    notifications.environment.SPRING_DATASOURCE_PASSWORD,
  ];
  if (
    !/^[!-~]{32,}$/.test(config.TASKFLOW_SERVICE_KEY) ||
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
    health.hash
  ) {
    throw new Error('Configura TASKFLOW_HEALTH_URL con la URL HTTPS de /actuator/health.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Never print the expanded Compose file. It includes the production credentials.
  let stack;
  try {
    stack = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    throw new Error('No se pudo leer la configuración de producción.');
  }
  validateProduction(stack.services, process.env);
}
