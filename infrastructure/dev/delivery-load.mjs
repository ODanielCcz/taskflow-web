import assert from 'node:assert/strict';
import { get, isolatedLab } from './integration.mjs';
import { testSettings } from './environment.mjs';

const delay = Number(process.argv[2] ?? 30000);
if (![5000, 30000].includes(delay)) throw new Error('Elige una demora de 5000 o 30000 ms.');

// Repeat the phase 2 population with one API and two independent notification workers.
const seed = `
  BEGIN;
  INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
    SELECT gen_random_uuid(),'Caso '||i,'case-'||i||'@example.test','unused','ACTIVE',true,now()
    FROM generate_series(1,200) AS i;
  INSERT INTO user_preferences(user_id,email_notifications)
    SELECT id,split_part(name,' ',2)::int NOT BETWEEN 131 AND 180 FROM users;
  INSERT INTO tasks(id,owner_id,title,status,created_at)
    SELECT gen_random_uuid(),id,name,'PENDING',now() FROM users;
  INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
    SELECT gen_random_uuid(),id,owner_id,now()-interval '1 second','UTC' FROM tasks;
  DELETE FROM task_reminders WHERE task_id IN (
    SELECT id FROM tasks WHERE split_part(title,' ',2)::int>180
  );
  COMMIT;
`;

function p95(samples) {
  const sorted = samples.toSorted((a, b) => a - b);
  const index = (sorted.length - 1) * 0.95;
  const low = sorted[Math.floor(index)];
  return (low + (index % 1) * (sorted[Math.ceil(index)] - low)).toFixed(3);
}

function timings(stack) {
  const events = stack
    .sql(
      `
    SELECT event_id,reminder_id,extract(epoch FROM occurred_at),extract(epoch FROM published_at)
    FROM task_event_outbox;`,
    )
    .split('\n')
    .map((row) => row.split('|'));
  const started = new Map(events.map(([id, , time]) => [id, Number(time)]));
  const sentAt = new Map(
    stack
      .sql(
        `
    SELECT reminder_id,extract(epoch FROM occurred_at)
    FROM task_event_outbox WHERE kind='REMINDER_SCHEDULED';`,
      )
      .split('\n')
      .map((row) => row.split('|')),
  );
  const elapsed = (sql, from) =>
    stack
      .notificationSql(sql)
      .split('\n')
      .map((row) => {
        const [id, end] = row.split('|');
        assert.ok(from.has(id));
        return Number(end) - Number(from.get(id));
      });
  const receive = elapsed(
    'SELECT event_id,extract(epoch FROM received_at) FROM notification_inbox;',
    started,
  );
  const stored = elapsed(
    "SELECT reminder_id,extract(epoch FROM updated_at) FROM notification_delivery WHERE state='SENT';",
    sentAt,
  );
  console.log('Demora (ms)', delay, 'p95 (s)', {
    publicacion: p95(events.map(([, , start, end]) => Number(end) - Number(start))),
    recepcion: p95(receive),
    altaHastaRegistro: p95(stored),
  });
  // Compare the exact persisted instants. An extra minute waiting for a future due time must not
  // shift this distribution. Count one delivery, even when the receipt arrives much later.
  const [measured, onTime, late, p50Due, p95Due, maximum] = stack
    .notificationSql(
      `
      SELECT count(seconds),count(*) FILTER (WHERE seconds BETWEEN 0 AND 120),
         count(*) FILTER (WHERE seconds>120),
         round((percentile_cont(0.50) WITHIN GROUP (ORDER BY seconds))::numeric,3),
         round((percentile_cont(0.95) WITHIN GROUP (ORDER BY seconds))::numeric,3),
         round(max(seconds),3)
      FROM (
         SELECT extract(epoch FROM smtp_accepted_at - due_at) AS seconds
         FROM notification_delivery WHERE state='SENT'
      ) t;
    `,
    )
    .split('|')
    .map(Number);
  assert.equal(measured, 130, 'Cada aceptación actual requiere fecha SMTP');
  assert.equal(onTime + late, measured, 'Hay relojes desalineados');
  assert.ok(p50Due >= 0 && p50Due <= p95Due && p95Due <= maximum);
  console.log('Desde la hora solicitada hasta la aceptación SMTP (s)', {
    p50: p50Due,
    p95: p95Due,
    max: maximum,
    aTiempo: onTime,
    tarde: late,
    total: measured,
  });
}

await isolatedLab(async ({ stack, start, until, mailPort }) => {
  await start('api', { TASKFLOW_EVENTS_DELAY: '1000' });
  const settings = { TASKFLOW_REMINDERS_DELAY: String(delay), TASKFLOW_RECEIPTS_DELAY: '1000' };
  await start('notifications', settings);
  const second = (await testSettings()).TASKFLOW_NOTIFICATIONS_PORT;
  await start('second', settings, second);
  const inbox = () => get(mailPort, '/api/v1/messages?limit=250');
  assert.equal((await inbox()).total, 0);
  stack.sql(seed);
  await until(
    '130 resultados aceptados en la API',
    () => stack.sql("SELECT count(*) FROM task_reminders WHERE email_status='SENT';") === '130',
    180000,
  );
  await until('la recepción en Mailpit', async () => (await inbox()).total >= 130);
  const outcomes = new Map(
    stack
      .sql(
        `
    SELECT e.reminder_id,CASE WHEN r.id IS NULL THEN 'CANCELLED'
                           WHEN p.email_notifications THEN 'SENT' ELSE 'PENDING' END
    FROM task_event_outbox e JOIN tasks t ON t.id=e.task_id
      JOIN user_preferences p ON p.user_id=t.owner_id
      LEFT JOIN task_reminders r ON r.id=e.reminder_id
    WHERE e.kind='REMINDER_SCHEDULED';`,
      )
      .split('\n')
      .map((row) => row.split('|')),
  );
  assert.equal(outcomes.size, 200);

  async function verify() {
    await until(
      'el fin de las autorizaciones y los recibos',
      () =>
        stack.notificationSql(`
        SELECT NOT EXISTS (SELECT FROM notification_delivery WHERE state IN ('RESERVED','SENDING'))
           AND NOT EXISTS (SELECT FROM notification_receipt_outbox)
           AND (SELECT count(*) FROM notification_inbox)=220;
      `) === 't',
    );
    const { total, messages } = await inbox();
    assert.equal(total, 130);
    assert.ok(
      messages.every((mail) => mail.To.length === 1 && !mail.Cc?.length && !mail.Bcc?.length),
    );
    assert.deepEqual(
      messages.map((mail) => mail.To[0].Address).sort(),
      Array.from({ length: 130 }, (_, i) => 'case-' + (i + 1) + '@example.test').sort(),
    );
    assert.equal(
      stack.sql('SELECT count(*),count(published_at),count(failed_at) FROM task_event_outbox;'),
      '220|220|0',
    );
    assert.equal(stack.sql('SELECT count(*),count(email_status) FROM task_reminders;'), '180|130');
    assert.equal(
      stack.notificationSql('SELECT count(*),count(cancelled_reminder) FROM notification_inbox;'),
      '220|20',
    );
    const cancelled = stack
      .notificationSql(
        'SELECT cancelled_reminder FROM notification_inbox WHERE cancelled_reminder IS NOT NULL;',
      )
      .split('\n')
      .sort();
    assert.deepEqual(
      cancelled,
      [...outcomes]
        .filter(([, state]) => state === 'CANCELLED')
        .map(([id]) => id)
        .sort(),
    );
    const deliveries = new Map(
      stack
        .notificationSql('SELECT reminder_id,state,attempts FROM notification_delivery;')
        .split('\n')
        .map((row) => {
          const [id, state, attempts] = row.split('|');
          assert.ok(outcomes.has(id));
          return [id, state + '|' + attempts];
        }),
    );
    for (const [id, expected] of outcomes) {
      const actual = deliveries.get(id);
      if (expected === 'CANCELLED') {
        // The removal can prevent creation, cancel a pending row, or veto authorization before the event arrives.
        assert.ok([undefined, 'CANCELLED|0', 'SKIPPED|0'].includes(actual), id + ' ' + actual);
      } else {
        assert.equal(actual, expected === 'SENT' ? 'SENT|1' : 'PENDING|0', id);
      }
    }
  }
  await verify();
  timings(stack);
  const nextCycle = Date.now() + delay + 2000;
  await until(
    'una pasada adicional sin duplicados',
    async () => {
      assert.equal((await inbox()).total, 130);
      return Date.now() >= nextCycle;
    },
    delay + 15000,
  );
  await verify();
  console.log(
    '✔ 220 eventos, 20 cancelaciones, 50 sin permiso y 130 destinatarios distintos. Cero duplicados.',
  );
});
