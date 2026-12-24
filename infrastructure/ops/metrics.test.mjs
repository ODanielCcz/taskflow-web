import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ops = fileURLToPath(new URL('.', import.meta.url));
const config = '/etc/prometheus';
const image = 'prom/prometheus:v3.5.0';

function promtool(args, input) {
  // The local checkout can be private. Only expose the two read-only mounts to this offline check.
  return execFileSync(
    'docker',
    [
      'run', '--rm', '-i', '--network', 'none', '--read-only', '--tmpfs', '/tmp',
      '--user', '0:0',
      '-v', join(ops, 'prometheus.yml') + ':' + config + '/prometheus.yml:ro',
      '-v', join(ops, 'alerts') + ':' + config + '/alerts:ro',
      '--entrypoint', '/bin/promtool', image, ...args,
    ],
    { encoding: 'utf8', input },
  );
}

test('Prometheus carga las reglas del montaje y comprueba activación y recuperación', () => {
  const checked = promtool(['check', 'config', config + '/prometheus.yml']);
  assert.ok(checked.includes('taskflow.rules.yml'), 'La configuración no carga las alertas');
  promtool(['test', 'rules', config + '/alerts/taskflow.test.yml']);
});

test('Grafana ofrece la vista de diagnóstico y Prometheus admite todas sus consultas', () => {
  const folder = join(ops, 'dashboards');
  const dashboards = readdirSync(folder)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')));
  const uids = new Set(dashboards.map((board) => board.uid));
  assert.equal(uids.size, dashboards.length, 'UID de Grafana repetido');
  for (const uid of ['taskflow', 'taskflow-ops']) assert.ok(uids.has(uid), uid);
  const groups = dashboards.map(({ uid, panels }, index) => {
    const rules = [];
    for (const panel of panels) {
      for (const target of panel.targets) {
        const source = target.datasource ?? panel.datasource;
        if (source.type === 'loki') {
          assert.equal(source.uid, 'loki');
          continue;
        }
        assert.equal(source.uid, 'taskflow');
        const record = ['dashboard', index, 'panel', panel.id, target.refId].join('_');
        rules.push({ record, expr: target.expr });
      }
    }
    assert.ok(rules.length, uid);
    return { name: uid, rules };
  });
  promtool(['check', 'rules', '--lint-fatal', '/dev/stdin'], JSON.stringify({ groups }));
});

test('el diagnóstico distingue reposo de reglas ausentes y conserva las unidades de tráfico', () => {
  const { panels } = JSON.parse(readFileSync(join(ops, 'dashboards', 'taskflow-ops.json'), 'utf8'));
  const query = (id, ref = 'A') =>
    panels.find((p) => p.id === id).targets.find((target) => target.refId === ref).expr;
  const sample = (expr, time, value) => ({
    expr,
    eval_time: time,
    exp_samples: value === undefined ? [] : [{ labels: '{}', value }],
  });
  const scenario = {
    interval: '1m',
    input_series: [
      { series: 'taskflow:readiness:success2m{job="taskflow"}', values: '_ 1 1' },
      { series: 'taskflow:http_requests:increase5m{job="taskflow"}', values: '_ 600 600' },
      { series: 'taskflow:smtp_attempts:increase5m{job="notifications"}', values: '_ 15 15' },
      { series: 'ALERTS{alertname="TaskFlowHttpSlow",alertstate="firing"}', values: '_ _ 1' },
    ],
    promql_expr_test: [
      sample(query(2), '0m'),
      sample(query(2, 'B'), '0m'),
      sample(query(2), '1m', 0),
      sample(query(2), '2m', 1),
      sample('sum(' + query(3) + ')', '1m', 0),
      sample('count(' + query(3) + ')', '2m', 1),
      sample('sum(' + query(4) + ')', '1m', 2),
      sample('sum(' + query(7) + ')', '1m', 3),
    ],
  };
  promtool(['test', 'rules', '/dev/stdin'], JSON.stringify({ tests: [scenario] }));
});
