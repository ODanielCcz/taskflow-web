import { ownerAccess, archivedAccess } from '../testing/capabilities';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { loginDemo, mockWorkspace } from './workspace';

test.use({ viewport: { width: 320, height: 568 } });

const project = {
  id: 'p',
  name: 'Viaje',
  ownerId: '1',
  ownerName: 'Ana',
  icon: 'folder',
  color: '#7DE2B2',
  archived: false,
  role: 'OWNER',
  capabilities: ownerAccess,
  total: 7,
  completed: 2,
};

async function open(page: Page, name: string) {
  await loginDemo(page);
  await page.getByRole('link', { name, exact: true }).press('Enter');
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function fits(area: Locator) {
  expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
}

for (const [section, resource, retry, anchor] of [
  ['Proyectos', 'projects', 'Reintentar proyectos', 'Actualizar proyectos e invitaciones'],
  ['Proyectos', 'invitations', 'Reintentar invitaciones', 'Actualizar proyectos e invitaciones'],
  ['Etiquetas', 'tags', 'Reintentar', 'Nueva etiqueta'],
] as const) {
  test(`${section} conserva el foco al pulsar «${retry}»`, async ({ page }) => {
    await mockWorkspace(page, []);
    await page.route('**/api/invitations', (r) => r.fulfill({ json: [] }));
    let unavailable = true;
    await page.route('**/api/' + resource, (r) =>
      unavailable ? r.fulfill({ status: 503, json: {} }) : r.fulfill({ json: [] }),
    );
    await open(page, section);
    const button = page.getByRole('button', { name: retry, exact: true });
    await expect(button).toBeVisible();
    unavailable = false;
    await button.press('Enter');
    await expect(button).toHaveCount(0);
    await expect(page.getByRole('button', { name: anchor })).toBeFocused();
  });
}

test('el editor ofrece una parada por grupo y deja recorrer y elegir con teclado', async ({
  page,
}) => {
  await mockWorkspace(page, []);
  await page.route('**/api/invitations', (r) => r.fulfill({ json: [] }));
  await open(page, 'Proyectos');
  const trigger = page.getByRole('button', { name: 'Nuevo proyecto', exact: true });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Nombre del proyecto')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Carpeta' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const book = dialog.getByRole('button', { name: 'Libro' });
  await expect(book).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('button', { name: 'Estrella' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(book).toBeFocused();
  await page.keyboard.press('Space');
  await expect(book).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Menta' })).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Amarillo' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Tab');
  await expect(dialog.getByLabel('Color personalizado')).toBeFocused();
  await fits(dialog);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('el cambio de nombre de una etiqueta conserva el foco tras reconstruir el catálogo', async ({
  page,
}) => {
  await mockWorkspace(page, []);
  let name = 'Diseño';
  await page.route('**/api/tags', (r) =>
    r.fulfill({ json: [{ id: 'l', ownerId: '1', name, color: '#223344' }] }),
  );
  await page.route('**/api/tags/l', (r) => {
    name = r.request().postDataJSON().name;
    return r.fulfill({ status: 204 });
  });
  await open(page, 'Etiquetas');
  await page.getByRole('button', { name: 'Editar Diseño' }).press('Enter');
  const field = page.getByLabel('Nombre de la etiqueta');
  await expect(field).toHaveAccessibleDescription(/sin comas/i);
  const longName = 'Ñ'.repeat(40);
  await field.fill(longName);
  await field.press('Enter');
  await expect(page.getByRole('button', { name: 'Editar ' + longName })).toBeFocused();
  await fits(page.getByRole('main'));
});

test('un nombre duplicado mantiene el borrador y dirige el foco a la corrección', async ({
  page,
}) => {
  await mockWorkspace(page, []);
  await page.route('**/api/tags', (r) =>
    r.request().method() === 'POST'
      ? r.fulfill({ status: 409, json: { detail: 'Esa etiqueta ya existe.' } })
      : r.fulfill({ json: [] }),
  );
  await open(page, 'Etiquetas');
  await page.getByRole('button', { name: 'Nueva etiqueta' }).press('Enter');
  const dialog = page.getByRole('dialog');
  const field = dialog.getByLabel('Nombre de la etiqueta');
  await field.fill('Diseño');
  await dialog.getByRole('button', { name: 'Crear etiqueta' }).press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Esa etiqueta ya existe.');
  await expect(field).toHaveValue('Diseño');
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(/ya existe/);
});

test('archivar conserva una referencia de teclado y la tarjeta describe el permiso visible', async ({
  page,
}) => {
  await mockWorkspace(page, []);
  const name = 'X'.repeat(80);
  let archived = false;
  await page.route('**/api/projects', (r) =>
    r.fulfill({
      json: [{ ...project, name, archived, capabilities: archived ? archivedAccess : ownerAccess }],
    }),
  );
  await page.route('**/api/projects/p', (r) => {
    archived = r.request().postDataJSON().archived;
    return r.fulfill({ status: 204 });
  });
  await page.route('**/api/invitations', (r) => r.fulfill({ json: [] }));
  await open(page, 'Proyectos');
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  await expect(page.getByRole('link', { name: /Ver tareas de/ })).toHaveAccessibleName(
    /Propietario/,
  );
  await fits(page.getByRole('main'));
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Archivar ' + name }).press('Enter');
  await expect(page.getByRole('button', { name: /Activos 0/ })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Restaurar ' + name }).press('Enter');
  await expect(page.getByRole('button', { name: /Archivados 0/ })).toBeFocused();
});

test('el diálogo anuncia permisos y conserva el punto de lectura al cambiar o retirar un acceso', async ({
  page,
}) => {
  await mockWorkspace(page, []);
  const name = 'P'.repeat(80);
  let role = 'VIEWER';
  let retry = true;
  await page.route('**/api/projects', (r) => r.fulfill({ json: [{ ...project, name }] }));
  await page.route('**/api/invitations', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/projects/p/invitations', (r) =>
    r.fulfill({
      json: [
        {
          id: 'i',
          email: 'x'.repeat(64) + '@example.org',
          role: 'VIEWER',
          expiresAt: '2030-01-01T10:00:00Z',
        },
      ],
    }),
  );
  await page.route('**/api/projects/p/members', (r) =>
    r.fulfill({
      json: [
        { id: '1', name: 'Ana', role: 'OWNER' },
        ...(role
          ? [{ id: '2', name: 'Laura', role, capabilities: { manage: true, leave: false } }]
          : []),
      ],
    }),
  );
  await page.route('**/api/projects/p/members/2', (r) => {
    if (retry) {
      retry = false;
      return r.fulfill({ status: 409, json: { detail: 'No se cambió el permiso.' } });
    }
    role = r.request().method() === 'DELETE' ? '' : r.request().postDataJSON().role;
    return r.fulfill({ status: 204 });
  });
  await open(page, 'Proyectos');
  const trigger = page.getByRole('button', { name: /Miembros de/ });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog');
  const grant = dialog.getByRole('button', { name: 'Permitir editar a Laura' });
  await grant.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('No se cambió el permiso.');
  await expect(grant).toBeFocused();
  await expect(dialog.getByRole('status')).toBeEmpty();
  await page.keyboard.press('Enter');
  const change = dialog.getByRole('button', { name: 'Dejar en solo lectura a Laura' });
  await expect(change).toBeFocused();
  await expect(change).toBeInViewport();
  await expect(dialog.getByRole('status')).toContainText('Permisos actualizados');
  await fits(dialog);
  page.once('dialog', (dialog) => dialog.accept());
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('heading', { name: 'Personas con acceso' })).toBeFocused();
  await expect(dialog.getByRole('status')).toContainText('Acceso retirado');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('el historial continúa en el primer cambio añadido, incluso si ya no hay más páginas', async ({
  page,
}) => {
  await mockWorkspace(page, []);
  await page.route('**/api/activity?*', (r) => {
    const next = new URL(r.request().url()).searchParams.get('page') === '1';
    return r.fulfill({
      json: {
        items: [
          {
            id: next ? 2 : 1,
            actorName: 'Ana',
            title: next ? 'Segunda entrada' : 'L'.repeat(150),
            taskId: 't',
            event: 'TASK_CREATED',
            occurredAt: '2030-01-15T12:00:00Z',
          },
        ],
        hasMore: !next,
      },
    });
  });
  await open(page, 'Historial');
  await page.getByRole('button', { name: 'Mostrar más' }).press('Enter');
  const added = page.getByRole('listitem').filter({ hasText: 'Segunda entrada' });
  await expect(added).toBeFocused();
  await expect(added).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(added.getByRole('link')).toBeFocused();
  await fits(page.getByRole('main'));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Ver toda la actividad' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('combobox', { name: 'Filtrar historial por proyecto' }),
  ).toBeFocused();
});

test('la bandeja conserva el foco al quitar avisos y anuncia la lista vacía en el diálogo', async ({
  page,
}) => {
  await mockWorkspace(page, ['Llamar']);
  const item = { taskId: '1', due: true, remindAt: '2025-01-01T08:00:00Z', emailStatus: null };
  const reminders = [
    { ...item, id: 'r', title: 'Z'.repeat(150) },
    { ...item, id: 's', taskId: '2', title: 'Informe' },
  ];
  await page.route('**/api/tasks/reminders', (r) => r.fulfill({ json: reminders }));
  await page.route('**/api/tasks/reminders/*', (r) => {
    expect(r.request().method()).toBe('DELETE');
    reminders.shift();
    return r.fulfill({ status: 204 });
  });
  await loginDemo(page);
  const trigger = page.getByRole('button', { name: /Recordatorios/ });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Descartar aviso de Z/ }).press('Enter');
  const last = dialog.getByRole('button', { name: /Descartar aviso de Informe/ });
  await expect(last).toBeFocused();
  await fits(dialog);
  await page.keyboard.press('Space');
  await expect(dialog.getByRole('status')).toContainText('Abre una tarea pendiente');
  await expect(dialog.getByRole('button', { name: 'Cerrar diálogo' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.getByRole('button', { name: 'Llamar', exact: true }).press('Enter');
  const when = page.getByLabel('Fecha y hora del aviso');
  await expect(when).toHaveAccessibleDescription(/Solo tú/);
  await page.route('**/api/tasks/1/reminder', (r) => {
    reminders.push({
      ...item,
      id: 'new',
      title: 'Llamar',
      due: false,
      remindAt: '2030-01-15T14:00:00Z',
    });
    return r.fulfill({ status: 204 });
  });
  await when.fill('2030-01-15T14:00');
  await page.getByRole('button', { name: 'Programar aviso' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Reprogramar' })).toBeFocused();
  await page.getByRole('button', { name: 'Cancelar aviso' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Programar aviso' })).toBeFocused();
});
