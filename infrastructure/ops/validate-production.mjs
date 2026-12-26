import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { healthHost } from './release/health.mjs';
import { validateSmtpConfig } from './smtp-check.mjs';

export function validImages(repo, images, { legacy = false } = {}) {
  if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return false;
  const packages = { api: '', notifications: '-notifications' };
  if (!legacy) packages.web = '-web';
  if (!images || Object.keys(images).length !== Object.keys(packages).length) return false;
  const repository = 'ghcr.io/' + repo.toLowerCase();
  return Object.entries(packages).every(([service, suffix]) => {
    const ref = images[service];
    const prefix = repository + suffix + '@';
    return (
      Object.hasOwn(images, service) &&
      typeof ref === 'string' &&
      ref.startsWith(prefix) &&
      /^sha256:[0-9a-f]{64}$/.test(ref.slice(prefix.length))
    );
  });
}

function noNewPrivileges(service) {
  return service.security_opt?.some((opt) => /^no-new-privileges[:=]true$/.test(opt));
}

function validateProxy(proxy, traffic, directory, legacy, archived) {
  const ops = join(directory, 'infrastructure/ops');
  const required = [
    ['/etc/nginx/conf.d/default.conf', join(ops, 'nginx.conf')],
    ['/etc/nginx/taskflow/maintenance.conf', join(ops, 'release/maintenance.conf')],
    ['/run/taskflow-traffic', traffic],
  ];
  if (!legacy) {
    required.push(
      ['/etc/nginx/taskflow/web.conf', join(ops, 'web.conf')],
      ['/etc/nginx/conf.d/web-probe.conf', join(ops, 'release/web-probe.conf')],
    );
  }
  const mounted = required.every(([target, source]) => {
    const volumes = proxy?.volumes?.filter((v) => v.target === target) ?? [];
    if (!source || volumes.length !== 1) return false;
    const [volume] = volumes;
    return volume.type === 'bind' && volume.read_only && volume.source === source;
  });
  // Docker can mount /var/run over both /run/tls and /run/taskflow-traffic.
  const temporary = new Set(proxy?.tmpfs?.map((mount) => mount.split(':')[0]));
  if (
    !mounted ||
    temporary.has('/var/run') ||
    (!archived && (!proxy.read_only || !noNewPrivileges(proxy))) ||
    (proxy.read_only && (!temporary.has('/run') || !temporary.has('/var/cache/nginx'))) ||
    !proxy?.ports?.length ||
    proxy.ports.some(({ target }) => Number(target) !== 443)
  ) {
    throw new Error(
      'Revisa el mantenimiento, los puertos y los montajes de solo lectura del proxy.',
    );
  }
}

function validateExposure(services) {
  for (const [name, service] of Object.entries(services)) {
    if (service.privileged || service.network_mode === 'host') {
      throw new Error('Se requiere aislamiento del host para los contenedores.');
    }
    if (name === 'proxy') continue;
    for (const port of service.ports ?? []) {
      const localDashboard =
        name === 'grafana' &&
        ['127.0.0.1', '::1'].includes(port.host_ip) &&
        Number(port.target) === 3000;
      if (!localDashboard) {
        throw new Error('Solo se permiten puertos del proxy y Grafana en loopback.');
      }
    }
  }
}

function validateApplication(service, dropCapabilities) {
  if (
    !service.read_only ||
    service.build ||
    service.network_mode ||
    service.cap_add?.length ||
    (dropCapabilities && !service.cap_drop?.includes('ALL')) ||
    !noNewPrivileges(service) ||
    !service.healthcheck?.test?.length ||
    service.healthcheck.disable ||
    service.healthcheck.test[0] === 'NONE'
  ) {
    throw new Error('Revisa el aislamiento y la comprobación de salud de la aplicación.');
  }
}

function validatePrivateNetworks(services) {
  for (const [network, database, app] of [
    ['database', 'db', 'api'],
    ['notifications-database', 'notifications-db', 'notifications'],
  ]) {
    const members = Object.keys(services).filter(
      (name) => network in (services[name].networks ?? {}),
    );
    if (
      members.length !== 2 ||
      !members.includes(app) ||
      !members.includes(database) ||
      Object.keys(services[database].networks).length !== 1
    ) {
      throw new Error('Las redes de PostgreSQL deben separar los datos de cada servicio.');
    }
  }
}

function validateWeb(web, proxy) {
  if (
    web.volumes?.length ||
    web.secrets?.length ||
    Object.keys(web.environment ?? {}).length ||
    Object.keys(web.networks ?? {}).join() !== 'edge' ||
    !proxy?.depends_on?.web
  ) {
    throw new Error('Revisa el aislamiento y la comprobación de salud de Angular.');
  }
}

// Only a previously archived 4.6 release may use the two-image layout.
export function validateProduction(
  services,
  env,
  { legacy = false, directory = process.cwd(), archived = legacy } = {},
) {
  const { api, notifications, grafana, web, proxy } = services;
  const images = { api: api.image, notifications: notifications.image };
  if (!legacy) images.web = web?.image;
  if (
    !validImages(env.GITHUB_REPOSITORY, images, { legacy }) ||
    api.image !== env.TASKFLOW_IMAGE ||
    notifications.image !== env.TASKFLOW_NOTIFICATIONS_IMAGE ||
    (legacy
      ? web !== undefined || env.TASKFLOW_WEB_IMAGE !== undefined
      : web?.image !== env.TASKFLOW_WEB_IMAGE)
  ) {
    throw new Error('La referencia debe incluir el paquete esperado y su digest SHA-256.');
  }
  validateProxy(proxy, env.TASKFLOW_TRAFFIC_DIR, directory, legacy, archived);
  validateExposure(services);
  if (!legacy) {
    validatePrivateNetworks(services);
    for (const service of [api, notifications]) validateApplication(service, !archived);
    validateApplication(web, false);
    validateWeb(web, proxy);
  }
  if (
    'TASKFLOW_JWT_SECRET' in notifications.environment ||
    'TASKFLOW_PREVIOUS_SERVICE_KEY' in notifications.environment
  ) {
    throw new Error('Las claves de sesión y de transición pertenecen exclusivamente a la API.');
  }
  for (const service of [api, notifications]) {
    if (service.environment.SPRING_PROFILES_ACTIVE !== 'prod') {
      throw new Error('Ambos servicios deben usar el perfil prod.');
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
  if (
    typeof config.TASKFLOW_JWT_SECRET !== 'string' ||
    !/^[A-Za-z0-9+/]{43}=?$/.test(config.TASKFLOW_JWT_SECRET) ||
    Buffer.from(config.TASKFLOW_JWT_SECRET, 'base64').length !== 32
  )
    throw new Error('TASKFLOW_JWT_SECRET debe codificar 32 bytes en Base64.');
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
  return healthHost(env.TASKFLOW_HEALTH_URL);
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
