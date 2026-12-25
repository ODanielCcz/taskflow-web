import { get } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyWeb } from './web-health.mjs';

export function healthHost(url) {
  const health = typeof url === 'string' && URL.parse(url);
  if (
    !health ||
    health.protocol !== 'https:' ||
    health.username ||
    health.password ||
    health.pathname !== '/actuator/health' ||
    health.search ||
    health.hash ||
    health.port === '0' ||
    !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/actuator\/health$/i.test(url) ||
    !health.hostname
      .split('.')
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  ) {
    throw new Error('Configura TASKFLOW_HEALTH_URL con la URL HTTPS de /actuator/health.');
  }
  return health.hostname;
}

// Only historical records omit web. A present but empty reference must never downgrade a release.
export function releaseApplications(images) {
  const names = Object.hasOwn(images ?? {}, 'web')
    ? ['api', 'notifications', 'web']
    : ['api', 'notifications'];
  if (
    !names.every((name) => typeof images?.[name] === 'string' && /^[^-\s]\S*$/.test(images[name]))
  )
    throw new Error('Revisa las referencias de las imágenes del despliegue.');
  return names;
}

function healthyContainer(compose, docker, service, reference) {
  // Match the local image ID, not a registry manifest digest or a mutable tag.
  const id = compose('ps', '--all', '--quiet', service).trim();
  if (!/^[a-f0-9]{12,64}$/.test(id)) return false;
  const expected = docker('image', 'inspect', '--format', '{{.Id}}', reference).trim();
  if (!/^sha256:[a-f0-9]{64}$/.test(expected)) return false;
  // Full inspect includes environment secrets and health check logs.
  const fields = '{{.State.Status}}|{{.State.Health.Status}}|{{.Image}}';
  const actual = docker('container', 'inspect', '--format', fields, id).trim();
  return actual === 'running|healthy|' + expected;
}

function subscribed(compose) {
  const list = (...args) =>
    JSON.parse(compose('exec', '-T', 'broker', 'rabbitmqctl', '-q', ...args, '--formatter=json'));
  const consumers = list('list_consumers', '-p', '/');
  const active = new Set(
    consumers
      .filter((row) => row.queue_name === 'taskflow.notifications' && row.active === true)
      .map((row) => row.channel_pid),
  );
  if (!active.size) return false;
  return list('list_channels', 'pid', 'user', 'vhost').some(
    (channel) =>
      channel.vhost === '/' &&
      channel.user === 'taskflow-consumer' &&
      typeof channel.pid === 'string' &&
      channel.pid.length > 0 &&
      active.has(channel.pid),
  );
}

async function publicHealth(url, ca, timeoutMs) {
  // https.get never follows redirects. The same deadline covers handshake, headers and body.
  const response = await new Promise((resolve, reject) => {
    get(
      url,
      {
        agent: false,
        ca,
        minVersion: 'TLSv1.2',
        rejectUnauthorized: true,
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      },
      resolve,
    ).on('error', reject);
  });
  try {
    const type = response.headers['content-type'] ?? '';
    if (
      response.statusCode !== 200 ||
      !/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;.*)?$/i.test(type)
    )
      return false;
    let length = 0;
    const chunks = [];
    for await (const chunk of response) {
      length += chunk.length;
      if (length > 65536) return false;
      chunks.push(chunk);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return JSON.parse(text)?.status === 'UP';
  } finally {
    response.destroy();
  }
}

export async function verifyRelease({
  compose,
  docker,
  images,
  url,
  probe,
  ca,
  publish,
  attempts = 6,
  retryMs = 2500,
  timeoutMs = 5000,
}) {
  healthHost(url);
  const applications = releaseApplications(images);
  if (ca !== undefined && (!(typeof ca === 'string' || Buffer.isBuffer(ca)) || !ca.length))
    throw new Error('Indica una CA válida para la comprobación HTTPS.');
  if (
    !Number.isInteger(attempts) ||
    attempts < 1 ||
    attempts > 20 ||
    !Number.isInteger(retryMs) ||
    retryMs < 0 ||
    retryMs > 30000 ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 30000
  ) {
    throw new Error(
      'Revisa las referencias de imagen y los límites de comprobación del despliegue.',
    );
  }
  const check = probe ?? ((target) => publicHealth(target, ca, timeoutMs));
  let opened = false;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let stage;
    try {
      for (const service of applications) {
        stage = 'contenedor e imagen de ' + service;
        if (!healthyContainer(compose, docker, service, images[service])) throw new Error();
      }
      stage = 'suscripción de Notificaciones en RabbitMQ';
      if (!subscribed(compose)) throw new Error();
      if (!opened && publish) {
        stage = 'inicio del proxy';
        await publish();
        opened = true;
      }
      stage = 'salud pública por HTTPS';
      if ((await check(url)) !== true) throw new Error();
      if (applications.includes('web')) {
        stage = 'la web y sus archivos PWA';
        verifyWeb(compose, timeoutMs);
      }
      return;
    } catch {
      // Never propagate raw CLI diagnostics, HTTP response bodies or URLs.
      if (attempt === attempts || stage === 'inicio del proxy')
        throw new Error('Falló la comprobación de ' + stage + '.');
    }
    if (retryMs) await delay(retryMs);
  }
}
