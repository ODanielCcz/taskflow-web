import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { releaseStore } from './release/store.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const repository = 'Grupo/Equipo';
const candidate = {
  commit: '2'.repeat(40),
  hostname: 'taskflow.example.com',
  images: {
    api: 'ghcr.io/grupo/equipo@sha256:' + 'a'.repeat(64),
    notifications: 'ghcr.io/grupo/equipo-notifications@sha256:' + 'b'.repeat(64),
  },
};
const schema = { pairId: randomUUID(), api: '1'.repeat(64), notifications: '2'.repeat(64) };
function setup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'tf-release-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const store = releaseStore(folder, repository);
  const file = join(folder, 'release-state.json');
  return { store, folder, file };
}
test('la configuración archivada incluye solo los montajes de operación y el nombre validado de la sonda', (t) => {
  const { store, file } = setup(t);
  const state = store.read();
  assert.deepEqual(state, { current: null, previous: null, pending: null });
  const staged = store.stage(root, candidate);
  const archive = store.directory(staged);
  assert.deepEqual(readdirSync(archive).sort(), [
    '.local',
    'compose.release.yaml',
    'compose.stack.yaml',
    'infrastructure',
  ]);
  assert.deepEqual(readdirSync(join(archive, '.local')), ['blackbox.yaml']);
  assert.ok(!existsSync(join(archive, 'infrastructure/ops/deploy.sh')));
  assert.ok(!existsSync(join(archive, 'infrastructure/ops/broker/definitions.mjs')));
  const probe = readFileSync(join(archive, '.local/blackbox.yaml'), 'utf8');
  assert.ok(
    probe.includes('Host: "taskflow.example.com"') &&
      probe.includes('server_name: "taskflow.example.com"'),
  );
  assert.ok(!probe.includes('localhost'));
  assert.ok(existsSync(join(archive, 'infrastructure/ops/broker/99-taskflow.conf')));
  store.save({ ...state, pending: staged });
  assert.deepEqual(store.read().pending, staged);
  store.save({ ...state, current: { ...staged, schema } });
  assert.deepEqual(store.read().current, { ...staged, schema });
  assert.ok(!readFileSync(file, 'utf8').includes('PASSWORD'));
  if (process.platform !== 'win32') assert.equal(lstatSync(file).mode & 0o077, 0);
  const path = join(archive, 'compose.stack.yaml');
  chmodSync(path, 0o600);
  writeFileSync(path, 'services: {}');
  assert.throws(() => store.directory(staged));
});
test('rechaza estado dañado, rutas ajenas, imágenes mutables y propiedades extra antes de usar Docker', (t) => {
  const { store, file } = setup(t);
  const state = store.read();
  const staged = store.stage(root, candidate);
  const current = { ...staged, schema };
  store.save({ ...state, current });
  for (const patch of [
    { id: '../../bad' },
    { commit: 'bad' },
    { schema: null },
    { config: 'bad' },
    { images: { ...current.images, api: 'ghcr.io/grupo/equipo:latest' } },
    { images: { ...current.images, notifications: current.images.api } },
    { images: { ...current.images, api: current.images.api.replace('grupo', 'otro') } },
    { SMTP_PASSWORD: 'SECRET' },
  ]) {
    assert.throws(() => store.save({ ...state, current: { ...current, ...patch } }));
    assert.deepEqual(store.read().current, current);
  }
  assert.throws(() => store.stage(root, { ...candidate, hostname: 'x.example"\nextra: true' }));
  assert.throws(() => store.directory({ ...current, id: '../' }));
  assert.throws(() => store.save({ ...state, previous: current }));
  writeFileSync(file, '{ "checkout": "SECRET" }');
  assert.throws(() => store.read(), /estado/);
  writeFileSync(file, 'SECRET');
  assert.throws(() => store.read(), /estado/);
  rmSync(file);
  assert.throws(() => store.read());
});
test(
  'rehúsa un estado expuesto o un enlace simbólico dentro del archivo de configuración',
  { skip: process.platform === 'win32' },
  (t) => {
    const { store, file } = setup(t);
    const state = store.read();
    const staged = store.stage(root, candidate);
    store.save({ ...state, pending: staged });
    chmodSync(file, 0o644);
    assert.throws(() => store.read());
    const folder = store.directory(staged);
    symlinkSync(file, join(folder, 'secret'));
    assert.throws(() => store.directory(staged));
  },
);
