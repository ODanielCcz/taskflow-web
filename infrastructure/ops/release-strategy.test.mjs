import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { changeRelease } from './release/strategy.mjs';

const schema = { pairId: randomUUID(), api: 'a'.repeat(64), notifications: 'b'.repeat(64) };
const changed = { ...schema, notifications: 'c'.repeat(64) };
function site() {
  const calls = [];
  const problems = new Set();
  const data = { current: null, previous: null, pending: null };
  let live = null;
  function step(label) {
    calls.push(label);
    if (problems.has(label)) throw new Error('SECRET');
  }
  const store = {
    read: () => structuredClone(data),
    save: (state) => {
      step(state.pending ? 'mark' : 'save:' + state.current?.id);
      Object.assign(data, structuredClone(state));
      if (!state.pending && problems.has('sync:' + state.current?.id))
        throw new Error('late fsync');
    },
  };
  const open = ({ id }) => ({
    prepare: (pull) => step(id + (pull ? ':pull' : ':cached')),
    stop: () => step(id + ':stop'),
    schema: () => {
      step(id + ':schema');
      return live;
    },
    start: () => {
      live = problems.has(id + ':migration') ? changed : live || schema;
      step(id + ':start');
    },
    verify: async () => step(id + ':verify'),
    allowTraffic: () => step(id + ':allow'),
  });
  const run = (action, id) =>
    changeRelease({
      action,
      store,
      open,
      isolate: () => step('isolate'),
      candidate: id ? { id } : null,
    });
  return { data, calls, problems, run, drift: () => (live = changed) };
}

test('la primera instalación, actualización y reversión registran solo parejas comprobadas', async () => {
  const { data, calls, run } = site();
  await run('deploy', 'a');
  assert.deepEqual(data, { current: { id: 'a', schema }, previous: null, pending: null });
  assert.deepEqual(calls, [
    'a:pull',
    'mark',
    'a:stop',
    'a:start',
    'a:schema',
    'a:verify',
    'a:schema',
    'a:allow',
    'save:a',
  ]);
  await run('deploy', 'b');
  assert.equal(data.current.id, 'b');
  assert.equal(data.previous.id, 'a');
  calls.length = 0;
  await run('rollback');
  assert.equal(data.current.id, 'a');
  assert.equal(data.previous.id, 'b');
  assert.equal(data.pending, null);
  assert.ok(!calls.some((s) => s.endsWith(':pull')));
  assert.ok(calls.indexOf('b:stop') < calls.indexOf('a:start'));
  assert.ok(calls.indexOf('a:verify') < calls.indexOf('save:a'));
});

test('un fallo de descarga, referencia anterior ausente o esquema ajeno deja la versión activa intacta', async () => {
  for (const failure of ['b:pull', 'a:cached', 'drift', 'mark']) {
    const { data, calls, run, problems, drift } = site();
    await run('deploy', 'a');
    calls.length = 0;
    if (failure === 'drift') drift();
    else problems.add(failure);
    await assert.rejects(run('deploy', 'b'));
    assert.equal(data.current.id, 'a');
    assert.equal(data.pending, null);
    assert.ok(!calls.some((s) => s.endsWith(':stop')));
  }
});

test('si la candidata falla, se comprueba otra vez el esquema y se recupera el par anterior sin declarar éxito', async () => {
  for (const failure of ['b:start', 'b:verify', 'save:b']) {
    const { data, calls, run, problems } = site();
    await run('deploy', 'a');
    calls.length = 0;
    problems.add(failure);
    await assert.rejects(run('deploy', 'b'), /anterior verificada/);
    assert.equal(data.current.id, 'a');
    assert.equal(data.pending, null);
    assert.ok(calls.includes('b:stop'));
    assert.deepEqual(calls.slice(-6), [
      'a:start',
      'a:schema',
      'a:verify',
      'a:schema',
      'a:allow',
      'save:a',
    ]);
  }
});

test('si cambia Flyway durante una activación fallida, no se ejecuta una aplicación antigua', async () => {
  const { calls, data, run, problems } = site();
  await run('deploy', 'a');
  calls.length = 0;
  problems.add('b:migration');
  problems.add('b:verify');
  await assert.rejects(run('deploy', 'b'), /pendiente/);
  assert.equal(data.current.id, 'a');
  assert.equal(data.pending.id, 'b');
  assert.ok(!calls.includes('a:start'));
  await assert.rejects(run('deploy', 'c'), /pendiente/);
  await assert.rejects(run('recover'), /esquema/);
  assert.ok(!calls.includes('a:start'));
});

test('un cambio de esquema aceptado exige una nueva base de comparación para revertir', async () => {
  const { calls, run, problems, data } = site();
  await run('deploy', 'a');
  problems.add('b:migration');
  await run('deploy', 'b');
  assert.deepEqual(data.current.schema, changed);
  calls.length = 0;
  await assert.rejects(run('rollback'), /esquema/);
  assert.ok(!calls.includes('b:stop'));
  await run('deploy', 'c');
  await run('rollback');
  assert.equal(data.current.id, 'b');
});

test('una reversión manual fallida también vuelve a la pareja inicial comprobada', async () => {
  const { data, run, problems } = site();
  await run('deploy', 'a');
  await run('deploy', 'b');
  problems.add('a:verify');
  await assert.rejects(run('rollback'), /anterior verificada/);
  assert.equal(data.current.id, 'b');
  assert.equal(data.previous.id, 'a');
  assert.equal(data.pending, null);
});

test('un fallo doble conserva la marca y permite recuperar la versión confirmada de forma explícita', async () => {
  const { calls, run, problems, data } = site();
  await run('deploy', 'a');
  problems.add('a:verify');
  problems.add('b:verify');
  await assert.rejects(run('deploy', 'b'), /pendiente/);
  assert.equal(calls.at(-1), 'a:stop');
  assert.equal(data.pending.id, 'b');
  problems.clear();
  await run('recover');
  assert.equal(data.current.id, 'a');
  assert.equal(data.pending, null);
  await assert.rejects(run('recover'));
});

test('una primera instalación fallida cierra el acceso y no inventa una versión anterior', async () => {
  const { calls, run, problems, data } = site();
  await assert.rejects(run('rollback'));
  await assert.rejects(run('anything'));
  problems.add('a:verify');
  await assert.rejects(run('deploy', 'a'), /pendiente/);
  assert.equal(calls.at(-1), 'a:stop');
  assert.equal(data.current, null);
  assert.equal(data.pending.id, 'a');
  await assert.rejects(run('recover'));
});

test('recuperar una activación interrumpida cierra el acceso antes de evaluar la versión anterior', async () => {
  for (const problem of ['a:cached', 'drift', 'first', 'isolate']) {
    const { calls, data, run, drift, problems } = site();
    if (problem !== 'first') await run('deploy', 'a');
    calls.length = 0;
    data.pending = { id: 'b' };
    if (problem === 'drift') drift();
    else problems.add(problem);
    await assert.rejects(run('recover'));
    assert.equal(calls[0], 'isolate');
    assert.ok(!calls.some((item) => item.endsWith(':start')));
    assert.equal(data.pending.id, 'b');
  }
});

test('se prohíbe el tráfico de una candidata sin salud pública confirmada', async () => {
  const { calls, run, problems } = site();
  await run('deploy', 'a');
  calls.length = 0;
  problems.add('b:verify');
  await assert.rejects(run('deploy', 'b'));
  assert.ok(!calls.includes('b:allow'));
  assert.ok(calls.indexOf('a:allow') > calls.indexOf('a:verify'));
});

test('un fallo tras reemplazar el registro no inicia una pareja distinta de la ya confirmada', async () => {
  const { calls, data, run, problems } = site();
  await run('deploy', 'a');
  calls.length = 0;
  problems.add('sync:b');
  await assert.rejects(run('deploy', 'b'), /sincronización/);
  assert.equal(data.current.id, 'b');
  assert.equal(data.pending, null);
  assert.ok(!calls.includes('a:start'));
  assert.ok(!calls.includes('b:stop'));
});
