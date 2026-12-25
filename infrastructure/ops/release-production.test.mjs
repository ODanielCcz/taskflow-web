import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { production } from './release.mjs';
import { configurationFingerprint, releaseStore } from './release/store.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Recreate the two-file release layout of eb16989. The fixture is the archived overlay
// from 4.6. CI and a source ZIP can exercise it without fetching Git history.
function historicalRelease(store, images) {
  const { api, notifications } = images;
  const record = store.stage(root, {
    commit: 'eb16989fb87717a9ee2279baf4a2ae8ecb441970',
    hostname: 'api',
    images,
  });
  const archive = store.directory(record);
  for (const file of [
    'compose.web.yaml',
    'infrastructure/ops/web.conf',
    'infrastructure/ops/release/web-probe.conf',
  ])
    rmSync(join(archive, file));
  copyFileSync(
    join(root, 'infrastructure/ops/fixtures/compose.release-4.6.yaml'),
    join(archive, 'compose.release.yaml'),
  );
  const { id, commit, hostname } = record;
  return {
    id,
    commit,
    hostname,
    images: { api, notifications },
    config: configurationFingerprint(archive),
    schema: { pairId: randomUUID(), api: 'a'.repeat(64), notifications: 'b'.repeat(64) },
  };
}

test(
  'el servidor abre los archivos de 4.6 y 5.1 y detecta cambios posteriores sin descargar ni arrancar nada',
  { skip: process.platform !== 'linux' },
  (t) => {
    const base = mkdtempSync(join(tmpdir(), 'taskflow-release-check-'));
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const internal = join(base, 'internal');
    const tls = join(base, 'public');
    const settings = join(base, 'production.env');
    mkdirSync(tls);
    execFileSync(
      'pwsh',
      ['-NoProfile', '-File', 'infrastructure/ops/New-InternalTls.ps1', '-Directory', internal],
      { cwd: root, stdio: 'pipe' },
    );
    copyFileSync(join(internal, 'api.pem'), join(tls, 'cert.pem'));
    copyFileSync(join(internal, 'api-key.pem'), join(tls, 'key.pem'));
    const values = [
      'TASKFLOW_DB_PASSWORD',
      'TASKFLOW_NOTIFICATIONS_DB_PASSWORD',
      'TASKFLOW_RABBIT_PUBLISHER_PASSWORD',
      'TASKFLOW_RABBIT_CONSUMER_PASSWORD',
      'TASKFLOW_JWT_SECRET',
      'TASKFLOW_SERVICE_KEY',
      'GRAFANA_PASSWORD',
      'SMTP_PASSWORD',
    ].map((key) => key + '=' + randomBytes(32).toString('base64'));
    values.push(
      'SMTP_HOST=mail.example.test',
      'SMTP_AUTH=true',
      'SMTP_TLS=true',
      'SMTP_USER=mail',
      'TLS_DIR=' + tls,
      'TASKFLOW_MAIL_FROM=notice@example.test',
    );
    writeFileSync(settings, values.join('\n') + '\n', { mode: 0o600 });
    const repo = 'grupo/taskflow';
    const source = {
      ...process.env,
      GITHUB_REPOSITORY: repo,
      COMPOSE_PROFILES: 'local',
      SMTP_TLS: 'false',
      TASKFLOW_HEALTH_URL: 'https://api/actuator/health',
    };
    const store = releaseStore(base, repo);
    store.read();
    const record = store.stage(root, {
      commit: '1'.repeat(40),
      hostname: 'api',
      images: {
        api: 'ghcr.io/grupo/taskflow@sha256:' + 'a'.repeat(64),
        notifications: 'ghcr.io/grupo/taskflow-notifications@sha256:' + 'b'.repeat(64),
        web: 'ghcr.io/grupo/taskflow-web@sha256:' + 'c'.repeat(64),
      },
    });
    const paths = { base, settings, internal };
    const old = historicalRelease(store, record.images);
    store.save({ current: old, previous: null, pending: record });
    const { current } = store.read();
    const stale = { ...source, TASKFLOW_WEB_IMAGE: 'taskflow-web:local' };
    production(current, store.directory(current), stale, false, paths).checkInputs();
    const active = { ...record, schema: old.schema };
    store.save({ current: active, previous: old, pending: null });
    assert.deepEqual(store.read().previous, old);
    store.save({ current: old, previous: active, pending: null });
    assert.deepEqual(store.read().current, old);
    const open = () => production(record, store.directory(record), source, true, paths);
    const stack = open();
    stack.checkInputs();
    const web = 'infrastructure/ops/web.conf';
    const file = join(store.directory(record), web);
    appendFileSync(file, '# edit during pull\n');
    assert.throws(stack.checkInputs, /configuración/);
    assert.throws(stack.allowTraffic, /configuración/);
    copyFileSync(join(root, web), file);
    stack.checkInputs();
    appendFileSync(settings, 'SMTP_PORT=2525\n');
    assert.throws(stack.checkInputs, /cambiado/);
    const rotated = open();
    appendFileSync(join(internal, 'broker.pem'), '\n');
    assert.throws(rotated.checkInputs, /cambiado/);
    chmodSync(settings, 0o644);
    assert.throws(open, /0600/);
    chmodSync(settings, 0o600);
    copyFileSync(join(internal, 'broker-key.pem'), join(tls, 'key.pem'));
    assert.throws(open, /certificado/);
  },
);
