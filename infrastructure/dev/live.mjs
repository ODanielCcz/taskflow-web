import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { isolatedLab } from './integration.mjs';

const perAccount = 4;
const samples = 40;

function distribution(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (q) => Number(sorted[Math.ceil(q * sorted.length) - 1].toFixed(2));
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}

// Queue frames even between assertions. An unexpected private signal must not be skipped.
function observe(user) {
  const socket = user.openLive();
  const frames = on(socket, 'message', { close: ['close'] });
  async function read(expected) {
    for (;;) {
      const { value, done } = await frames.next();
      assert.ok(!done, 'El canal se cerró antes del aviso');
      const message = value[0].data;
      if (message === 'pulse' && expected !== 'pulse') continue;
      assert.ok(message === expected, 'Aviso inesperado al esperar ' + expected);
      return performance.now();
    }
  }
  return {
    async expect(expected) {
      let timer;
      try {
        const deadline = new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Falta el aviso ' + expected)),
            expected === 'pulse' ? 30000 : 8000,
          );
        });
        return await Promise.race([read(expected), deadline]);
      } finally {
        clearTimeout(timer);
      }
    },
    async disconnected() {
      const [close] = await once(socket, 'close', { signal: AbortSignal.timeout(8000) });
      assert.equal(close.code, 1013);
    },
    close: () => socket.close(),
  };
}

const connect = (user) => Array.from({ length: perAccount }, () => observe(user));
const expectAll = (group, event) => Promise.all(group.map((client) => client.expect(event)));

await isolatedLab(async ({ start, stack, mailPort }) => {
  await start('api');
  process.env.TASKFLOW_TEST_PORT = stack.apiPort;
  process.env.MAIL_PORT = mailPort;
  const { account, verify } = await import('../../frontend/taskflow-web/checks/local-accounts.mjs');
  // The entire database is discarded in isolatedLab, including these three accounts.
  const [owner, guest, other] = await Promise.all(
    ['Titular', 'Lector', 'Externa'].map((name) => account({ after() {} }, name)),
  );
  await verify(guest);
  const project = await owner.call('projects', 201, 'POST', { name: 'Lectura compartida' });
  const invite = await owner.call('projects/' + project.id + '/invitations', 201, 'POST', {
    email: guest.email,
    role: 'VIEWER',
  });
  await guest.call('invitations/' + invite.id + '/accept', 204, 'POST');
  const task = await owner.call('tasks', 201, 'POST', {
    title: 'Inicial',
    plan: { projectId: project.id },
  });
  const path = 'tasks/' + task.id;
  const change = (title) => owner.call(path + '/title', 204, 'PATCH', { title });
  const check = async (title) => {
    const { task: current } = await guest.call(path + '/plan');
    assert.equal(current.title, title);
    assert.equal(current.editable, false);
  };

  const clients = [owner, guest, other].flatMap(connect);
  let connections = clients;
  try {
    await expectAll(clients, 'ready');
    // Only the disposable API's LISTEN connection. Exercise a fresh subscription after losing it.
    const listeners = stack.sql(`
      SELECT pid FROM pg_stat_activity WHERE datname=current_database()
        AND usename=current_user AND state='idle' AND query='LISTEN taskflow_live';`);
    assert.match(listeners, /^\d+$/, 'Se esperaba una sola conexión LISTEN');
    const closed = Promise.all(clients.map((client) => client.disconnected()));
    assert.equal(stack.sql('SELECT pg_terminate_backend(' + listeners + ');'), 't');
    await closed;
    await change('Durante el corte');
    const shared = [...connect(owner), ...connect(guest)];
    const excluded = connect(other);
    connections = [...shared, ...excluded];
    await expectAll(connections, 'ready');
    await check('Durante el corte');
    console.log('Un lector compartido. Las doce conexiones recuperaron el estado tras el corte.');

    const delivery = [];
    const read = [];
    for (let n = 0; n < samples + 5; n++) {
      const title = 'Cambio ' + n;
      const start = performance.now();
      const [received] = await Promise.all([expectAll(shared, 'tasks'), change(title)]);
      await check(title);
      if (n < 5) continue;
      delivery.push(Math.max(...received) - start);
      read.push(performance.now() - start);
    }

    // A different event bounds the silence check for each group, without an arbitrary wait.
    await other.call('projects', 201, 'POST', { name: 'Proyecto personal' });
    await expectAll(excluded, 'projects');
    await owner.call('projects/' + project.id + '/members/' + guest.id, 204, 'DELETE');
    const readers = shared.slice(perAccount);
    await expectAll(readers, 'access');
    await change('Ya privado');
    await guest.call('projects', 201, 'POST', { name: 'Proyecto aparte' });
    await expectAll(readers, 'projects');
    await guest.call(path + '/plan', 404);
    const writers = shared.slice(0, perAccount);
    await expectAll(writers, 'projects');
    await expectAll(writers, 'tasks');
    console.log('Sin avisos ajenos. El antiguo miembro perdió acceso al detalle.');
    // Cross the JDBC validation and idle heartbeat periods, then verify delivery still works.
    await expectAll(connections, 'pulse');
    await change('Tras el pulso');
    await expectAll(writers, 'tasks');
    console.log('Doce pulsos de conexión y un nuevo cambio después de la pausa.');
    const timings = { delivery: distribution(delivery), read: distribution(read) };
    console.table(timings);
    console.log('TASKFLOW_LIVE ' + JSON.stringify(timings));
  } finally {
    for (const client of connections) client.close();
  }
});
