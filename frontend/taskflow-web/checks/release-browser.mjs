import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createHash, randomUUID, X509Certificate } from 'node:crypto';
import { observePolicy } from './policy.mjs';

// Use one browser context across the six changes. Trust only the disposable proxy's
// public key in addition to the platform trust store. No external URL or user profile.
export async function observeRelease(port, certificate) {
  assert.ok(/^\d+$/.test(port) && +port > 0 && +port <= 65535);
  const baseURL = 'https://127.0.0.1:' + port;
  const key = new X509Certificate(certificate).publicKey.export({ format: 'der', type: 'spki' });
  const pin = createHash('sha256').update(key).digest('base64');
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    args: ['--ignore-certificate-errors-spki-list=' + pin],
  });
  try {
    const page = await browser.newPage({ baseURL, locale: 'es-MX' });
    page.setDefaultTimeout(15_000);
    const policyErrors = [];
    await observePolicy(page, (directive) => policyErrors.push(directive));
    return observePage(page, baseURL, () => browser.close(), policyErrors);
  } catch (error) {
    await browser.close();
    throw error;
  }
}

function observePage(page, baseURL, close, policyErrors) {
  const credentials = { email: 'qa-' + randomUUID() + '@example.org', password: randomUUID() };
  const title = 'Prueba de versión ' + randomUUID().slice(0, 8);
  const button = (name) => page.getByRole('button', { name, exact: true });
  let previous;
  let pageErrors = 0;
  page.on('pageerror', () => pageErrors++);

  async function createTask() {
    await page.goto('/registro');
    await page.getByLabel('Nombre').fill('Prueba de versión');
    for (const [label, url] of [
      ['Crear cuenta', '**/login'],
      ['Entrar', '**/hoy'],
    ]) {
      await page.getByLabel('Correo electrónico').fill(credentials.email);
      await page.locator('#clave').fill(credentials.password);
      await button(label).click();
      await page.waitForURL(url);
    }
    await page.getByRole('button', { name: /Nueva tarea/ }).click();
    await page.getByLabel('Título').fill(title);
    await button('Guardar').click();
  }

  async function visit() {
    if (!previous) {
      await createTask();
    } else {
      const [refresh] = await Promise.all([
        page.waitForResponse(
          (r) => r.url() === baseURL + '/api/auth/refresh' && r.request().method() === 'POST',
        ),
        page.reload({ waitUntil: 'domcontentloaded' }),
      ]);
      assert.equal(refresh.status(), 200);
    }
  }

  async function check(version) {
    const ready = page
      .waitForEvent(
        'websocket',
        (socket) => socket.url() === baseURL.replace('https:', 'wss:') + '/api/live',
      )
      .then((socket) => socket.waitForEvent('framereceived', ({ payload }) => payload === 'ready'));
    await Promise.all([ready, visit()]);
    await page.getByRole('heading', { name: 'Hoy' }).waitFor();
    await button(title).waitFor();
    const marker = page.locator('meta[name="taskflow-lab-version"][content="B"]');
    assert.equal(await marker.count(), version === 'B' ? 1 : 0);
    const cookies = await page.context().cookies(baseURL);
    const cookie = cookies.find((c) => c.name === '__Host-taskflow');
    assert.ok(cookie?.secure && cookie.httpOnly && cookie.sameSite === 'Strict');
    assert.ok(cookie.value && cookie.value !== previous);
    assert.equal(pageErrors, 0);
    assert.deepEqual(policyErrors, []);
    console.log(
      'Chromium · versión ' +
        version +
        ' · tarea visible · WSS autenticado · ' +
        (previous ? 'sesión renovada.' : 'registro e inicio de sesión.'),
    );
    previous = cookie.value;
  }

  // Use only this browser test's credentials. Keep HTTP responses out of error output.
  async function remove(request) {
    const login = await request('/api/auth/login', { method: 'POST', body: credentials });
    assert.equal(login.status, 200);
    const token = JSON.parse(login.body).accessToken;
    const result = await request('/api/users/me', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token },
      body: { currentPassword: credentials.password },
    });
    assert.equal(result.status, 204);
    console.log('Cuenta temporal de Chromium eliminada.');
  }
  return { check, remove, close };
}
