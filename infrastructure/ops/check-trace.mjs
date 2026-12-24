import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

const api = 'taskflow-api';
const notifications = 'taskflow-notifications';
// Parents are operation names so delivery order and batch boundaries do not matter.
const expected = [
  [api, 'reminders.schedule', 'ok'],
  [api, 'events.publish', 'confirmed', 'reminders.schedule'],
  [notifications, 'events.consume', 'ack', 'events.publish'],
  [notifications, 'reminders.dispatch', 'sent', 'events.consume'],
  [notifications, 'reminders.authorize', 'ready', 'reminders.dispatch'],
  [api, 'internal.authorize', 'ok', 'reminders.authorize'],
  [notifications, 'reminders.smtp', 'accepted', 'reminders.dispatch'],
  [notifications, 'reminders.receipt', 'accepted', 'reminders.dispatch'],
  [api, 'internal.receipt', 'ok', 'reminders.receipt'],
];

function attribute(obj, key) {
  return obj?.attributes?.find((field) => field.key === key)?.value?.stringValue;
}

function hex(value) {
  return Buffer.from(value || '', 'base64').toString('hex');
}

const safeAttributes = new Set([
  'taskflow.result',
  'http.request.method',
  'http.response.status_code',
  'http.route',
]);

function checkPrivacy(tempo, loki) {
  // Never include signal payloads in diagnostics, even if an assertion fails.
  const sensitive =
    /@|authorization|bearer |service[-_]key|password|prueba de entrega|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i;
  const violation = 'Se detectaron datos que incumplen la política de privacidad en la telemetría.';
  if (sensitive.test(JSON.stringify([tempo, loki]))) throw new Error(violation);
  for (const batch of tempo?.batches ?? []) {
    for (const scope of batch.scopeSpans ?? []) {
      for (const span of scope.spans ?? []) {
        if (
          span.events?.length ||
          span.status?.message ||
          span.attributes?.some(({ key }) => !safeAttributes.has(key))
        )
          throw new Error(violation);
      }
    }
  }
}

export function verifyDelivery(id, tempo, loki) {
  checkPrivacy(tempo, loki);
  const spans = [];
  const logs = loki?.data?.result ?? [];
  for (const batch of tempo?.batches ?? []) {
    const service = attribute(batch.resource, 'service.name');
    for (const scope of batch.scopeSpans ?? []) {
      for (const span of scope.spans ?? []) {
        const spanId = hex(span.spanId);
        if (hex(span.traceId) !== id || !/^[0-9a-f]{16}$/.test(spanId) || spanId === '0'.repeat(16))
          continue;
        const result = attribute(span, 'taskflow.result');
        const logged = logs.some(
          ({ stream, values }) =>
            stream.trace_id === id &&
            stream.span_id === spanId &&
            stream.service_name === service &&
            stream.taskflow_result === result &&
            values.some(([, body]) => body === span.name),
        );
        if (logged)
          spans.push({
            service,
            result,
            name: span.name,
            id: spanId,
            parent: hex(span.parentSpanId),
          });
      }
    }
  }

  // A redelivery can have another successful acknowledgement. All children must belong
  // to one actual attempt, regardless of the order in which Tempo returns the spans.
  function complete(parent, parentId) {
    return expected
      .filter(([, , , source]) => source === parent)
      .every(([service, operation, result]) =>
        spans.some(
          (span) =>
            span.parent === parentId &&
            span.name === 'taskflow.' + operation &&
            span.service === service &&
            span.result === result &&
            complete(operation, span.id),
        ),
      );
  }
  return complete(undefined, '');
}

export function linkedSources(loki, tempo) {
  const links = tempo?.jsonData?.tracesToLogsV2;
  return Boolean(
    links?.datasourceUid === 'loki' &&
    links.filterByTraceID &&
    links.tags?.some(({ key, value }) => key === 'service.name' && value === 'service_name') &&
    loki?.jsonData?.derivedFields?.some(
      (field) =>
        field.datasourceUid === 'tempo' &&
        field.matcherRegex === '^trace_id$' &&
        field.matcherType === 'label' &&
        field.url === '${__value.raw}',
    ),
  );
}

export async function grafanaJSON(url, authorization) {
  let response;
  try {
    response = await fetch(url, {
      headers: { authorization, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return null;
  }
  if (response.status === 401 || response.status === 403)
    throw new Error('Grafana rechazó las credenciales de .local/stack.env.');
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

async function checkTrace(id, port) {
  if (!/^[0-9a-f]{32}$/.test(id))
    throw new Error('Falta X-Trace-Id. Activa OTLP y el muestreo local a 1.0.');
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)
    throw new Error('Puerto de Grafana inválido.');
  const file = new URL('../../.local/stack.env', import.meta.url);
  const { GRAFANA_PASSWORD: password } = parseEnv(readFileSync(file, 'utf8'));
  if (!password) throw new Error('Configura GRAFANA_PASSWORD en la pila local.');
  const authorization = 'Basic ' + Buffer.from('admin:' + password).toString('base64');
  const base = 'http://127.0.0.1:' + port + '/api/datasources/';
  const query = (path) => grafanaJSON(base + path, authorization);
  const params = new URLSearchParams({
    query: `{service_name=~"taskflow-api|taskflow-notifications"} | trace_id="${id}"`,
    since: '15m',
    limit: '100',
  });
  const deadline = Date.now() + 90000;
  do {
    const [tempo, loki, logsSource, traceSource] = await Promise.all([
      query('proxy/uid/tempo/api/traces/' + id),
      query('proxy/uid/loki/loki/api/v1/query_range?' + params),
      query('uid/loki'),
      query('uid/tempo'),
    ]);
    if (linkedSources(logsSource, traceSource) && verifyDelivery(id, tempo, loki)) {
      console.log(`Grafana verificó la traza ${id} y los registros de sus nueve operaciones.`);
      return;
    }
    await delay(2000);
  } while (Date.now() < deadline);
  throw new Error(
    'Grafana no recuperó la entrega completa en 90 segundos. Revisa Tempo y Loki para ' + id,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await checkTrace(process.argv[2], process.argv[3]);
