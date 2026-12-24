import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { apiEnvironment, services, testSettings } from './environment.mjs';

const api = new URL('../../backend/taskflow-api/', import.meta.url);
const seed = `
  INSERT INTO users(id,name,email,password_hash,status,created_at,verified) VALUES
    (gen_random_uuid(),'Ana','ana@example.test','unused','ACTIVE',now(),true),
    (gen_random_uuid(),'Luis','luis@example.test','unused','ACTIVE',now(),true);
  INSERT INTO user_preferences(user_id,email_notifications) SELECT id,true FROM users;
  INSERT INTO tasks(id,owner_id,title,status,created_at)
    SELECT gen_random_uuid(),id,'Aviso de ' || name,'PENDING',now() FROM users;
  INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
    SELECT gen_random_uuid(),id,owner_id,now()-interval '2 seconds','UTC' FROM tasks;
`;

async function get(port, path) {
  const response = await fetch('http://127.0.0.1:' + port + path, {
    signal: AbortSignal.timeout(2500),
  });
  assert.equal(response.status, 200);
  return response.json();
}

async function withApi(stack, config, signal, run) {
  signal.throwIfAborted();
  const env = {
    ...apiEnvironment(config, stack.apiPort, { isolated: true }),
    TASKFLOW_EVENTS_DELAY: '150',
    TASKFLOW_REMINDERS_DELAY: '200',
    LOGGING_LEVEL_ROOT: 'WARN',
  };
  const java = spawn('java', ['-jar', 'build/libs/taskflow.jar'], {
    cwd: api,
    env,
    stdio: 'inherit',
  });
  await once(java, 'spawn');
  const exit = once(java, 'exit');
  async function until(description, check, timeout = 15000) {
    const limit = Date.now() + timeout;
    do {
      signal.throwIfAborted();
      assert.equal(java.exitCode, null, 'La API terminó antes de ' + description);
      if (await check()) return;
      await delay(250, undefined, { signal });
    } while (Date.now() < limit);
    assert.fail('Tiempo agotado al esperar ' + description);
  }
  try {
    await until(
      'el inicio de la API',
      async () => {
        const health = await get(stack.apiPort, '/actuator/health').catch(() => null);
        return health?.status === 'UP';
      },
      90000,
    );
    signal.throwIfAborted();
    await run(until);
  } finally {
    java.kill();
    const force = setTimeout(() => java.kill('SIGKILL'), 15000);
    try {
      await exit;
    } finally {
      clearTimeout(force);
    }
  }
}

async function verifyRecovery() {
  const stack = services('test', await testSettings());
  const stop = new AbortController();
  const interrupt = (signal) => {
    process.exitCode = signal === 'SIGINT' ? 130 : 143;
    stop.abort();
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  const states = () =>
    stack.sql(`
    SELECT d.state, d.attempts FROM notification_delivery d
    JOIN tasks t ON t.id=d.task_id ORDER BY t.title;
  `);
  try {
    const config = stack.up();
    stack.stopMail();
    await withApi(stack, config, stop.signal, async (until) => {
      stack.sql(seed);
      await until('dos conexiones rechazadas', () => states() === 'RETRY|1\nRETRY|1');
    });

    stop.signal.throwIfAborted();
    // Advance only the retry clock in this disposable database, with no API running.
    stack.sql(`
      UPDATE user_preferences SET email_notifications=false
        WHERE user_id=(SELECT id FROM users WHERE email='luis@example.test');
      UPDATE notification_delivery SET next_attempt_at=now() WHERE state='RETRY' AND attempts=1;
    `);
    const restored = stack.up();
    await withApi(stack, restored, stop.signal, async (until) => {
      await until('el envío y la omisión', () => states() === 'SENT|2\nSKIPPED|1');
      const { messages, total } = await get(restored.MAIL_PORT, '/api/v1/messages');
      assert.equal(total, 1);
      assert.deepEqual(
        messages[0].To.map((to) => to.Address),
        ['ana@example.test'],
      );
      const mail = await get(restored.MAIL_PORT, '/api/v1/message/' + messages[0].ID);
      assert.match(mail.Text, /Aviso de Ana/);
      assert.doesNotMatch(mail.Text, /Luis/);
      assert.equal(stack.sql('SELECT count(*) FROM notification_inbox'), '2');
    });
  } catch (error) {
    if (!stop.signal.aborted || error.name !== 'AbortError') throw error;
  } finally {
    try {
      stack.down();
    } finally {
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
    }
  }
}

await verifyRecovery();
if (process.exitCode) console.error('Se canceló el ensayo de recuperación.');
else console.log('✔ El reinicio conservó el reintento y respetó la retirada del permiso.');
