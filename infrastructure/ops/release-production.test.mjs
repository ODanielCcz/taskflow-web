import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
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
import { releaseStore } from './release/store.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
test(
  'la preparación usa el archivo privado y los dos Compose archivados sin descargar ni arrancar nada',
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
      },
    });
    const open = () =>
      production(record, store.directory(record), source, true, { base, settings, internal });
    const stack = open();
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
