import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);

test('la entrada de k6 conserva UTF-8 aunque la consola use otra codificación', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'taskflow-stdin-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const file = join(temp, 'load.js');
  const source = "check(res, { 'respuesta válida': r => r.status === 200 });\n";
  writeFileSync(file, source);
  const probe = `
    $ErrorActionPreference = 'Stop'
    . ./infrastructure/ops/StackTools.ps1
    $previous = [Console]::InputEncoding
    try {
      [Console]::InputEncoding = [Text.Encoding]::ASCII
      $read = 'process.stdout.write(require("node:fs").readFileSync(0).toString("hex"))'
      Invoke-StackCommand -Program node -Arguments @('-e', $read) -InputFile $env:PROBE_FILE -Capture
    } finally { [Console]::InputEncoding = $previous }
  `;
  const received = execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', probe], {
    cwd: root,
    env: { ...process.env, PROBE_FILE: file },
    encoding: 'utf8',
  });
  assert.equal(received.trim(), Buffer.from(source).toString('hex'));
});
