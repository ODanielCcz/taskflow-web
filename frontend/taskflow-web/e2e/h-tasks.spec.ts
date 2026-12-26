import { expect, test, type Page } from '@playwright/test';
import { loginDemo, mockWorkspace } from './workspace';

const taskTitle = 'Preparar informe';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const desktop = { width: 1280, height: 800 };
const mobile = { width: 320, height: 568 };

async function workspace(page: Page) {
  const today = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'));
  await page.routeWebSocket('**/api/live', (ws) => ws.onMessage(() => ws.send('ready')));
  await mockWorkspace(page, [taskTitle], { [today]: 1 });
  const task = {
    id: '1',
    version: 1,
    title: taskTitle,
    priority: 'NORMAL',
    status: 'PENDING',
    tags: ['investigación'],
    category: 'Trabajo',
    description: 'Cierre del ejercicio. Comparar cifras y preparar el resumen para la reunión.',
    dueDate: today,
  };
  let trash = false;
  let subtasks = [{ id: '5', title: 'Verificar cifras', done: false }];
  await page.route('**/api/tasks/**', (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    switch (pathname) {
      case '/api/tasks/page':
        return route.fulfill({
          json: { items: trash === searchParams.has('trash') ? [task] : [], hasMore: false },
        });
      case '/api/tasks/1/plan':
        return route.fulfill({ json: { task, subtasks } });
      case '/api/tasks/1':
        if (request.method() === 'DELETE') trash = true;
        else task.title = request.postDataJSON().title;
        break;
      case '/api/tasks/1/restore':
        trash = false;
        break;
      case '/api/tasks/1/priority':
        task.priority = request.postDataJSON().priority;
        break;
      case '/api/tasks/1/due-date':
        task.dueDate = request.postDataJSON().dueDate;
        break;
      case '/api/tasks/1/subtasks/5':
        if (request.method() === 'DELETE') subtasks = [];
        else if (subtasks[0]) subtasks[0].done = request.postDataJSON().done;
        break;
      default:
        return route.fallback();
    }
    task.version++;
    return route.fulfill({ status: 204 });
  });
  await loginDemo(page);
}

async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page
      .locator('html, .desk, .desk > .content, aside, dialog[open]')
      .evaluateAll((els) =>
        els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.tagName),
      ),
  ).toEqual([]);
}

test('selección, edición y cierre del detalle conservan el contexto de teclado', async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await workspace(page);
  const row = button(page, taskTitle);
  await row.press('Enter');
  const panel = page.getByRole('complementary', { name: taskTitle });
  await expect(panel).toBeFocused();
  await expect(row).toHaveAttribute('aria-current', 'true');
  await expect(row).toHaveAccessibleDescription(/investigación/);
  await page.keyboard.press('Tab');
  await expect(button(page, 'Cerrar panel')).toBeFocused();
  await button(page, 'Acciones del panel').press('Enter');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Acciones del panel')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Editar tarea' }).press('Enter');
  const title = page.getByLabel('Título', { exact: true });
  await expect(title).toBeFocused();
  await title.fill('Revisar informe');
  await button(page, 'Guardar').press('Enter');
  await expect(page.getByRole('complementary', { name: 'Revisar informe' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Revisar informe')).toBeFocused();
  await expect(button(page, 'Revisar informe')).not.toHaveAttribute('aria-current', 'true');
});

test('a 320 px, el diálogo de fecha y el editor se cierran por separado', async ({ page }) => {
  await page.setViewportSize(mobile);
  await workspace(page);
  await button(page, taskTitle).press('Enter');
  const panel = page.getByRole('dialog', { name: taskTitle });
  await expect(panel.getByRole('heading', { name: taskTitle })).toBeFocused();
  await expect(panel).toHaveAttribute('aria-modal', 'true');
  await expect.poll(() => page.locator('aside').evaluate((el) => el.scrollTop)).toBe(0);
  await fits(page);
  await button(page, 'Cerrar panel').press('Shift+Tab');
  await expect(panel.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(button(page, 'Cerrar panel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, taskTitle)).toBeFocused();
  const create = page.getByRole('button', { name: /Nueva tarea/ });
  await create.press('Enter');
  await expect(page.getByLabel('Título', { exact: true })).toBeFocused();
  const trigger = page.getByRole('button', { name: /^Vencimiento:/ });
  await trigger.press('Enter');
  const picker = page.getByRole('dialog', { name: 'Elegir vencimiento' });
  await expect(picker).toHaveAccessibleDescription(/flechas/);
  await expect(picker.locator('[aria-current="date"]')).toBeFocused();
  await page.keyboard.press('PageDown');
  await expect(picker.locator('[tabindex="0"]')).toBeFocused();
  await fits(page);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await expect(picker.locator('[aria-current="date"]')).toBeFocused();
  for (const name of ['Hoy', 'Mañana', 'Sin fecha']) {
    await page.keyboard.press('Tab');
    await expect(picker.getByRole('button', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName('Vencimiento: Sin fecha');
  const repeat = page.getByRole('combobox', { name: 'Repetición', exact: true });
  await repeat.selectOption('DAILY');
  await expect(repeat).toHaveAccessibleDescription(/Elige una fecha/);
  await expect(repeat).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');
  await expect(create).toBeFocused();
});

test('guardar en segundo plano no interrumpe la búsqueda', async ({ page }) => {
  await workspace(page);
  let release!: () => void;
  const response = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/tasks/1', async (route) => {
    await response;
    await route.fallback();
  });
  await button(page, 'Acciones de ' + taskTitle).press('Enter');
  await page.getByRole('menuitem', { name: 'Editar tarea' }).press('Enter');
  await button(page, 'Guardar').press('Enter');
  const search = page.getByRole('searchbox');
  await search.focus();
  release();
  await expect(page.getByRole('heading', { name: taskTitle })).toBeVisible();
  await expect(search).toBeFocused();
});

test('un conflicto tardío no se atribuye al borrador siguiente', async ({ page }) => {
  await workspace(page);
  let respond!: () => void;
  const pending = new Promise<void>((resolve) => {
    respond = resolve;
  });
  await page.route('**/api/tasks', async (route) => {
    await pending;
    await route.fulfill({ status: 409, json: { detail: 'Conflicto al guardar.' } });
  });
  const create = page.getByRole('button', { name: /Nueva tarea/ });
  const title = page.getByLabel('Título', { exact: true });
  const save = button(page, 'Guardar');
  try {
    await create.press('Enter');
    await title.fill('Primer borrador');
    await save.press('Enter');
    await expect(save).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(create).toBeFocused();
    await create.press('Enter');
    await title.fill('Segundo borrador');
  } finally {
    respond();
  }
  await expect(page.getByRole('status').filter({ hasText: 'tarea anterior' })).toBeVisible();
  await expect(page.locator('app-editor').getByRole('alert')).toHaveCount(0);
  await expect(save).toHaveAccessibleDescription('');
  await expect(title).toHaveValue('Segundo borrador');
  await expect(title).toBeFocused();
});

test('al continuar una lista el foco alcanza la primera tarea nueva sin perder la selección', async ({
  page,
}) => {
  const [first, next] = ['Preparar', 'Presentar'].map((title, i) => ({
    id: String(i + 1),
    title,
    status: 'PENDING',
    priority: 'NORMAL',
    tags: [],
    dueDate: null,
  }));
  await mockWorkspace(page, []);
  await page.route('**/api/tasks/page?*', (route) => {
    const { searchParams } = new URL(route.request().url());
    const more = !searchParams.has('cursor');
    return route.fulfill({
      json: more
        ? { items: [first], hasMore: true, nextCursor: 'dos' }
        : { items: [first, next], hasMore: false },
    });
  });
  await loginDemo(page);
  const selected = button(page, 'Preparar');
  const panel = page.getByRole('complementary', { name: 'Preparar' });
  await selected.press('Enter');
  await expect(panel).toBeFocused();
  await selected.press('Enter');
  await expect(panel).toBeFocused();
  await button(page, 'Mostrar más').press('Enter');
  await expect(button(page, 'Presentar')).toBeFocused();
  await expect(selected).toHaveAttribute('aria-current', 'true');
  await expect(panel).toBeVisible();
});

async function continueDuringRefresh(page: Page, result: 'more' | 'last' | 'empty') {
  await mockWorkspace(page, []);
  await page.routeWebSocket('**/api/live', (ws) => ws.onMessage(() => ws.send('ready')));
  const item = { id: '1', title: 'Preparar', status: 'PENDING', priority: 'NORMAL', tags: [] };
  const cursors: string[] = [];
  let resume!: () => void;
  const waiting = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let reads = 0;
  await page.route('**/api/tasks/page?*', async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    if (cursor) {
      cursors.push(cursor);
      const next = { ...item, id: '2', title: 'Presentar' };
      return route.fulfill({ json: { items: [next], hasMore: false } });
    }
    // The live channel requests a fresh snapshot when it first connects.
    const initial = ++reads === 1;
    if (!initial) await waiting;
    return route.fulfill({
      json: {
        items: initial || result !== 'empty' ? [item] : [],
        hasMore: initial || result === 'more',
        nextCursor: initial ? 'antes' : 'nuevo',
      },
    });
  });
  await loginDemo(page);
  try {
    await expect.poll(() => reads).toBe(2);
    const more = button(page, 'Mostrar más');
    await expect(more).toBeEnabled();
    await more.press('Enter');
    await expect(button(page, 'Cargando…')).toBeFocused();
    expect(cursors).toEqual([]);
  } finally {
    resume();
  }
  return cursors;
}

test('Mostrar más conserva la pulsación de teclado mientras llega una lista actualizada', async ({
  page,
}) => {
  const cursors = await continueDuringRefresh(page, 'more');
  await expect(button(page, 'Presentar')).toBeFocused();
  expect(cursors).toEqual(['nuevo']);
});

test('si otra sesión agota la lista durante la espera, el foco vuelve a la última tarea', async ({
  page,
}) => {
  const cursors = await continueDuringRefresh(page, 'last');
  await expect(button(page, 'Preparar')).toBeFocused();
  await expect(button(page, 'Mostrar más')).toHaveCount(0);
  expect(cursors).toEqual([]);
});

test('si otra sesión vacía la lista durante la espera, el foco vuelve al encabezado', async ({
  page,
}) => {
  const cursors = await continueDuringRefresh(page, 'empty');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(button(page, 'Preparar')).toHaveCount(0);
  expect(cursors).toEqual([]);
});

test('crear, corregir y reintentar desde una ventana baja conserva el foco', async ({ page }) => {
  // Viewport at 200% browser zoom on a 1280 × 720 display.
  await page.setViewportSize({ width: 640, height: 360 });
  await workspace(page);
  let release!: () => void;
  const response = new Promise<void>((resolve) => {
    release = resolve;
  });
  let attempts = 0;
  await page.route('**/api/tasks', async (route) => {
    attempts++;
    await response;
    if (attempts === 1)
      return route.fulfill({ status: 409, json: { detail: 'Vuelve a intentarlo.' } });
    return route.fulfill({ status: 201, json: { id: '2' } });
  });
  const create = page.getByRole('button', { name: /Nueva tarea/ });
  await create.press('Enter');
  const title = page.getByLabel('Título', { exact: true });
  await title.fill('Llamar a contabilidad');
  await page.getByRole('button', { name: /^Vencimiento:/ }).press('Enter');
  await fits(page);
  await page.keyboard.press('Escape');
  const save = button(page, 'Guardar');
  await save.press('Enter');
  await expect(save).toBeDisabled();
  release();
  const feedback = page.getByRole('dialog').getByRole('alert');
  await expect(feedback).toHaveText('Vuelve a intentarlo.');
  await expect(feedback).toBeInViewport({ ratio: 1 });
  await expect(save).toHaveAccessibleDescription('Vuelve a intentarlo.');
  await expect(save).toBeFocused();
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(title).toHaveValue('Llamar a contabilidad');
  await page.keyboard.press('Enter');
  await expect(create).toBeFocused();
  await expect(create).toBeInViewport();
  expect(attempts).toBe(2);
});

test('las subtareas, la papelera y deshacer dejan el foco en una acción disponible', async ({
  page,
}) => {
  await workspace(page);
  await button(page, taskTitle).press('Enter');
  const check = page.getByRole('checkbox', { name: 'Verificar cifras' });
  await check.press('Space');
  await expect(check).toBeChecked();
  await expect(check).toBeFocused();
  await button(page, 'Eliminar Verificar cifras').press('Enter');
  await expect(page.getByLabel('Nueva subtarea')).toBeFocused();
  await button(page, 'Acciones del panel').press('Enter');
  await page.getByRole('menuitem', { name: 'Mover a la papelera' }).press('Enter');
  const undo = button(page, 'Deshacer');
  await expect(undo).toBeFocused();
  await expect(undo).toHaveAccessibleDescription(new RegExp(taskTitle));
  await page.keyboard.press('Enter');
  await expect(button(page, taskTitle)).toBeFocused();
  await button(page, 'Acciones de ' + taskTitle).press('Enter');
  await page.getByRole('menuitem', { name: 'Mover a la papelera' }).press('Enter');
  await button(page, 'Cerrar aviso de ' + taskTitle).press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.getByRole('link', { name: /Papelera/ }).click();
  await expect(button(page, 'Restaurar')).toHaveAccessibleDescription(taskTitle);
  await button(page, 'Restaurar').press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('el menú contextual cambia de submenú y permite deshacer una fecha rápida', async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await page.clock.install({ time: new Date(2028, 1, 28, 12) });
  await workspace(page);
  const item = (name: string) => page.getByRole('menuitem', { name });
  const changes: unknown[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/1/due-date')) changes.push(request.postDataJSON());
  });
  await button(page, taskTitle).click({ button: 'right' });
  for (let visit = 0; visit < 2; visit++) {
    await item('Prioridad').hover();
    await expect(page.getByRole('menuitemradio', { name: 'Normal' })).toBeChecked();
    await item('Cambiar fecha').hover();
    await expect(item('Mañana')).toBeVisible();
    await expect(page.getByRole('menuitemradio')).toHaveCount(0);
  }
  await expect(item('Hoy')).toBeDisabled();
  await item('Mañana').click();
  const undo = button(page, 'Deshacer cambio de fecha');
  await expect(undo).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await undo.press('Enter');
  await expect(button(page, taskTitle)).toBeFocused();
  expect(changes).toEqual([
    { dueDate: '2028-02-29', expectedVersion: 1 },
    { dueDate: '2028-02-28', expectedVersion: 2 },
  ]);
});

test.describe('menú táctil de tareas', () => {
  test.use({ hasTouch: true, viewport: mobile });

  test('muestra fechas y prioridades sin superponer paneles ni recortar acciones', async ({
    page,
  }) => {
    await workspace(page);
    await button(page, 'Acciones de ' + taskTitle).tap();
    const panel = page.getByRole('menu');
    await expect(panel).toHaveCount(1);
    await expect(panel).toBeInViewport({ ratio: 1 });
    const metrics = await panel.evaluate((el) => ({
      overflow: el.scrollHeight - el.clientHeight,
      minHeight: Math.min(
        ...Array.from(el.querySelectorAll('button'), (item) => item.clientHeight),
      ),
    }));
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.minHeight).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('menuitemradio', { name: 'Normal' })).toBeChecked();
    await page.getByRole('menuitem', { name: 'En una semana' }).tap();
    await expect(panel).toHaveCount(0);
    await expect(button(page, 'Deshacer cambio de fecha')).toBeVisible();
    await fits(page);
  });
});

test('el tablero permite cambiar de columna sin arrastrar y reencontrar la tarea', async ({
  page,
}) => {
  await page.setViewportSize(mobile);
  await workspace(page);
  await page.getByRole('link', { name: /Tablero/ }).click();
  const normal = page.getByRole('region', { name: /Normal/ });
  await normal.getByRole('button', { name: 'Acciones de ' + taskTitle }).press('Enter');
  await page.getByRole('menuitemradio', { name: 'Alta' }).press('Enter');
  const high = page.getByRole('region', { name: /Alta/ });
  await expect(high.getByRole('heading', { level: 2 })).toHaveText('Alta (1)');
  await expect(button(page, taskTitle)).toBeFocused();
  expect(await high.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await fits(page);
});

test('el teclado recorre el calendario en una sola parada, permite mover y deshacer', async ({
  page,
}) => {
  await page.setViewportSize(mobile);
  await workspace(page);
  await page.getByRole('link', { name: /Calendario/ }).click();
  const calendar = page.locator('app-task-calendar');
  await expect(calendar.getByRole('group')).toHaveAccessibleDescription(/flechas/);
  const day = calendar.locator('[data-date][tabindex="0"]');
  await expect(day).toHaveCount(1);
  const today = await day.getAttribute('data-date');
  await expect(day).toHaveAccessibleName(/1 tarea$/);
  await day.press('ArrowRight');
  await expect(day).not.toHaveAttribute('data-date', today!);
  await expect(day).toBeFocused();
  await expect(day).toHaveAttribute('aria-pressed', 'false');
  const tomorrow = await day.getAttribute('data-date');
  await page.keyboard.press('Enter');
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('app-loading-state')).toHaveCount(0);
  await expect(day).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(day).toHaveAttribute('data-date', today!);
  await page.keyboard.press('Enter');
  await page.getByLabel('Cambiar fecha de ' + taskTitle).press('Enter');
  await page.keyboard.press('Tab');
  const input = page.getByLabel('Nuevo vencimiento de ' + taskTitle);
  await expect(input).toBeFocused();
  await input.fill(tomorrow!);
  await input.press('Enter');
  const undo = button(page, 'Deshacer cambio de fecha');
  await expect(undo).toBeFocused();
  await fits(page);
  await page.keyboard.press('Enter');
  await expect(button(page, taskTitle)).toBeFocused();
});
