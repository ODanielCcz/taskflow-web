import { test, expect } from '@playwright/test';
test('registro, sesión, tareas y cuenta', async ({ page }) => {
  const email = 'qa' + Date.now() + '@example.com';
  const pass = 'PruebaTemporal!' + Date.now();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', async (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const nav = (name: string) => page.getByRole('link', { name, exact: true }).click();
  let created = false;
  try {
    await page.goto('/registro');
    await page.getByLabel('Nombre').fill('Daniel');
    for (const action of ['Crear cuenta', 'Entrar']) {
      await page.getByLabel('Correo electrónico').fill(email);
      await page.locator('#clave').fill(pass);
      await button(action);
      await page.waitForURL(action === 'Entrar' ? '**/hoy' : '**/login', { timeout: 8000 });
      if (action === 'Crear cuenta') created = true;
    }
    const cookie = async () =>
      (await page.context().cookies()).find((c) => c.name === '__Host-taskflow');
    const initial = await cookie();
    expect(initial).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict' });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible();
    const rotated = await cookie();
    expect(rotated).toBeDefined();
    expect(Boolean(rotated?.value && rotated.value !== initial?.value)).toBe(true);
    await page.getByRole('button', { name: /Nueva tarea/ }).click();
    await page.getByLabel('Título').fill('Revisar API');
    await page.getByLabel('Categoría', { exact: true }).fill('Trabajo');
    await page.getByLabel('Etiquetas separadas por comas').fill('api, web');
    await button('Guardar');
    await button('Revisar API');
    await expect(page.getByText('#web')).toBeVisible();
    await page.getByLabel('Nueva subtarea').fill('Validar token');
    await button('Añadir');
    await page.getByRole('checkbox', { name: 'Validar token' }).click();
    await expect(page.getByText('1/1')).toBeVisible();
    await button('Acciones del panel');
    await page.getByRole('menuitem', { name: 'Editar tarea' }).click();
    await page.getByLabel('Título').fill('API lista');
    await page.getByLabel('Descripción').fill('Flujo completo');
    await page.getByRole('combobox', { name: 'Prioridad', exact: true }).selectOption('HIGH');
    await button('Guardar');
    await expect(page.getByRole('heading', { name: 'API lista' })).toBeVisible();
    const detail = page.locator('app-detail');
    for (const value of ['Flujo completo', 'Trabajo', 'Alta', '#api', '#web', '1/1']) {
      await expect(detail).toContainText(value);
    }
    await button('Cerrar panel');
    await nav('Calendario');
    await button('API lista');
    await button('Acciones del panel');
    await page.getByRole('menuitem', { name: 'Mover a la papelera' }).click();
    await expect(page.getByText('En la papelera', { exact: true })).toBeVisible();
    await nav('Papelera');
    await button('Restaurar');
    await expect(page.getByText('Tarea restaurada')).toBeVisible();
    await nav('Hoy');
    await page.getByLabel('Completar API lista').click();
    await expect(page.getByText('Tarea completada')).toBeVisible();
    await nav('Estadísticas');
    await expect(page.getByText('1 de 1 completadas')).toBeVisible();
    await button('Menú de cuenta de Daniel');
    await page.getByRole('menuitem', { name: 'Mi cuenta' }).click();
    await expect(page.getByText(email, { exact: false })).toBeVisible();
    await expect(page.getByText(/Expira \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
    await page.getByLabel('Nombre', { exact: true }).fill('Daniel QA');
    await page.locator('#confirm-name').fill(pass);
    await button('Guardar nombre');
    await expect(page.getByText('Nombre actualizado')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Menú de cuenta' })).toContainText('Daniel QA');
    await button('Menú de cuenta de Daniel QA');
    const logout = page.waitForResponse(
      (r) => r.url().endsWith('/api/auth/logout') && r.request().method() === 'POST',
    );
    await page.getByRole('menuitem', { name: 'Salir' }).click();
    await page.waitForURL('**/login');
    expect((await logout).status()).toBe(204);
    await expect.poll(async () => !!(await cookie())).toBeFalsy();
    const refresh = await page.request.post('/api/auth/refresh', {
      data: {},
      headers: { 'X-TaskFlow-Web': '1' },
    });
    expect(refresh.status()).toBe(401);
    await page.goto('/tareas');
    await expect(page).toHaveURL(/login$/);
    expect(errors).toEqual([]);
  } finally {
    if (created) {
      // Remove this run's account through its own authenticated API.
      const login = await page.request.post('/api/auth/login', { data: { email, password: pass } });
      expect(login.status()).toBe(200);
      const { accessToken } = await login.json();
      const removed = await page.request.delete('/api/users/me', {
        headers: { Authorization: 'Bearer ' + accessToken },
        data: { currentPassword: pass },
      });
      expect(removed.status()).toBe(204);
    }
  }
});
test('acceso móvil', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/hoy');
  await expect(page.getByRole('heading')).toHaveText('Iniciar sesión');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
