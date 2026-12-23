import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const base = 'src/app/';
for (const name of readdirSync(base, { recursive: true })) {
  const path = name.replaceAll('\\', '/');
  if (!path.endsWith('.ts') || path.endsWith('.spec.ts')) continue;
  const source = readFileSync(base + name, 'utf8');
  if (/@Component\s*\(/.test(source))
    test(path + ' delega el acceso remoto', () => {
      assert.doesNotMatch(source, /@angular\/common\/http|\/infrastructure\/|\bfetch\s*\(/);
    });
  if (path.includes('/application/'))
    test(path + ' independiente de UI y transporte', () => {
      assert.doesNotMatch(
        source,
        /\/infrastructure\/|\/pages\/|\/organisms\/|\/molecules\/|@angular\/common\/http/,
      );
    });
}
