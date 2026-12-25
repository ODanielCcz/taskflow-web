import { expect, type Page, test } from '@playwright/test';
import { loginDemo, mockWorkspace } from './workspace';

async function enter(page: Page, tasks = ['Ensayar el teclado']) {
  await mockWorkspace(page, tasks);
  await page.routeWebSocket('**/api/live', (socket) =>
    socket.onMessage(() => socket.send('ready')),
  );
  await loginDemo(page);
  await expect(page.getByRole('heading', { name: 'Hoy', exact: true })).toBeVisible();
}

test('las páginas tienen título propio y el foco sigue la navegación sin saltar en una búsqueda', async ({
  page,
}) => {
  await page.goto('/login');
  await expect(page).toHaveTitle(/Iniciar sesión/);
  await page.getByRole('link', { name: /Olvidaste/ }).press('Enter');
  await expect(page).toHaveTitle(/Recuperar acceso/);
  await expect(page.getByRole('heading', { name: 'Recuperar acceso' })).toBeFocused();
  await enter(page);
  await expect(page.locator('main h1')).toBeFocused();
  await page.getByRole('link', { name: 'Mis tareas' }).press('Enter');
  const heading = page.getByRole('heading', { name: 'Mis tareas', level: 1 });
  await expect(heading).toBeFocused();
  const search = page.getByRole('searchbox', { name: 'Buscar en esta vista' });
  await search.fill('Sin resultados');
  await expect(page.getByRole('button', { name: 'Limpiar filtros' })).toBeVisible();
  await expect(search).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeFocused();
});

test('el primer enlace permite saltar el menú y continuar en el contenido con Tab', async ({
  page,
}) => {
  await enter(page);
  await page.getByRole('button', { name: 'Expandir menú' }).focus();
  await page.keyboard.press('Shift+Tab');
  const jump = page.getByRole('link', { name: 'Saltar al contenido' });
  await expect(jump).toBeFocused();
  await expect(jump).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(page.locator('main h1')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('main :focus')).toHaveCount(1);
  await expect(page).toHaveURL(/\/hoy$/);
});

test('la paleta anuncia cero coincidencias, vuelve a ofrecer opciones y devuelve el foco', async ({
  page,
}) => {
  await enter(page);
  const toggle = page.getByRole('button', { name: /Abrir paleta de comandos/ });
  await toggle.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Paleta de comandos' });
  const field = dialog.getByRole('combobox', { name: 'Buscar comandos' });
  await expect(field).toBeFocused();
  await field.press('ArrowUp');
  await expect(dialog.getByRole('option', { selected: true })).toBeInViewport();
  await field.fill('zzsinresultados');
  await expect(dialog.getByRole('status')).toContainText('Sin coincidencias');
  await expect(field).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog.getByRole('status')).toHaveAttribute('aria-atomic', 'true');
  await expect(dialog.getByRole('status')).toHaveAttribute('aria-live', 'polite');
  await expect(field).toHaveAccessibleDescription('');
  await expect(field).not.toHaveAttribute('aria-activedescendant', /.+/);
  await expect(dialog.getByRole('listbox')).toHaveCount(0);
  await field.fill('calendar');
  await expect(field).toHaveAttribute('aria-expanded', 'true');
  await expect(field).toHaveAccessibleDescription('');
  const current = dialog.getByRole('option', { selected: true });
  await expect(current).toContainText('Calendario');
  await expect(field).toHaveAttribute('aria-activedescendant', (await current.getAttribute('id'))!);
  await field.press('Escape');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Control+k');
  await field.fill('calendario');
  await field.press('Enter');
  await expect(page.getByRole('heading', { name: 'Calendario', level: 1 })).toBeFocused();
});

test.describe('Uso táctil y preferencias visuales', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, reducedMotion: 'reduce' });

  test('los controles principales dan 44 px de área táctil sin invadir el control contiguo', async ({
    page,
  }) => {
    await enter(page);
    await expect(
      page.getByRole('button', { name: 'Ensayar el teclado', exact: true }),
    ).toBeVisible();
    const touch = page.locator(
      '.bar :is(a,button,input), nav .icon, .desk-heading :is(button,select), app-row :is(button,input)',
    );
    const issues = await touch.evaluateAll((elements) =>
      elements.flatMap((el) => {
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) return [];
        const x = rect.x + rect.width / 2,
          y = rect.y + rect.height / 2;
        const taken = y < innerHeight && !el.contains(document.elementFromPoint(x, y));
        return taken || rect.width < 44 || rect.height < 44
          ? [
              {
                id: el.getAttribute('aria-label') || el.textContent?.trim(),
                w: rect.width,
                h: rect.height,
                taken,
              },
            ]
          : [];
      }),
    );
    expect(issues).toEqual([]);
    const trigger = page.getByRole('button', { name: /Abrir paleta de comandos/ });
    await trigger.tap();
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await expect(palette).toHaveCSS('animation-name', 'none');
    const close = palette.getByRole('button', { name: /Cerrar paleta/ });
    const box = await close.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await close.tap();
    await expect(palette).not.toBeVisible();
  });

  test('con contraste forzado se ven selección, controles nativos y foco', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await enter(page);
    const check = page.getByRole('checkbox', { name: 'Completar Ensayar el teclado' });
    await expect(check).toBeVisible();
    const priority = page.getByRole('combobox', { name: 'Filtrar prioridad' });
    expect(await check.evaluate((el) => getComputedStyle(el).appearance)).not.toBe('none');
    expect(await priority.evaluate((el) => getComputedStyle(el).appearance)).not.toBe('none');
    await expect(priority).toHaveCSS('background-image', 'none');
    const nav = page.getByRole('navigation', { name: 'Principal' });
    const here = nav.getByRole('link', { name: 'Hoy' });
    await expect(here).toHaveAttribute('aria-current', 'page');
    await here.press('Tab');
    const next = nav.getByRole('link', { name: 'Mis tareas' });
    await expect(next).toBeFocused();
    await expect(next).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Control+k');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('dialog').getByRole('option', { selected: true })).toHaveCSS(
      'outline-style',
      'solid',
    );
    await page.keyboard.press('Escape');
    await expect(next).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
});

test('al pasar de escritorio a móvil el panel reserva el foco y desactiva el fondo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 941, height: 700 });
  await enter(page);
  const task = page.getByRole('button', { name: 'Ensayar el teclado', exact: true });
  const nav = page.getByRole('navigation', { name: 'Principal' });
  await task.press('Enter');
  await expect(page.getByRole('complementary')).toBeFocused();
  await expect(nav).toBeVisible();
  await page.getByRole('searchbox').focus();
  await page.setViewportSize({ width: 940, height: 700 });
  const modal = page.getByRole('dialog', { name: 'Ensayar el teclado' });
  await expect(modal).toHaveAttribute('aria-modal', 'true');
  const title = modal.getByRole('heading', { name: 'Ensayar el teclado' });
  await expect(title).toBeFocused();
  for (const selector of ['nav a', '.bar input[type=search]', '.skip-link']) {
    const behind = page.locator(selector).first();
    expect(await behind.evaluate((el) => !!el.closest('[inert]'))).toBe(true);
    await behind.evaluate((el) => (el as HTMLElement).focus());
    await expect(title).toBeFocused();
  }
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(nav).toBeVisible();
  await expect(task).toBeFocused();
});

test('la selección de teclado sigue a la misma tarea cuando llegan sugerencias tardías', async ({
  page,
}) => {
  await enter(
    page,
    Array.from({ length: 20 }, (_, i) => 'Informe ' + (i + 1)),
  );
  let respond!: () => void;
  const pending = new Promise<void>((resolve) => (respond = resolve));
  await page.route('**/api/tasks/page*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('q') !== 'informe') return route.fallback();
    await pending;
    const other = { id: '21', title: 'Informe de otra página', tags: [], status: 'PENDING' };
    return route.fulfill({ json: { items: [other], hasMore: false } });
  });
  await page.keyboard.press('Control+k');
  const field = page.getByRole('combobox', { name: 'Buscar comandos' });
  const options = page.getByRole('dialog').getByRole('option');
  const current = page.getByRole('dialog').getByRole('option', { selected: true });
  await field.fill('informe');
  try {
    await expect(options).toHaveCount(20);
    await field.press('ArrowUp');
    await expect(current).toContainText('Informe 20');
    await expect(current).toBeInViewport({ ratio: 0.99 });
  } finally {
    respond();
  }
  await expect(options).toHaveCount(21);
  await expect(current).toContainText('Informe 20');
  await expect(current).toBeInViewport({ ratio: 0.99 });
  await expect(field).toHaveAttribute('aria-activedescendant', (await current.getAttribute('id'))!);
  await field.press('Enter');
  await expect(page.getByRole('complementary', { name: 'Informe 20' })).toBeFocused();
});

test('la paleta permite ver la opción activa y el mensaje vacío con poca altura', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 240 });
  await enter(page);
  await expect(page.getByRole('button', { name: 'Ensayar el teclado', exact: true })).toBeVisible();
  await page.keyboard.press('Control+k');
  const field = page.getByRole('combobox', { name: 'Buscar comandos' });
  await field.press('ArrowUp');
  const current = page.getByRole('dialog').getByRole('option', { selected: true });
  await expect(current).toContainText('Ensayar el teclado');
  await expect(current).toBeInViewport({ ratio: 0.99 });
  const list = page.getByRole('dialog').getByRole('listbox');
  expect(await list.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(88);
  await field.fill('zzsinresultados');
  await expect(page.locator('.palette-empty')).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole('dialog').getByText(/Enter Ejecutar/)).toBeInViewport({ ratio: 1 });
  await expect(field).toBeInViewport({ ratio: 1 });
});
