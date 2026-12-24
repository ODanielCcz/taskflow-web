import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, inbox, matching, until, verify } from './local-accounts.mjs';

test('invitación verificada, cambio de permisos y entrega privada por SMTP local', async (t) => {
  await inbox('messages');
  const owner = await account(t, 'Responsable');
  const guest = await account(t, 'Invitada');
  const project = await owner.call('projects', 201, 'POST', { name: 'Pruebas compartidas' });
  const path = 'projects/' + project.id;
  const invite = await owner.call(path + '/invitations', 201, 'POST', {
    email: guest.email,
    role: 'VIEWER',
  });
  const accept = 'invitations/' + invite.id + '/accept';
  await guest.call(accept, 404, 'POST');
  await verify(guest);
  await guest.call(accept, 204, 'POST');
  const task = { title: 'Revisión semanal', plan: { projectId: project.id, tags: ['Revisión'] } };
  await guest.call('tasks', 403, 'POST', task);
  const member = path + '/members/' + guest.id;
  await owner.call(member, 204, 'PUT', { role: 'EDITOR' });
  const created = await guest.call('tasks', 201, 'POST', task);
  const taskPath = 'tasks/' + created.id;
  const events = await owner.call('activity?taskId=' + created.id);
  assert.ok(events.items.some((item) => item.actorId === guest.id));
  const prefs = await guest.call('users/me/preferences');
  await guest.call('users/me/preferences', 200, 'PUT', { ...prefs, emailNotifications: true });
  const schedule = async (seconds) => {
    const localTime = new Date(Date.now() + seconds * 1000).toISOString().slice(0, 19);
    await guest.call(taskPath + '/reminder', 204, 'PUT', { localTime, timeZone: 'UTC' });
  };
  const list = () => guest.call('tasks/reminders');
  await schedule(60);
  const [superseded] = await list();
  await schedule(5);
  await guest.call('tasks/reminders/' + superseded.id, 404, 'DELETE');
  assert.deepEqual(await owner.call('tasks/reminders'), []);
  const delivered = await until(async () =>
    (await list()).find((item) => item.emailStatus === 'SENT'),
  );
  assert.ok(delivered.due);
  const messages = await matching(guest.email, 'Recordatorio');
  assert.equal(messages.length, 1);
  const body = await inbox('message/' + messages[0].ID);
  assert.ok(body.Text.includes(task.title));
  assert.deepEqual(await matching(owner.email, 'Recordatorio'), []);
  await schedule(60);
  await owner.call(member, 204, 'DELETE');
  await guest.call(taskPath, 404);
  assert.deepEqual(await list(), []);
  assert.deepEqual((await guest.call('activity')).items, []);
  assert.equal((await owner.call(taskPath)).title, task.title);
});
