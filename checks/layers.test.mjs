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

const levels = ['atoms', 'molecules', 'organisms', 'templates'];
for (const level of levels) {
  for (const file of readdirSync(base + 'shared/' + level, { recursive: true })) {
    if (!file.endsWith('.ts') || file.endsWith('.spec.ts')) continue;
    test(level + '/' + file + ' respeta el diseño atómico', () => {
      const code = readFileSync(base + 'shared/' + level + '/' + file, 'utf8');
      for (const [, path] of code.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
        const parts = path.split('/');
        assert.ok(!parts.some((p) => ['tasks', 'account', 'auth', 'pages'].includes(p)), path);
        assert.ok(!parts.some((p) => levels.indexOf(p) > levels.indexOf(level)), path);
      }
    });
  }
}
