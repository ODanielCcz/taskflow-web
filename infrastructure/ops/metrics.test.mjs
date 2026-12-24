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
  const groups = ['taskflow', 'slo'];
  for (const name of groups) assert.ok(checked.includes(name + '.rules.yml'), name);
  promtool(['test', 'rules', ...groups.map((name) => config + '/alerts/' + name + '.test.yml')]);
});

test('Grafana ofrece la vista de diagnóstico y Prometheus admite todas sus consultas', () => {
  const folder = join(ops, 'dashboards');
  const dashboards = readdirSync(folder)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')));
  const uids = new Set(dashboards.map((board) => board.uid));
  assert.equal(uids.size, dashboards.length, 'UID de Grafana repetido');
  for (const uid of ['taskflow', 'taskflow-ops', 'taskflow-slo']) assert.ok(uids.has(uid), uid);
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

function dashboardQuery(uid) {
  const { panels } = JSON.parse(readFileSync(join(ops, 'dashboards', uid + '.json'), 'utf8'));
  return (id, ref = 'A') =>
    panels.find((p) => p.id === id).targets.find((target) => target.refId === ref).expr;
}

function sample(expr, time, value) {
  return {
    expr,
    eval_time: time,
    exp_samples: value === undefined ? [] : [{ labels: '{}', value }],
  };
}

test('el diagnóstico distingue reposo de reglas ausentes y conserva las unidades de tráfico', () => {
  const query = dashboardQuery('taskflow-ops');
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

test('los objetivos distinguen falta de datos, volumen bajo, cumplimiento e incumplimiento', () => {
  const query = dashboardQuery('taskflow-slo');
  const scenario = {
    interval: '1m',
    input_series: [
      { series: 'taskflow:https_target:ratio', values: '0.999+0x4' },
      { series: 'taskflow:https_coverage:ratio24h', values: '0 0.5 1 1 1' },
      { series: 'taskflow:https_probe:success', values: '_ 0 1 1 1' },
      { series: 'taskflow:https_availability:ratio24h', values: '_ _ 0.999 0.998 1' },
      { series: 'taskflow:reminder_target:ratio', values: '0.99+0x4' },
      { series: 'taskflow:reminder_eligible:count24h', values: '_ 0 1 100 100' },
      { series: 'taskflow:reminder_punctuality:ratio24h', values: '_ _ 1 0.99 0.98' },
    ],
    promql_expr_test: [
      sample('sum(' + query(1) + ')', '0m', -1),
      sample('sum(' + query(1) + ')', '1m', 0),
      sample(query(4), '0m', -2),
      sample(query(4), '1m', -1),
      sample(query(4), '2m', 1),
      sample(query(4), '3m', 0),
      sample(query(11), '0m', -3),
      sample(query(11), '1m', -2),
      sample(query(11), '2m', -1),
      sample(query(11), '3m', 1),
      sample(query(11), '4m', 0),
    ],
  };
  promtool(['test', 'rules', '/dev/stdin'], JSON.stringify({ tests: [scenario] }));
});
