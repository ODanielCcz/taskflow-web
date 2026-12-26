import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, X509Certificate } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { installSecurity } from './internal-tls.mjs';

const secret = () => randomBytes(32).toString('base64');

test('el material interno limita las claves por servicio y detecta errores antes del arranque', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'taskflow-tls-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const input = join(folder, 'input');
  const output = join(folder, 'runtime');
  const source = (name) => join(input, name + '.pem');
  const generate = (directory) =>
    execFileSync(
      'pwsh',
      [
        '-NoProfile',
        '-File',
        fileURLToPath(new URL('New-InternalTls.ps1', import.meta.url)),
        '-Directory',
        directory,
      ],
      { stdio: 'pipe' },
    );
  generate(input);
  const ca = new X509Certificate(readFileSync(source('ca')));
  assert.ok(ca.ca);
  assert.equal(existsSync(source('ca-key')), false);
  const pair = { publisher: secret(), consumer: secret() };
  installSecurity(input, output, pair);
  const publicPart = readFileSync(source('api'));
  const privatePart = readFileSync(source('api-key'));
  if (process.platform !== 'win32') {
    assert.equal(statSync(output).mode & 0o077, 0);
    assert.equal(statSync(input).mode & 0o077, 0);
    assert.equal(statSync(source('api-key')).mode & 0o077, 0);
  }
  const api = new X509Certificate(publicPart);
  assert.ok(api.verify(ca.publicKey) && !api.ca);
  assert.equal(api.checkHost('api'), 'api');
  assert.equal(api.checkIP('127.0.0.1'), '127.0.0.1');
  assert.equal(api.checkHost('broker'), undefined);
  generate(input);
  assert.ok(privatePart.equals(readFileSync(source('api-key'))));
  installSecurity(input, output, pair);
  // Compare the installed bytes before and after rejection. PEM sources may end in CRLF.
  const installed = readFileSync(join(output, 'api-key.pem'));
  assert.ok(installed.toString().trim() === privatePart.toString().trim());
  // A second valid certificate must never be mistaken for the correct service or key.
  copyFileSync(source('broker-key'), source('api-key'));
  assert.throws(() => installSecurity(input, output, pair), /api/);
  assert.ok(installed.equals(readFileSync(join(output, 'api-key.pem'))));
  copyFileSync(source('broker'), source('api'));
  assert.throws(() => installSecurity(input, output, pair), /api/);
  writeFileSync(source('api-key'), privatePart);
  writeFileSync(source('api'), Buffer.concat([publicPart, privatePart]));
  assert.throws(() => installSecurity(input, output, pair), /api/);
  writeFileSync(source('api'), publicPart);
  if (process.platform !== 'win32') {
    chmodSync(source('api-key'), 0o644);
    assert.throws(() => installSecurity(input, output, pair), /permisos/);
    chmodSync(source('api-key'), 0o600);
  }
  assert.throws(() => installSecurity(input, output, { ...pair, publisher: pair.consumer }));
  const other = join(folder, 'other');
  generate(other);
  copyFileSync(join(other, 'ca.pem'), source('ca'));
  assert.throws(() => installSecurity(input, output, pair), /api/);
  rmSync(source('api-key'));
  assert.throws(() => generate(input));
  assert.equal(existsSync(source('api-key')), false);
});
