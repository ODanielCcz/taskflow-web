import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { localGrafana } from './local-grafana.mjs';

const jobs = [
  'taskflow',
  'notifications',
  'broker',
  'broker-queues',
  'otel-collector',
  'loki',
  'tempo',
  'taskflow-https',
];
const outcomes = [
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
];
const timestamp = 'taskflow:reminder_snapshot:timestamp_seconds';
const totals = 'taskflow:reminder_window:count24h';

export function checkSnapshot(response) {
  const data = response?.data;
  if (
    response?.status !== 'success' ||
    data?.resultType !== 'vector' ||
    !Array.isArray(data.result)
  )
    return false;
  const samples = (name) => data.result.filter(({ metric }) => metric.__name__ === name);
  const available =
    (job) =>
    ({ metric, value }) =>
      metric.job === job && value[1] === '1';
  if (!jobs.every((job) => samples('up').some(available(job)))) return false;
  if (!samples('probe_success').some(available('taskflow-https'))) return false;
  const snapshot = samples(timestamp);
  if (snapshot.length !== 1) return false;
  const [time, sampled] = snapshot[0].value;
  const age = time - Number(sampled);
  if (!(age >= 0 && age <= 90)) return false;
  const counts = samples(totals);
  return (
    counts.length === outcomes.length &&
    outcomes.every((name) =>
      counts.some(
        ({ metric, value }) =>
          metric.outcome === name && Number.isSafeInteger(+value[1]) && +value[1] >= 0,
      ),
    )
  );
}

async function verify(port) {
  const get = localGrafana(port);
  const params = new URLSearchParams({
    query: `{__name__=~"up|probe_success|${timestamp}|${totals}"}`,
  });
  const deadline = Date.now() + 120000;
  do {
    const [board, metrics] = await Promise.all([
      get('dashboards/uid/taskflow-slo'),
      get('datasources/proxy/uid/taskflow/api/v1/query?' + params),
    ]);
    if (board?.dashboard?.uid === 'taskflow-slo' && checkSnapshot(metrics)) {
      console.log(
        'Grafana verificó los ocho objetivos, el acceso HTTPS y la muestra de puntualidad.',
      );
      return;
    }
    await delay(3000);
  } while (Date.now() < deadline);
  throw new Error(
    'Revisa los objetivos de Prometheus, la sonda HTTPS, el panel y la antigüedad de las lecturas de Notificaciones.',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await verify(process.argv[2] ?? '3000');
