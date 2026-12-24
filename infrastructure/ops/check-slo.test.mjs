import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSnapshot } from './check-slo.mjs';

function snapshot() {
  const sample = (name, job, value = 1, outcome) => ({
    metric: { __name__: name, job, outcome },
    value: [500, String(value)],
  });
  const result = [
    'taskflow',
    'notifications',
    'broker',
    'broker-queues',
    'otel-collector',
    'loki',
    'tempo',
    'taskflow-https',
  ].map((job) => sample('up', job));
  result.push(
    sample('probe_success', 'taskflow-https'),
    sample('taskflow:reminder_snapshot:timestamp_seconds', undefined, 470),
  );
  for (const name of [
    'on_time',
    'late',
    'failed',
    'unknown',
    'pending',
    'unmeasured',
    'deferred',
    'omitted',
    'unconfirmed',
    'clock_skew',
  ])
    result.push(sample('taskflow:reminder_window:count24h', undefined, 0, name));
  return { status: 'success', data: { resultType: 'vector', result } };
}

test('el comprobador valida la sonda, la cobertura de la muestra y los diez resultados incluso en reposo', () => {
  assert.ok(checkSnapshot(snapshot()));
  assert.equal(checkSnapshot(null), false);
  for (const change of [
    (r) => r.pop(),
    (r) => (r[3].value[1] = '0'),
    (r) => (r[8].value[1] = '0'),
    (r) => (r[8].metric.job = 'otro'),
    (r) => (r[9].value[1] = '409'),
    (r) => (r[9].value[1] = '501'),
    (r) => (r[10].metric.outcome = 'otro'),
    (r) => (r[11].value[1] = 'NaN'),
  ]) {
    const { data } = snapshot();
    change(data.result);
    assert.equal(checkSnapshot({ status: 'success', data }), false);
  }
});
