import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';

const base = resolve('src/app');
const { config } = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, process.cwd());
const levels = ['atoms', 'molecules', 'organisms', 'templates', 'pages'];
const layers = ['domain', 'application', 'state', 'infrastructure', 'presentation', 'providers'];

// Solo se permiten estas entradas desde otras funcionalidades. Los alias y las
// rutas relativas se resuelven con el mismo tsconfig que utiliza el compilador.
const projectCatalog = [
  'projects/catalog-providers',
  'projects/state/project-catalog',
  'projects/presentation/project-options',
];
const access = {
  account: [],
  activity: [...projectCatalog, 'tasks/presentation/priorities'],
  auth: [],
  collaboration: [],
  design: [],
  labels: [],
  projects: [
    'collaboration/application/collaboration',
    'collaboration/domain/membership',
    'collaboration/presentation/organisms/project-members',
    'collaboration/presentation/role-labels',
    'collaboration/providers',
    'collaboration/state/sharing-store',
  ],
  reminders: [],
  tasks: [
    ...projectCatalog,
    'projects/domain/project',
    'labels/catalog-providers',
    'labels/domain/label',
    'labels/state/label-catalog',
    'reminders/presentation/organisms/reminder-form',
    'reminders/presentation/organisms/reminder-inbox',
    'reminders/providers',
    'reminders/state/reminder-store',
  ],
};

function describe(path) {
  const [root, feature, folder, level] = path.split('/');
  if (root === 'features') {
    assert.ok(
      Object.hasOwn(access, feature),
      'Funcionalidad sin declarar en checks/layers.test.mjs — ' + feature,
    );
    const layer = folder === 'catalog-providers' ? 'providers' : folder;
    assert.ok(layers.includes(layer), 'Capa sin definir — ' + path);
    return { root, feature, layer, level: levels.indexOf(level) };
  }
  return { root, level: root === 'shared' && feature === 'ui' ? levels.indexOf(folder) : -1 };
}

function dependencies(path, source) {
  return ts.preProcessFile(source, true, true).importedFiles.map(({ fileName: specifier }) => {
    const { resolvedModule } = ts.resolveModuleName(
      specifier,
      resolve(base, path + '.ts'),
      options,
      ts.sys,
    );
    assert.ok(resolvedModule, 'Importación sin resolver — ' + path + ' → ' + specifier);
    if (resolvedModule.isExternalLibraryImport) return specifier;
    return relative(base, resolvedModule.resolvedFileName)
      .replaceAll('\\', '/')
      .replace(/(?:\.d)?\.ts$/, '');
  });
}

function checkEdge(path, target) {
  const from = describe(path);
  const to = describe(target);
  const edge = path + ' → ' + target;
  if (from.feature === 'tasks' && from.layer === 'presentation') {
    assert.ok(!['core/live', 'core/offline'].includes(target), edge);
  }
  const external = target.startsWith('@') || target === 'rxjs' || target.startsWith('rxjs/');
  if (from.root === 'core' || from.root === 'shared') {
    assert.ok(
      external ||
        to.root === 'core' ||
        (from.root === 'shared' && to.root === 'shared') ||
        (from.root === 'core' && target === '../pwa/drafts'),
      edge,
    );
  }
  if (from.feature && to.feature && from.feature !== to.feature) {
    assert.ok(access[from.feature].includes(target.slice('features/'.length)), edge);
  }
  if (from.level >= 0) {
    assert.ok(to.level <= from.level, edge);
    if (from.level < levels.indexOf('pages')) {
      assert.ok(!['providers', 'state'].includes(to.layer), edge);
    }
  }
  if (!from.feature) return;
  if (from.layer === 'domain' || from.layer === 'application') {
    assert.ok(
      to.layer === 'domain' || (from.layer === 'application' && to.layer === 'application'),
      edge,
    );
    return;
  }
  if (from.layer !== 'infrastructure') {
    assert.doesNotMatch(target, /^(?:@angular\/common\/http|core\/http\/|core\/query-cache)/, edge);
  }
  if (from.layer === 'infrastructure') {
    assert.doesNotMatch(target, /^(?:@angular\/router|core\/ui|core\/state\/)/, edge);
    // Account and authentication endpoints use session-specific errors and credentials.
    if (!['auth', 'account'].includes(from.feature)) {
      assert.doesNotMatch(target, /^(?:@angular\/common\/http|core\/query-cache)/, edge);
    }
  }
  if (external || to.root === 'core') return;
  if (to.root === 'shared') {
    assert.ok(from.layer === 'presentation' || !target.startsWith('shared/ui/'), edge);
    return;
  }
  assert.ok(to.feature, edge);
  const allowed = {
    infrastructure: ['domain', 'application', 'infrastructure'],
    state: ['domain', 'application', 'state'],
    providers: ['application', 'infrastructure', 'state', 'providers'],
    presentation: ['domain', 'application', 'presentation', 'state', 'providers'],
  };
  assert.ok(allowed[from.layer].includes(to.layer), edge);
}

function publicSignals(path, source) {
  const file = ts.createSourceFile(path + '.ts', source, ts.ScriptTarget.Latest);
  return file.statements
    .filter(ts.isClassDeclaration)
    .flatMap((type) => type.members)
    .filter(ts.isPropertyDeclaration)
    .filter(
      (member) =>
        !(ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Private) &&
        !ts.isPrivateIdentifier(member.name) &&
        member.initializer &&
        ts.isCallExpression(member.initializer) &&
        ['signal', 'linkedSignal'].includes(member.initializer.expression.getText(file)),
    )
    .map((member) => member.name.getText(file));
}

function checkCycles(graph) {
  const checked = new Set();
  const visiting = new Set();
  function visit(path) {
    if (checked.has(path) || !graph.has(path)) return;
    assert.ok(!visiting.has(path), [...visiting, path].join(' → '));
    visiting.add(path);
    for (const next of graph.get(path)) visit(next);
    visiting.delete(path);
    checked.add(path);
  }
  for (const path of graph.keys()) visit(path);
}

const graph = new Map();
for (const file of readdirSync(base, { recursive: true }).sort()) {
  if (!file.endsWith('.ts') || file.endsWith('.spec.ts')) continue;
  const path = file.replaceAll('\\', '/').slice(0, -3);
  const source = readFileSync(resolve(base, file), 'utf8');
  const imports = dependencies(path, source);
  graph.set(path, imports);
  test(path + ' respeta las dependencias de su capa', () => {
    const { root, layer, level } = describe(path);
    assert.ok(
      ['features', 'shared', 'core', 'app', 'app.config', 'app.routes'].includes(root),
      path,
    );
    for (const target of imports) checkEdge(path, target);
    if (/@Component\s*\(/.test(source)) {
      assert.ok(level >= 0 || path === 'app', 'Componente fuera de la jerarquía de UI');
      assert.doesNotMatch(source, /\bfetch\s*\(/);
      for (const target of imports)
        assert.doesNotMatch(target, /@angular\/common\/http|\/infrastructure\/|core\/http\//);
    }
    if (['state', 'application', 'domain'].includes(layer)) {
      assert.doesNotMatch(
        source,
        /\.role\s*[!=]==?\s*['"](?:OWNER|EDITOR|VIEWER)['"]/,
        'Consume las capacidades de la API',
      );
    }
    if (layer === 'state' || root === 'core') {
      assert.deepEqual(
        publicSignals(path, source),
        [],
        'Las señales de escritura deben ser privadas',
      );
    }
  });
}

test('la aplicación y las funcionalidades no tienen ciclos de importación', () => {
  checkCycles(graph);
  const features = new Map(Object.keys(access).map((key) => [key, new Set()]));
  for (const [path, imports] of graph) {
    const { feature } = describe(path);
    if (!feature) continue;
    for (const target of imports) {
      const other = describe(target).feature;
      if (other && other !== feature) features.get(feature).add(other);
    }
  }
  checkCycles(features);
});

test('incluye imports dinámicos, alias y reexportaciones', () => {
  const path = 'features/labels/domain/probe';
  const imports = dependencies(
    path,
    [
      "import { HttpClient } from '@angular/common/http';",
      "export { ProjectStore } from '../../projects/state/project-store';",
      "const other=import('@features/projects/state/project-store');",
    ].join('\n'),
  );
  assert.deepEqual(imports, [
    '@angular/common/http',
    'features/projects/state/project-store',
    'features/projects/state/project-store',
  ]);
  for (const target of imports) assert.throws(() => checkEdge(path, target), assert.AssertionError);
});

test('detecta niveles invertidos, dependencias de transporte, ciclos y estado mutable', () => {
  for (const [from, to] of [
    ['features/tasks/presentation/pages/desk', 'core/live'],
    ['features/tasks/presentation/pages/desk', 'core/offline'],
    ['shared/ui/atoms/button', 'shared/ui/organisms/dialog'],
    ['core/session', 'features/account/state/account-store'],
    ['features/tasks/state/task-list', 'features/tasks/infrastructure/http-tasks'],
    ['features/tasks/infrastructure/http-tasks', '@angular/common/http'],
    ['features/reminders/infrastructure/http-reminders', 'core/query-cache'],
    ['features/activity/presentation/pages/activity-page', 'features/projects/state/project-store'],
    ['features/tasks/presentation/molecules/row', 'features/tasks/state/task-store'],
    ['features/unknown/state/example', '@angular/core'],
  ])
    assert.throws(() => checkEdge(from, to), assert.AssertionError);
  assert.throws(
    () =>
      checkCycles(
        new Map([
          ['a', ['b']],
          ['b', ['a']],
        ]),
      ),
    assert.AssertionError,
  );
  assert.deepEqual(publicSignals('store', 'class Store { readonly busy = signal(false); }'), [
    'busy',
  ]);
});
