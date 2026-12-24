import assert from 'node:assert/strict';
import { test } from 'node:test';
import { grafanaJSON } from './local-grafana.mjs';
import { linkedSources, verifyDelivery } from './check-trace.mjs';

const trace = '65b9bb653dd29891e26a904db9401484';
const encode = (hex) => Buffer.from(hex, 'hex').toString('base64');
const operations = [
  ['api', 'reminders.schedule', 'ok'],
  ['api', 'events.publish', 'confirmed', 0],
  ['notifications', 'events.consume', 'ack', 1],
  ['notifications', 'reminders.dispatch', 'sent', 2],
  ['notifications', 'reminders.authorize', 'ready', 3],
  ['api', 'internal.authorize', 'ok', 4],
  ['notifications', 'reminders.smtp', 'accepted', 3],
  ['notifications', 'reminders.receipt', 'accepted', 3],
  ['api', 'internal.receipt', 'ok', 7],
];
const spanId = (index) => (index + 1).toString().padStart(16, '0');

function example() {
  const batches = [];
  const result = [];
  for (const [index, [source, op, outcome, parent]] of operations.entries()) {
    const name = 'taskflow.' + op;
    const service = 'taskflow-' + source;
    const span = {
      name,
      spanId: encode(spanId(index)),
      traceId: encode(trace),
      parentSpanId: parent === undefined ? '' : encode(spanId(parent)),
      attributes: [{ key: 'taskflow.result', value: { stringValue: outcome } }],
    };
    batches.push({
      resource: { attributes: [{ key: 'service.name', value: { stringValue: service } }] },
      scopeSpans: [{ spans: [span] }],
    });
    result.push({
      stream: {
        service_name: service,
        trace_id: trace,
        span_id: spanId(index),
        taskflow_result: outcome,
      },
      values: [['1', name]],
    });
  }
  return [{ batches }, { data: { result } }];
}

test('la entrega completa se reconoce sin depender del orden ni de la agrupación de Tempo', () => {
  const [tempo, loki] = example();
  tempo.batches[0].scopeSpans.push(...tempo.batches.splice(1, 1)[0].scopeSpans);
  tempo.batches.reverse();
  loki.data.result.reverse();
  assert.ok(verifyDelivery(trace, tempo, loki));
});

test('la comprobación requiere los padres y los registros de ese mismo flujo en las dos JVM', () => {
  for (const alter of [
    (batches) => batches.pop(),
    (batches) => (batches[4].scopeSpans[0].spans[0].parentSpanId = encode(spanId(0))),
    (batches) => (batches[1].scopeSpans[0].spans[0].traceId = encode('1'.repeat(32))),
    (batches) => (batches[2].resource.attributes[0].value.stringValue = 'taskflow-api'),
    (batches, logs) => logs.shift(),
    (batches, logs) => (logs[4].stream.taskflow_result = 'unavailable'),
    (batches, logs) => (logs[8].stream.span_id = spanId(1)),
    (batches, logs) => (logs[5].stream.trace_id = '0'.repeat(32)),
    (batches, logs) => (logs[5].values[0][1] = 'otra operación'),
  ]) {
    const [tempo, loki] = example();
    alter(tempo.batches, loki.data.result);
    assert.equal(verifyDelivery(trace, tempo, loki), false);
  }
});

test('el verificador detecta contenido sensible aunque el grafo de padres sea correcto', () => {
  const [tempo, loki] = example();
  tempo.batches[6].scopeSpans[0].spans[0].attributes.push({
    key: 'unexpected',
    value: { stringValue: 'secret@example.org' },
  });
  assert.throws(() => verifyDelivery(trace, tempo, loki), /privacidad/);
  const [clean] = example();
  loki.data.result[0].stream.email = 'secret@example.org';
  assert.throws(() => verifyDelivery(trace, clean, loki), /privacidad/);
});

test('una reentrega con un segundo acuse preserva la rama completa en cualquier orden', () => {
  const [tempo, loki] = example();
  const duplicate = structuredClone(tempo.batches[2]);
  duplicate.scopeSpans[0].spans[0].spanId = encode(spanId(10));
  tempo.batches.unshift(duplicate);
  const extra = structuredClone(loki.data.result[2]);
  extra.stream.span_id = spanId(10);
  loki.data.result.unshift(extra);
  assert.ok(verifyDelivery(trace, tempo, loki));
  tempo.batches.reverse();
  assert.ok(verifyDelivery(trace, tempo, loki));
});

test('dos ramas incompletas no se pueden combinar en una entrega válida', () => {
  const [tempo, loki] = example();
  const other = structuredClone(tempo.batches[3]);
  other.scopeSpans[0].spans[0].spanId = encode(spanId(11));
  tempo.batches.push(other);
  const extra = structuredClone(loki.data.result[3]);
  extra.stream.span_id = spanId(11);
  loki.data.result.push(extra);
  tempo.batches[7].scopeSpans[0].spans[0].parentSpanId = encode(spanId(11));
  assert.equal(verifyDelivery(trace, tempo, loki), false);
});

test('los enlaces aprovisionados permiten navegar entre la traza y sus registros', () => {
  const field = {
    datasourceUid: 'tempo',
    matcherRegex: '^trace_id$',
    matcherType: 'label',
    url: '${__value.raw}',
  };
  const links = {
    datasourceUid: 'loki',
    filterByTraceID: true,
    tags: [{ key: 'service.name', value: 'service_name' }],
  };
  const loki = { jsonData: { derivedFields: [field] } };
  const tempo = { jsonData: { tracesToLogsV2: links } };
  assert.ok(linkedSources(loki, tempo));
  assert.equal(linkedSources(null, tempo), false);
  assert.equal(linkedSources(loki, null), false);
  links.filterByTraceID = false;
  assert.equal(linkedSources(loki, tempo), false);
  links.filterByTraceID = true;
  field.datasourceUid = 'another';
  assert.equal(linkedSources(loki, tempo), false);
});

test('un fallo transitorio permite otra lectura y las credenciales rechazadas detienen la prueba', async (t) => {
  const responses = [
    () => Promise.reject(new Error('datos privados')),
    () => new Response('datos privados'),
    () => new Response('', { status: 503 }),
    () => Response.json({ ok: true }),
    () => new Response('', { status: 401 }),
  ];
  t.mock.method(globalThis, 'fetch', () => responses.shift()());
  const query = () => grafanaJSON('http://127.0.0.1:3000/api', 'test');
  for (let i = 0; i < 3; i++) assert.equal(await query(), null);
  assert.deepEqual(await query(), { ok: true });
  await assert.rejects(query(), /credenciales/);
});

test('ningún atributo de negocio de un tramo puede copiarse en la entrega de diagnóstico', () => {
  const [tempo, loki] = example();
  tempo.batches[0].scopeSpans[0].spans[0].attributes.push({
    key: 'task.title',
    value: { stringValue: 'Reservar consulta' },
  });
  assert.throws(() => verifyDelivery(trace, tempo, loki), /privacidad/);
});
