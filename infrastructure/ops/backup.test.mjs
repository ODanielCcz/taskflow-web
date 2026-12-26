import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { test } from 'node:test';
import { run as cli } from './backup.mjs';
import { requireIdleBroker, validCounts } from './backup/checks.mjs';

const posix = { skip: process.platform === 'win32' };
const fixedPair = '25537534-fb44-44a0-bd5b-69a1412865a3';
const tables = {
  taskflow: [
    'users',
    'tasks',
    'subtasks',
    'account_codes',
    'auth_limits',
    'security_audit',
    'refresh_history',
    'refresh_sessions',
    'projects',
    'project_members',
    'project_invitations',
    'task_tags',
    'project_activity',
    'user_preferences',
    'task_creations',
    'task_reminders',
    'task_event_outbox',
  ],
  notifications: ['notification_inbox', 'notification_delivery', 'notification_receipt_outbox'],
};

function state(name, version) {
  const counts = Object.fromEntries(tables[name].map((table) => ['public.' + table, 2]));
  counts['public.flyway_schema_history'] = version;
  counts['taskflow_transfer.pair'] = 1;
  if (name === 'taskflow') {
    counts['taskflow_v12.notification_inbox'] = 0;
    counts['taskflow_v12.notification_delivery'] = 0;
  }
  return {
    version,
    pairId: fixedPair,
    ready: true,
    fingerprint: null,
    counts,
    valid: true,
    sending: false,
  };
}

// In-memory boundary for Docker. The CLI still streams real files, checks permissions,
// computes both digests and decides which operations are safe.
function lab(project, { empty = false, version = 4, apiVersion = 17 } = {}) {
  const site = {
    project,
    commands: [],
    services: { db: 'running', 'notifications-db': 'running', broker: 'running', api: 'exited' },
    connections: [],
    queues: ['taskflow.notifications', 'taskflow.notifications.dead'].map((name) => ({
      name,
      type: 'quorum',
      state: 'running',
      messages: 0,
      messages_ready: 0,
      messages_unacknowledged: 0,
      consumers: 0,
    })),
    idle: true,
    data: empty
      ? {}
      : { taskflow: state('taskflow', apiVersion), notifications: state('notifications', version) },
  };
  const ids = { db: 'a'.repeat(64), 'notifications-db': 'b'.repeat(64), broker: 'c'.repeat(64) };
  const locked = new Set();
  const db = (args) => (args.includes(ids.db) ? 'taskflow' : 'notifications');
  site.text = (args) => {
    site.commands.push(args);
    if (args[0] === 'ps') {
      const rows = Object.entries(site.services).map(([service, status], i) =>
        [ids[service] ?? String(i).repeat(64), site.project, service, status, 'False'].join('|'),
      );
      if (site.duplicate) rows.push(rows[0]);
      return rows.join('\n');
    }
    if (args.includes('rabbitmqctl')) {
      if (args.includes('list_connections')) return JSON.stringify(site.connections);
      if (args.includes('list_queues')) return JSON.stringify(site.queues);
      if (args.includes('list_vhosts')) return '[{"name":"/"}]';
    }
    const name = db(args);
    if (args.includes('psql')) {
      if (args.at(-1).includes('pg_stat_activity')) {
        return JSON.stringify({
          user: name,
          database: name,
          major: 17,
          idle: site.idle,
          empty: !(name in site.data),
          primary: true,
          ...site.server,
        });
      }
      return JSON.stringify(site.data[name] ?? {});
    }
    throw new Error('Unexpected operation');
  };
  site.snapshot = async (args, action) => {
    site.commands.push(args);
    const name = db(args);
    locked.add(name);
    try {
      return await action('00000001-00000002-1');
    } finally {
      locked.delete(name);
    }
  };
  site.transfer = async (args, { input, output }) => {
    site.commands.push(args);
    const name = db(args);
    if (args.includes('pg_dump')) {
      if (locked.size !== 2) throw new Error('Missing cross-database lock');
      const bytes = Buffer.from('PGDMP' + JSON.stringify(site.data[name]) + '\nprivate-record');
      await pipeline(Readable.from([bytes]), output);
      if (site.dumpFailure === name) throw new Error('private-record');
      if (site.restart) site.services.api = 'running';
      return;
    }
    if (!args.includes('pg_restore')) throw new Error('Unexpected operation');
    const bytes = (await input.toArray()).map((chunk) => chunk.toString()).join('');
    if (!bytes.startsWith('PGDMP')) throw new Error('Invalid dump');
    if (args.includes('--file=/dev/null')) {
      if (site.badArchive === name) throw new Error('private-record');
      if (site.newClient && name === 'notifications') site.data.notifications = { existing: true };
      return;
    }
    if (site.restoreFailure === name) throw new Error('private-record');
    if (name in site.data) throw new Error('Destination already occupied');
    site.data[name] = JSON.parse(bytes.slice(5).split('\n')[0]);
    if (site.lostRow === name) site.data[name].counts['public.notification_inbox']--;
  };
  return site;
}

async function fixture(t, options) {
  const parent = await mkdtemp(join(tmpdir(), 'taskflow-backup-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const dir = join(parent, 'cut');
  const source = lab('source', options);
  const target = lab('target', { empty: true });
  const create = () => cli(['create', '--project', 'source', '--dir', dir], source);
  const verify = () => cli(['verify', '--dir', dir], {});
  const restore = (site = target) =>
    cli(['restore', '--project', site.project, '--dir', dir], site);
  return { dir, source, target, create, verify, restore };
}

test('exige proyecto explícito, nombres válidos y ruta, sin adivinar un destino', async () => {
  for (const args of [
    ['create', '--dir', 'cut'],
    ['restore', '--project', '--all', '--dir', 'cut'],
    ['create', '--project', 'source', '--project', 'other', '--dir', 'cut'],
    ['verify', '--project', 'source', '--dir', 'cut'],
    ['restore', '--project', 'target'],
    ['restore', '--project', 'target', '--dir', 'cut', '--clean'],
  ])
    await assert.rejects(cli(args, {}), /Uso/);
});

test('el índice V19 conserva las tablas de la copia y no habilita versiones futuras', () => {
  const { counts } = state('taskflow', 19);
  assert.ok(validCounts('taskflow', counts, 19));
  assert.equal(validCounts('taskflow', state('taskflow', 20).counts, 20), false);
  assert.equal(validCounts('taskflow', state('taskflow', 18).counts, 19), false);
});

for (const [apiVersion, version] of [
  [16, 3],
  [16, 4],
  [17, 3],
  [17, 4],
  [18, 3],
  [18, 4],
  [19, 3],
  [19, 4],
]) {
  test(
    'copia y restaura V' + apiVersion + '/V' + version + ' sin publicar datos de las filas',
    posix,
    async (t) => {
      const f = await fixture(t, { version, apiVersion });
      if (version === 3) {
        f.source.data.taskflow.fingerprint = 'a'.repeat(64);
        f.source.data.notifications.fingerprint = 'a'.repeat(64);
      }
      await f.create();
      assert.equal((await stat(f.dir)).mode & 0o777, 0o700);
      assert.deepEqual((await readdir(f.dir)).sort(), [
        'manifest.json',
        'manifest.sha256',
        'notifications.dump',
        'taskflow.dump',
      ]);
      for (const file of await readdir(f.dir)) {
        assert.equal((await stat(join(f.dir, file))).mode & 0o777, 0o600);
        await chmod(join(f.dir, file), 0o400);
      }
      const raw = await readFile(join(f.dir, 'manifest.json'), 'utf8');
      assert.doesNotMatch(raw, /private-record/);
      const manifest = JSON.parse(raw);
      assert.equal(manifest.pairId, fixedPair);
      assert.equal(manifest.databases.taskflow.version, apiVersion);
      assert.equal(manifest.databases.notifications.version, version);
      assert.equal(
        manifest.databases.notifications.counts['public.notification_receipt_outbox'],
        2,
      );
      await f.verify();
      await f.restore();
      assert.deepEqual(f.target.data, f.source.data);
      await assert.rejects(f.create(), /directorio/);
    },
  );
}

test('la copia exige cero conexiones, mensajes y consumidores en las dos colas', () => {
  const { queues, connections, text } = lab('source');
  const list = (...args) => JSON.parse(text(['exec', 'broker', 'rabbitmqctl', ...args]));
  connections.push({ state: 'closing' });
  assert.throws(() => requireIdleBroker(list), /conexiones AMQP/);
  connections.pop();
  queues[0].consumers = 1;
  assert.throws(() => requireIdleBroker(list), /sin consumidores/);
  queues[0].consumers = 0;
  queues[1].messages = 1;
  assert.throws(() => requireIdleBroker(list), /colas de cuórum/);
  queues[1].messages = 0;
  assert.doesNotThrow(() => requireIdleBroker(list));
  delete queues[0].consumers;
  assert.throws(() => requireIdleBroker(list), /colas de cuórum/);
});

test(
  'rechaza escritores, contenedores ambiguos, colas inseguras y parejas inconsistentes',
  posix,
  async (t) => {
    for (const alter of [
      (s) => {
        s.project = 'otro';
      },
      (s) => {
        s.duplicate = true;
      },
      (s) => {
        s.services.api = 'running';
      },
      (s) => {
        s.services.proxy = 'paused';
      },
      (s) => {
        s.services.notifications = 'restarting';
      },
      (s) => {
        delete s.services.broker;
      },
      (s) => {
        s.services.db = 'exited';
      },
      (s) => {
        s.idle = false;
      },
      (s) => {
        s.server = { database: 'otra' };
      },
      (s) => {
        s.server = { major: 16 };
      },
      (s) => {
        s.connections.push({ state: 'running' });
      },
      (s) => {
        s.queues.pop();
      },
      (s) => {
        s.queues[0].messages_ready = 1;
      },
      (s) => {
        s.queues[0].messages_unacknowledged = 1;
      },
      (s) => {
        s.queues[1].messages = 1;
      },
      (s) => {
        s.queues[0].consumers = 1;
      },
      (s) => {
        s.queues[1].state = 'down';
      },
      (s) => {
        s.data.notifications.sending = true;
      },
      (s) => {
        s.data.notifications.pairId = randomUUID();
      },
      (s) => {
        s.data.taskflow.ready = false;
      },
      (s) => {
        s.data.notifications.fingerprint = 'a'.repeat(64);
      },
      (s) => {
        s.data.taskflow.valid = false;
      },
      (s) => {
        s.data.notifications.version = 2;
      },
    ]) {
      const f = await fixture(t);
      alter(f.source);
      await assert.rejects(f.create(), undefined, alter.toString());
      await assert.rejects(stat(join(f.dir, 'manifest.sha256')), { code: 'ENOENT' });
    }
  },
);

test('un corte incompleto o con actividad nueva nunca se valida', posix, async (t) => {
  for (const changes of [{ restart: true }, { dumpFailure: 'notifications' }]) {
    const f = await fixture(t);
    Object.assign(f.source, changes);
    await assert.rejects(f.create());
    await assert.rejects(f.verify());
    await assert.rejects(f.restore());
    assert.deepEqual(f.target.data, {});
  }
});

test('verifica la pareja y el manifiesto antes de acceder a un destino', posix, async (t) => {
  for (const file of ['taskflow.dump', 'notifications.dump', 'manifest.json', 'manifest.sha256']) {
    const f = await fixture(t);
    await f.create();
    await writeFile(join(f.dir, file), 'PGDMPaltered');
    await assert.rejects(f.verify(), /integridad|manifiesto|huella/i);
    await assert.rejects(f.restore(), /integridad|manifiesto|huella/i);
    assert.equal(f.target.commands.length, 0);
    assert.deepEqual(f.target.data, {});
  }
});

test(
  'verificación privada rechaza enlaces, permisos abiertos y archivos adicionales',
  posix,
  async (t) => {
    const f = await fixture(t);
    await f.create();
    const file = join(f.dir, 'notifications.dump');
    await chmod(file, 0o644);
    await assert.rejects(f.verify(), /privad|permiso/i);
    await chmod(file, 0o600);
    await mkdir(join(f.dir, 'extra'));
    await assert.rejects(f.verify());
    const other = await fixture(t);
    await other.create();
    await rm(file);
    await rm(join(f.dir, 'extra'), { recursive: true });
    await symlink(join(other.dir, 'notifications.dump'), file);
    await assert.rejects(f.verify());
  },
);

test(
  'rechaza el proyecto de origen y comprueba ambos destinos y archivos antes de escribir',
  posix,
  async (t) => {
    const f = await fixture(t);
    await f.create();
    await assert.rejects(f.restore(lab('source', { empty: true })), /distinto|origen/);
    f.target.data.notifications = { existing: true };
    await assert.rejects(f.restore(), /vacía|vacío/);
    assert.deepEqual(f.target.data, { notifications: { existing: true } });
    const target = lab('target', { empty: true });
    target.badArchive = 'notifications';
    await assert.rejects(f.restore(target));
    assert.deepEqual(target.data, {});
  },
);

test(
  'un fallo parcial conserva el destino detenido y detecta diferencias de recuento',
  posix,
  async (t) => {
    for (const changes of [{ restoreFailure: 'notifications' }, { lostRow: 'notifications' }]) {
      const f = await fixture(t);
      await f.create();
      Object.assign(f.target, changes);
      await assert.rejects(f.restore(), /parcial|validar|coincid/i);
      assert.deepEqual(f.target.data.taskflow, f.source.data.taskflow);
      assert.equal(f.target.services.api, 'exited');
      await assert.rejects(f.restore(), /vacía|vacío/);
    }
  },
);

test(
  'los comandos mantienen los dos bloqueos y solo usan volcados y transacciones privadas',
  posix,
  async (t) => {
    const f = await fixture(t);
    await f.create();
    await f.restore();
    const { commands } = f.source;
    assert.equal(
      commands.filter((cmd) =>
        cmd.some(
          (arg) => arg.includes('IN SHARE MODE NOWAIT') && arg.includes('pg_export_snapshot()'),
        ),
      ).length,
      2,
    );
    const dumps = commands.filter((cmd) => cmd.includes('pg_dump'));
    assert.equal(dumps.length, 2);
    for (const args of dumps) {
      assert.ok(args.includes('-Fc') && args.includes('--snapshot=00000001-00000002-1'));
    }
    const restores = f.target.commands.filter((cmd) => cmd.includes('pg_restore'));
    assert.equal(restores.length, 4);
    assert.ok(
      restores
        .slice(0, 2)
        .every((args) => args.includes('--file=/dev/null') && !args.includes('-d')),
    );
    for (const args of restores.slice(2)) {
      for (const flag of [
        '--exit-on-error',
        '--single-transaction',
        '--no-owner',
        '--no-privileges',
        '-d',
      ]) {
        assert.ok(args.includes(flag));
      }
    }
    for (const cmd of [...commands, ...f.target.commands]) {
      assert.ok(['ps', 'exec'].includes(cmd[0]));
      assert.ok(!cmd.includes('--clean') && !cmd.includes('--create'));
    }
  },
);

test(
  'un archivo ilegible pese a pg_dump exitoso impide publicar el manifiesto',
  posix,
  async (t) => {
    const f = await fixture(t);
    f.source.badArchive = 'notifications';
    await assert.rejects(f.create(), (error) => !error.message.includes('private-record'));
    await assert.rejects(stat(join(f.dir, 'manifest.sha256')), { code: 'ENOENT' });
  },
);

test('rechaza campos de manifiesto ajenos aunque se recalcule el SHA-256', posix, async (t) => {
  for (const alter of [
    (m) => {
      m.databases.notifications.path = '../outside.dump';
    },
    (m) => {
      m.databases.notifications.version = 2;
    },
    (m) => {
      m.databases.taskflow.counts['public.users'] = -1;
    },
    (m) => {
      m.pairId = null;
    },
    (m) => {
      m.databases.taskflow.bytes++;
    },
  ]) {
    const f = await fixture(t);
    await f.create();
    const manifest = JSON.parse(await readFile(join(f.dir, 'manifest.json')));
    alter(manifest);
    const data = JSON.stringify(manifest);
    await writeFile(join(f.dir, 'manifest.json'), data);
    await writeFile(
      join(f.dir, 'manifest.sha256'),
      createHash('sha256').update(data).digest('hex') + '  manifest.json\n',
    );
    await assert.rejects(f.restore(), /integridad/);
    assert.equal(f.target.commands.length, 0);
  }
});

test(
  'si una base deja de estar vacía durante el ensayo se conservan ambas sin escrituras',
  posix,
  async (t) => {
    const f = await fixture(t);
    await f.create();
    f.target.newClient = true;
    await assert.rejects(f.restore(), /vacía/);
    assert.deepEqual(f.target.data, { notifications: { existing: true } });
    assert.ok(!f.target.commands.some((cmd) => cmd.includes('--single-transaction')));
  },
);
