import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

// Only use disposable accounts and a local Mailpit inbox. Never output codes or tokens.
const api = 'http://127.0.0.1:' + Number(process.env.TASKFLOW_TEST_PORT || 8080) + '/api/';
const mail = 'http://127.0.0.1:' + Number(process.env.MAIL_PORT || 8025) + '/api/v1/';

async function request(path, expected, method = 'GET', data, token) {
  const response = await fetch(api + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(data),
  });
  assert.equal(response.status, expected, method + ' ' + path);
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}
export async function inbox(path) {
  const response = await fetch(mail + path, {
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  });
  assert.equal(response.status, 200);
  return response.json();
}
export async function matching(email, subject) {
  const { messages } = await inbox('messages');
  return messages.filter(
    (m) => m.To.some((recipient) => recipient.Address === email) && m.Subject.includes(subject),
  );
}
export async function until(read) {
  const deadline = Date.now() + 65000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await delay(500);
  }
  assert.fail('No se recibió la entrega prevista dentro del plazo.');
}
export async function account(t, name) {
  const email = 'qa-' + randomUUID() + '@example.org';
  const password = randomUUID();
  await request('auth/register', 201, 'POST', { name, email, password });
  const { accessToken } = await request('auth/login', 200, 'POST', { email, password });
  const call = (path, expected = 200, method = 'GET', data) =>
    request(path, expected, method, data, accessToken);
  t.after(() => call('users/me', 204, 'DELETE', { currentPassword: password }));
  const { id } = await call('users/me');
  const signIn = async (page) => {
    await page.goto('/login');
    await page.getByLabel('Correo electrónico').fill(email);
    await page.locator('#clave').fill(password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('button', { name: 'Menú de cuenta' }).waitFor();
  };
  const openLive = () => {
    const origin = new URL(api).origin;
    const socket = new WebSocket(origin.replace(/^http/, 'ws') + '/api/live', {
      headers: { Origin: origin },
    });
    socket.addEventListener('open', () => socket.send(accessToken), { once: true });
    return socket;
  };
  return { call, email, id, signIn, openLive };
}
export async function verify({ call, email }) {
  await call('users/me/verification', 202, 'POST');
  const message = await until(async () => (await matching(email, 'Verificar'))[0]);
  const { Text } = await inbox('message/' + message.ID);
  const code = Text.match(/[A-Za-z0-9_-]{43}/)?.[0];
  assert.ok(code);
  await request('auth/verify', 204, 'POST', { code });
  assert.equal((await call('users/me/settings')).verified, true);
}
