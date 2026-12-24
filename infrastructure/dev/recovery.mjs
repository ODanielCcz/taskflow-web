import assert from 'node:assert/strict';
import { get, isolatedLab } from './integration.mjs';
import { upgradeV12 } from './migration.mjs';

async function smtpRecovery({ stack, start, stop, until, mailPort }) {
  const states = () =>
    stack.notificationSql(`
    SELECT state,attempts FROM notification_delivery
    WHERE due_at<now() AND next_attempt_at<now()+interval '30 minutes' ORDER BY state,attempts;`);
  const visible = () =>
    stack.sql(`
    SELECT u.name,COALESCE(r.email_status,'-') FROM task_reminders r JOIN users u ON u.id=r.user_id
    WHERE u.name IN ('Ana','Luis','Incierto','Historico') ORDER BY u.name;`);

  stack.stopMail();
  await start('notifications');
  await until(
    'dos conexiones SMTP rechazadas',
    () => states() === 'RETRY|1\nRETRY|1\nSENT|1\nUNKNOWN|1',
  );
  await until(
    'el recibo del intento incierto',
    () => visible() === 'Ana|CLAIMED\nHistorico|CLAIMED\nIncierto|FAILED\nLuis|CLAIMED',
  );
  await stop('notifications');
  stack.sql(`
    UPDATE user_preferences SET email_notifications=false
      WHERE user_id=(SELECT id FROM users WHERE name='Luis');
    UPDATE tasks SET title='Título actualizado' WHERE title='Aviso de Ana';`);
  stack.notificationSql(`
    UPDATE notification_delivery SET next_attempt_at=now()
    WHERE state='RETRY' AND next_attempt_at<now()+interval '30 minutes';`);
  stack.startMail();
  await start('notifications', { TASKFLOW_RECEIPTS_ENABLED: 'false' });
  await until('el envío y la omisión', () => states() === 'SENT|1\nSENT|2\nSKIPPED|1\nUNKNOWN|1');
  await stop('notifications');
  const acceptedAt = () =>
    stack.notificationSql(
      "SELECT smtp_accepted_at FROM notification_delivery WHERE state='SENT' AND attempts=2;",
    );
  const firstAcceptance = acceptedAt();
  assert.ok(firstAcceptance, 'Falta la fecha SMTP tras el reintento');
  assert.equal(stack.notificationSql('SELECT count(*) FROM notification_receipt_outbox;'), '2');
  assert.equal(visible(), 'Ana|CLAIMED\nHistorico|CLAIMED\nIncierto|FAILED\nLuis|CLAIMED');

  // The service has committed both decisions. Retry HTTP during an API outage, never SMTP.
  await stop('api');
  await start('notifications');
  await until(
    'un intento de recibo durante la caída de la API',
    () =>
      stack.notificationSql(
        'SELECT count(*) FROM notification_receipt_outbox WHERE attempts>0;',
      ) === '2',
  );
  await start('api');
  stack.notificationSql('UPDATE notification_receipt_outbox SET available_at=now();');
  await until(
    'los recibos recuperados',
    () => visible() === 'Ana|SENT\nHistorico|CLAIMED\nIncierto|FAILED\nLuis|-',
  );
  await until(
    'confirmación de los dos recibos',
    () => stack.notificationSql('SELECT count(*) FROM notification_receipt_outbox;') === '0',
  );
  assert.equal(acceptedAt(), firstAcceptance, 'El recibo modificó la medición SMTP');
  const { messages, total } = await get(mailPort, '/api/v1/messages');
  assert.equal(total, 1);
  assert.deepEqual(
    messages[0].To.map((to) => to.Address),
    ['ana@example.test'],
  );
  const mail = await get(mailPort, '/api/v1/message/' + messages[0].ID);
  assert.match(mail.Text, /Título actualizado/);
  assert.doesNotMatch(mail.Text, /Luis/);
  console.log(
    '✔ Los reinicios respetaron el consentimiento y el último título. Los recibos se recuperaron sin repetir SMTP.',
  );
}

async function brokerRecovery({ stack, start, stop, until, mailPort }) {
  // Reuse the public flows exercised by the web tests, scoped to this disposable installation.
  process.env.TASKFLOW_TEST_PORT = stack.apiPort;
  process.env.MAIL_PORT = mailPort;
  const { account, verify, matching } =
    await import('../../frontend/taskflow-web/checks/local-accounts.mjs');
  await stop('notifications');
  stack.stopBroker();
  const cleanups = [];
  const user = await account({ after: (cleanup) => cleanups.push(cleanup) }, 'Elena');
  await verify(user);
  const prefs = await user.call('users/me/preferences');
  await user.call('users/me/preferences', 200, 'PUT', { ...prefs, emailNotifications: true });
  const { id } = await user.call('tasks', 201, 'POST', { title: 'Cola persistente' });
  const localTime = new Date(Date.now() + 5000).toISOString().slice(0, 19);
  await user.call('tasks/' + id + '/reminder', 204, 'PUT', { localTime, timeZone: 'UTC' });
  const [reminder] = await user.call('tasks/reminders');
  assert.match(reminder.id, /^[0-9a-f-]{36}$/);
  const where = " WHERE reminder_id='" + reminder.id + "'";
  const event = ' FROM task_event_outbox' + where;
  await until(
    'la reserva del evento en la API sin RabbitMQ',
    () =>
      stack.sql('SELECT attempts>0 AND published_at IS NULL AND failed_at IS NULL' + event) === 't',
  );
  stack.startBroker();
  stack.sql(
    'UPDATE task_event_outbox SET available_at=now()' +
      where +
      ' AND published_at IS NULL AND token IS NULL;',
  );
  await until(
    'la publicación sin consumidor',
    () => stack.sql('SELECT published_at IS NOT NULL' + event) === 't',
  );
  await stop('api');
  stack.stopBroker();
  stack.startBroker();
  await start('notifications');
  await until(
    'el consumo persistente sin acceso a la API',
    () =>
      stack.notificationSql(
        "SELECT authorization_started AND NOT permission_deferred AND state='PENDING' AND attempts=0 FROM notification_delivery" +
          where,
      ) === 't',
  );
  assert.equal((await matching(user.email, 'Recordatorio')).length, 0);

  await start('api');
  await until(
    'el envío con autorización vigente',
    async () => (await user.call('tasks/reminders'))[0].emailStatus === 'SENT',
  );
  const previous = Number(stack.sql('SELECT attempts' + event));
  stack.sql('UPDATE task_event_outbox SET published_at=NULL,available_at=now()' + where);
  await until(
    'la segunda publicación del mismo evento',
    () => Number(stack.sql('SELECT attempts' + event)) > previous,
  );
  await until('dos confirmaciones del consumidor', async () => {
    const response = await fetch(
      'http://127.0.0.1:' + stack.notificationsPort + '/actuator/prometheus',
      { signal: AbortSignal.timeout(5000) },
    );
    assert.equal(response.status, 200);
    const series = (await response.text())
      .split('\n')
      .find(
        (line) =>
          line.startsWith('taskflow_rabbit_consume_total{') && line.includes('result="ack"'),
      );
    return Number(series?.split(' ').at(-1)) === 2;
  });
  assert.equal(stack.notificationSql('SELECT count(*) FROM notification_inbox;'), '8');
  assert.equal(
    stack.notificationSql(
      'SELECT state,attempts,smtp_accepted_at>=due_at FROM notification_delivery' + where,
    ),
    'SENT|1|t',
  );
  assert.equal((await matching(user.email, 'Recordatorio')).length, 1);
  for (const cleanup of cleanups) await cleanup();
  console.log(
    '✔ Registro, sesión y programación sin broker. Dos publicaciones y un solo recordatorio tras recuperar RabbitMQ y la API.',
  );
}

await isolatedLab(
  async (lab) => {
    await upgradeV12(lab);
    await smtpRecovery(lab);
    await brokerRecovery(lab);
  },
  { beforeMigration: true },
);
