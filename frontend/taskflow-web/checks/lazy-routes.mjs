import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Angular 22 genera este grafo al compilar con --stats-json.
const { outputs } = JSON.parse(readFileSync('dist/taskflow-web/browser-stats.json', 'utf8'));

function sourcesAt(entry) {
  const file = Object.keys(outputs).find((name) => outputs[name].entryPoint === entry);
  assert.ok(file, 'No se generó una entrada independiente para ' + entry);
  const visited = new Set();
  const sources = new Set();
  function visit(chunk) {
    if (visited.has(chunk)) return;
    visited.add(chunk);
    const output = outputs[chunk];
    assert.ok(output, 'No se encontró el archivo ' + chunk);
    for (const input of Object.keys(output.inputs)) {
      if (input.startsWith('src/app/features/'))
        sources.add(input.slice('src/app/features/'.length));
    }
    for (const child of output.imports) {
      if (!child.external && child.kind !== 'dynamic-import') visit(child.path);
    }
  }
  visit(file);
  return [...sources];
}

test('el arranque mantiene las páginas fuera del JavaScript inicial', () => {
  const initial = sourcesAt('src/main.ts');
  assert.ok(initial.some((file) => file === 'auth/application/access-modes.ts'));
  assert.deepEqual(
    initial.filter((file) => file.includes('/presentation/pages/')),
    [],
  );
});

for (const [feature, page, expected, excluded] of [
  [
    'tasks',
    'desk',
    [
      'projects/infrastructure/http-project-reader.ts',
      'labels/infrastructure/http-label-reader.ts',
    ],
    [
      'collaboration/',
      'projects/infrastructure/http-project-writer.ts',
      'labels/infrastructure/http-label-writer.ts',
      'activity/',
    ],
  ],
  [
    'activity',
    'activity-page',
    ['projects/infrastructure/http-project-reader.ts'],
    [
      'collaboration/',
      'projects/infrastructure/http-project-writer.ts',
      'labels/',
      'tasks/infrastructure/',
    ],
  ],
  [
    'projects',
    'projects-page',
    ['projects/infrastructure/http-project-writer.ts', 'collaboration/state/sharing-store.ts'],
    ['labels/', 'tasks/infrastructure/'],
  ],
  [
    'labels',
    'labels-page',
    ['labels/infrastructure/http-label-writer.ts'],
    ['projects/', 'collaboration/', 'tasks/infrastructure/'],
  ],
]) {
  test('la ruta de ' + feature + ' carga solo las dependencias previstas', () => {
    const loaded = sourcesAt('src/app/features/' + feature + '/presentation/pages/' + page + '.ts');
    for (const source of expected) assert.ok(loaded.includes(source), 'Falta ' + source);
    const unexpected = loaded.filter((source) =>
      excluded.some((prefix) => source.startsWith(prefix)),
    );
    assert.deepEqual(unexpected, []);
  });
}
