import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, expect as playwrightExpect } from '@playwright/test';

const expect = playwrightExpect.configure({ timeout: 15000 });

const root = fileURLToPath(new URL('../dist/taskflow-web/browser/', import.meta.url));
const mime = {
  '.html': 'text/html',
  '.webmanifest': 'application/manifest+json',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// Un servidor HTTP real permite que el service worker controle la navegación.
// Las respuestas de la API se simulan exclusivamente en este servidor de prueba.
function serve(state) {
  return createServer(async (request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    response.setHeader('Cache-Control', 'no-store');
    if (path.startsWith('/api/')) {
      response.setHeader('Content-Type', 'application/json');
      const send = (data, status = 200) => response.writeHead(status).end(JSON.stringify(data));
      if (path.startsWith('/api/auth/')) return send({ accessToken: 'access-' + state.user });
      if (path === '/api/users/me') return send({ id: state.user, name: state.user });
      if (path === '/api/users/me/preferences')
        return send({
          initialView: 'hoy',
          timeZone: null,
          firstDayOfWeek: 1,
          theme: 'dark',
          inAppNotifications: true,
          emailNotifications: false,
        });
      if (path === '/api/tasks' && request.method === 'POST') {
        let body = '';
        for await (const chunk of request) body += chunk;
        state.posts.push({
          key: request.headers['idempotency-key'],
          auth: request.headers.authorization,
          body: JSON.parse(body),
        });
        if (state.posts.length === 1) return send({}, 503);
        return send({ id: 'task-1' }, 201);
      }
      if (path.endsWith('/page')) return send({ items: [], hasMore: false });
      if (path.endsWith('/counters'))
        return send({ today: 0, total: 0, pending: 0, priorities: {} });
      return send([]);
    }
    if (state.unavailable && ['/hoy', '/inicio', '/index.html'].includes(path)) {
      if (request.method === 'HEAD') return response.writeHead(503).end();
      return response.destroy();
    }
    const file = resolve(root, extname(path) ? '.' + path : 'index.html');
    if (!file.startsWith(root)) return response.writeHead(404).end();
    try {
      response.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream');
      response.end(await readFile(file));
    } catch {
      response.writeHead(404).end();
    }
  });
}

test('instalación, recarga sin red, reintento idempotente y cambio de cuenta', async (t) => {
  await readFile(root + 'index.html');
  const state = { user: 'Ana', posts: [], unavailable: false };
  const server = serve(state);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  // Chromium disables installation in incognito contexts. An empty directory
  // argument gives this test an isolated profile that Playwright cleans up.
  const context = await chromium.launchPersistentContext('', {
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    baseURL: 'http://127.0.0.1:' + server.address().port,
  });
  t.after(() => context.close());
  const page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const capture = async (title) => {
    await page.getByLabel('Nuevo borrador').fill(title);
    await page.getByRole('button', { name: 'Guardar sin conexión' }).click();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  };
  const summary = page.locator('app-offline-panel summary');
  const reconnect = async () => {
    await context.setOffline(false);
    await page.locator('app-root').waitFor({ state: 'attached' });
    await page.waitForURL('**/hoy');
  };
  await page.goto('/login');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const browserPage = await context.newCDPSession(page);
  try {
    const { installabilityErrors } = await browserPage.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors, []);
  } finally {
    await browserPage.detach();
  }
  const manifest = await page.evaluate(async () =>
    (await fetch(document.querySelector('link[rel=manifest]').href)).json(),
  );
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/inicio');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find((icon) => icon.sizes === size + 'x' + size);
    assert.ok(icon);
    const width = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img.naturalWidth;
    }, icon.src);
    assert.equal(width, size);
  }
  await page.fill('[name=email]', 'ana@example.org');
  await page.fill('#clave', 'demo');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.waitForURL('**/hoy');
  await context.setOffline(true);
  await summary.click();
  await capture('Reservar una mesa');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible();
  await expect(page.getByText('Reservar una mesa', { exact: true })).toBeVisible();
  await capture('Cancelar');
  await page.getByRole('button', { name: 'Descartar Cancelar' }).click();
  await expect(page.getByText('Cancelar', { exact: true })).toHaveCount(0);
  assert.equal(state.posts.length, 0);
  const accessible = await page.evaluate(() =>
    fetch('/api/users/me').then(
      () => true,
      () => false,
    ),
  );
  assert.equal(accessible, false);
  await reconnect();
  await summary.click();
  await page.getByRole('button', { name: 'Reintentar sincronización' }).click();
  await expect(summary).toHaveCount(0);
  assert.equal(state.posts.length, 2);
  assert.deepEqual(state.posts[1], state.posts[0]);
  assert.match(state.posts[0].key, /^[0-9a-f-]{36}$/i);
  assert.equal(state.posts[0].auth, 'Bearer access-Ana');
  assert.deepEqual(state.posts[0].body, { title: 'Reservar una mesa' });

  // The network can be back before the server. No second "online" event will arrive.
  state.unavailable = true;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible();
  assert.equal(await page.evaluate(() => navigator.onLine), true);
  const pendingTitle = page.getByLabel('Nuevo borrador');
  await pendingTitle.fill('Mientras tanto');
  state.unavailable = false;
  await expect(page.getByRole('status')).toContainText('Ya hay conexión');
  await expect(pendingTitle).toHaveValue('Mientras tanto');
  await page.getByRole('button', { name: 'Guardar sin conexión' }).click();
  await expect(page.getByRole('button', { name: 'Menú de cuenta' })).toBeVisible();
  await expect(summary).toHaveCount(0);
  await expect.poll(() => state.posts.length).toBe(3);
  assert.deepEqual(state.posts[2].body, { title: 'Mientras tanto' });

  await context.setOffline(true);
  await summary.click();
  await capture('Privado de Ana');
  await page.reload();
  await expect(page.getByText('Privado de Ana', { exact: true })).toBeVisible();
  state.user = 'Bea';
  await reconnect();
  await expect(page.getByRole('button', { name: 'Menú de cuenta' })).toContainText('Bea');
  await expect(summary).toHaveCount(0);
  assert.equal(state.posts.length, 3);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /Ana|access-/);
  const cachePaths = await page.evaluate(async () => {
    const entries = await (await caches.open((await caches.keys())[0])).keys();
    return entries.map((request) => new URL(request.url).pathname).sort();
  });
  assert.deepEqual(cachePaths, [
    '/drafts.js',
    '/icons/taskflow-192.png',
    '/icons/taskflow-512.png',
    '/manifest.webmanifest',
    '/offline.html',
    '/offline.js',
  ]);
  assert.deepEqual(errors, []);
});
