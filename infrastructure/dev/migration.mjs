import assert from 'node:assert/strict';

// Seed the previous release through real Flyway V1–V12. Two retryable messages
// will exercise the SMTP recovery test, with a separate interrupted send to review.
const legacy = `
  BEGIN;
  DO $$
  BEGIN
    IF EXISTS (SELECT FROM users) OR EXISTS (SELECT FROM tasks) OR EXISTS (SELECT FROM task_event_outbox)
       OR EXISTS (SELECT FROM notification_delivery) OR EXISTS (SELECT FROM notification_inbox) THEN
      RAISE EXCEPTION 'The migration fixture requires an empty disposable database';
    END IF;
  END $$;
  INSERT INTO users(id,name,email,password_hash,status,created_at,verified)
    SELECT gen_random_uuid(),name,lower(name)||'@example.test','unused','ACTIVE',now(),true
    FROM unnest(ARRAY['Ana','Luis','Reserva','Incierto','Previo','Historico','Aplazado']) name;
  INSERT INTO user_preferences(user_id,email_notifications) SELECT id,true FROM users;
  INSERT INTO tasks(id,owner_id,title,status,created_at)
    SELECT gen_random_uuid(),id,'Aviso de ' || name,'PENDING',now() FROM users;
  INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
    SELECT gen_random_uuid(),id,owner_id,
      CASE WHEN title='Aviso de Reserva' THEN now()+interval '1 hour' ELSE now()-interval '2 seconds' END,'UTC'
    FROM tasks;
  UPDATE task_reminders r SET email_status=CASE WHEN u.name='Previo' THEN 'SENT' ELSE 'CLAIMED' END
    FROM users u WHERE u.id=r.user_id AND u.name IN ('Previo','Historico','Incierto','Aplazado');
  INSERT INTO notification_delivery(reminder_id,task_id,due_at,next_attempt_at,state,attempts,token,lease_until)
    SELECT r.id,r.task_id,r.remind_at,
      CASE WHEN u.name='Aplazado' THEN now()+interval '1 hour' ELSE r.remind_at END,
      CASE u.name WHEN 'Reserva' THEN 'RESERVED' WHEN 'Incierto' THEN 'SENDING'
           WHEN 'Previo' THEN 'SENT' WHEN 'Aplazado' THEN 'RETRY' ELSE 'PENDING' END,
      CASE WHEN u.name IN ('Incierto','Previo','Aplazado') THEN 1 ELSE 0 END,
      CASE WHEN u.name IN ('Reserva','Incierto') THEN gen_random_uuid() END,
      CASE WHEN u.name IN ('Reserva','Incierto') THEN now()+interval '1 minute' END
    FROM task_reminders r JOIN users u ON u.id=r.user_id WHERE u.name<>'Historico';
  UPDATE task_event_outbox SET published_at=now(),attempts=1;
  INSERT INTO notification_inbox(event_id) SELECT event_id FROM task_event_outbox;
  COMMIT;
`;

export async function upgradeV12({ stack, start, stop }) {
  await start('api', { SPRING_FLYWAY_TARGET: '12', TASKFLOW_EVENTS_ENABLED: 'false' });
  stack.sql(legacy);
  await assert.rejects(stack.transfer(), /Detén las API/);
  await stop('api');
  await stack.transfer();
  await stack.transfer();
  assert.equal(stack.notificationSql('SELECT count(*) FROM taskflow_transfer.delivery;'), '6');
  const pair = stack.sql('SELECT id FROM taskflow_transfer.pair;');
  stack.notificationSql('UPDATE taskflow_transfer.pair SET id=gen_random_uuid();');
  await assert.rejects(stack.transfer(), /no coincide/);
  stack.notificationSql("UPDATE taskflow_transfer.pair SET id='" + pair + "';");
  // Simulate an interrupted binary COPY before the destination has been checked.
  stack.sql('UPDATE taskflow_transfer.pair SET ready=false;');
  stack.notificationSql(`
    UPDATE taskflow_transfer.pair SET ready=false, fingerprint=NULL;
    DELETE FROM taskflow_transfer.delivery WHERE state='PENDING';
  `);
  await stack.transfer();
  assert.equal(stack.notificationSql('SELECT count(*) FROM taskflow_transfer.delivery;'), '6');
  stack.notificationSql('UPDATE taskflow_transfer.pair SET ready=false;');
  await stack.transfer();
  assert.equal(stack.notificationSql('SELECT ready FROM taskflow_transfer.pair;'), 't');
  stack.sql("UPDATE notification_delivery SET updated_at=updated_at+interval '1 second';");
  await assert.rejects(stack.transfer(), /difiere del origen/);
  stack.sql("UPDATE notification_delivery SET updated_at=updated_at-interval '1 second';");
  stack.notificationSql('UPDATE taskflow_transfer.delivery SET attempts=attempts+1;');
  await assert.rejects(stack.transfer(), /difiere del origen/);
  stack.notificationSql('UPDATE taskflow_transfer.delivery SET attempts=attempts-1;');
  await stack.transfer();
  await start('api');
  await start('notifications', {
    TASKFLOW_REMINDERS_ENABLED: 'false',
    TASKFLOW_RECEIPTS_ENABLED: 'false',
  });
  await stack.transfer();
  assert.equal(stack.sql('SELECT count(*) FROM flyway_schema_history WHERE success;'), '19');
  assert.equal(stack.sql("SELECT to_regclass('public.tasks_project_with_tags') IS NOT NULL;"), 't');
  assert.equal(
    stack.notificationSql('SELECT count(*) FROM flyway_schema_history WHERE success;'),
    '4',
  );
  assert.equal(
    stack.notificationSql(
      'SELECT count(*) FROM notification_delivery WHERE smtp_accepted_at IS NOT NULL OR permission_deferred;',
    ),
    '0',
  );
  assert.equal(stack.sql("SELECT to_regclass('public.notification_delivery') IS NULL;"), 't');
  assert.equal(
    stack.notificationSql(
      "SELECT to_regclass('public.users') IS NULL AND to_regclass('public.tasks') IS NULL;",
    ),
    't',
  );
  assert.equal(stack.sql('SELECT count(*) FROM taskflow_v12.notification_delivery;'), '6');
  assert.equal(stack.notificationSql('SELECT count(*) FROM notification_inbox;'), '7');
  assert.equal(
    stack.notificationSql(
      'SELECT count(*) FROM notification_delivery WHERE delivery_id=reminder_id;',
    ),
    '6',
  );
  assert.equal(
    stack.notificationSql(
      'SELECT state,attempts FROM notification_delivery ORDER BY state,attempts;',
    ),
    'PENDING|0\nPENDING|0\nPENDING|0\nRETRY|1\nSENT|1\nUNKNOWN|1',
  );
  assert.equal(stack.notificationSql('SELECT result FROM notification_receipt_outbox;'), 'FAILED');
  assert.equal(
    stack.sql(
      "SELECT count(*) FROM task_reminders WHERE email_delivery_id=id AND email_status='CLAIMED';",
    ),
    '2',
  );
  assert.equal(
    stack.sql(
      "SELECT count(*) FROM task_reminders WHERE email_delivery_id IS NULL AND email_status='CLAIMED';",
    ),
    '1',
  );
  await stop('notifications');
  console.log(
    '✔ V12 se trasladó una vez. Las reservas, reintentos y envíos inciertos conservaron su identidad.',
  );
}
