import { ownerAccess, archivedAccess, viewerAccess, editorAccess } from '../testing/capabilities';
import { test, expect } from '@playwright/test';
import { loginDemo, mockWorkspace } from './workspace';

const project = {
  id: 'p',
  name: 'Aprender Angular',
  ownerId: '1',
  ownerName: 'Ana',
  icon: 'folder',
  color: '#112233',
  archived: false,
  role: 'OWNER',
  capabilities: ownerAccess,
  total: 4,
  completed: 1,
};

test('crea, comparte y archiva proyectos sin perder sus tareas', async ({ page }) => {
  await mockWorkspace(page, []);
  let exists = false;
  let invited = false;
  let archived = false;
  await page.route('**/api/invitations', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/projects', (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({ name: project.name, icon: 'book' });
      exists = true;
      return route.fulfill({ status: 201, json: { id: project.id } });
    }
    return route.fulfill({
      json: exists
        ? [{ ...project, archived, capabilities: archived ? archivedAccess : ownerAccess }]
        : [],
    });
  });
  await page.route('**/api/projects/p', (route) => {
    expect(route.request().method()).toBe('PUT');
    archived = route.request().postDataJSON().archived;
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/projects/p/members', (route) =>
    route.fulfill({ json: [{ id: '1', name: 'Ana', role: 'OWNER' }] }),
  );
  await page.route('**/api/projects/p/invitations', (route) => {
    const invitation = { email: 'dos@example.org', role: 'EDITOR' };
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual(invitation);
      invited = true;
      return route.fulfill({ status: 201, json: { id: 'i' } });
    }
    return route.fulfill({
      json: invited ? [{ ...invitation, id: 'i', expiresAt: '2028-01-03T14:00:00Z' }] : [],
    });
  });
  await loginDemo(page);
  await page.getByRole('link', { name: 'Proyectos', exact: true }).click();
  const create = page.getByRole('button', { name: 'Nuevo proyecto', exact: true });
  await create.click();
  const modal = page.getByRole('dialog');
  await modal.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(create).toBeFocused();
  await page.keyboard.press('Enter');
  await modal.getByLabel('Nombre del proyecto').fill(project.name);
  await modal.getByRole('button', { name: 'Libro' }).click();
  await modal.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByText('1 de 4 completadas')).toBeVisible();
  await page.getByRole('button', { name: /Miembros de/ }).click();
  await modal.getByLabel('Correo electrónico').fill('dos@example.org');
  await modal.getByLabel('Permiso de la invitación').selectOption('EDITOR');
  await modal.getByRole('button', { name: 'Invitar', exact: true }).click();
  await expect(modal.getByText('dos@example.org')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: /Archivar Aprender/ }).click();
  await page.getByRole('button', { name: /Archivados/ }).click();
  await expect(page.getByText('1 de 4 completadas')).toBeVisible();
  await expect(page.getByRole('button', { name: /Restaurar Aprender/ })).toBeVisible();
});

test('en móvil acepta una invitación de lectura y muestra historial sin edición', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await mockWorkspace(page, []);
  let accepted = false;
  await page.route('**/api/invitations', (route) =>
    route.fulfill({
      json: accepted
        ? []
        : [
            {
              id: 'i',
              projectId: 'p',
              projectName: project.name,
              ownerName: 'Luis',
              role: 'VIEWER',
              expiresAt: '2028-01-03T14:00:00Z',
            },
          ],
    }),
  );
  await page.route('**/api/invitations/i/accept', (route) => {
    accepted = true;
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/projects', (route) =>
    route.fulfill({
      json: accepted
        ? [
            {
              ...project,
              ownerName: 'Luis',
              ownerId: '2',
              role: 'VIEWER',
              capabilities: viewerAccess,
            },
          ]
        : [],
    }),
  );
  await page.route('**/api/activity?*', (route) => {
    expect(new URL(route.request().url()).searchParams.get('projectId')).toBe('p');
    return route.fulfill({
      json: {
        items: [
          {
            id: 4,
            actorName: 'Luis',
            event: 'TASK_COMPLETED',
            title: 'Validar formularios',
            occurredAt: '2028-01-02T18:00:00Z',
          },
        ],
        hasMore: false,
      },
    });
  });
  await loginDemo(page);
  await page.getByRole('link', { name: 'Proyectos', exact: true }).click();
  await page.getByRole('button', { name: /Aceptar/ }).click();
  await expect(page.getByText('Solo lectura', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Editar Aprender/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Archivar Aprender/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('link', { name: /Historial de Aprender/ }).click();
  await expect(page.getByText('Validar formularios')).toBeVisible();
  await expect(page.getByText(/completó/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('renombra una etiqueta propia y protege el catálogo de los demás', async ({ page }) => {
  await mockWorkspace(page, []);
  let name = 'Estudio';
  await page.route('**/api/tags', (route) =>
    route.fulfill({
      json: [
        { name, id: 'l', ownerId: '1', color: '#00aa11' },
        { name: 'Privada', id: 's', ownerId: '2', color: '#ff2222' },
      ],
    }),
  );
  await page.route('**/api/tags/l', (route) => {
    expect(route.request().method()).toBe('PUT');
    name = route.request().postDataJSON().name;
    return route.fulfill({ status: 204 });
  });
  await loginDemo(page);
  await page.getByRole('link', { name: 'Etiquetas', exact: true }).click();
  await expect(page.getByRole('button', { name: /Editar Privada/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Editar Estudio' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Nombre de la etiqueta').fill('Curso de Angular');
  await modal.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('button', { name: 'Editar Curso de Angular' })).toBeVisible();
});

test('en móvil cambia permisos, retira accesos y cancela invitaciones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockWorkspace(page, []);
  let role = 'VIEWER';
  let member = true;
  let invitation = true;
  await page.route('**/api/invitations', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/projects', (route) => route.fulfill({ json: [project] }));
  await page.route('**/api/projects/p/members', (route) =>
    route.fulfill({
      json: [
        { id: '1', name: 'Ana', role: 'OWNER' },
        ...(member
          ? [{ id: '2', name: 'Laura', role, capabilities: { manage: true, leave: false } }]
          : []),
      ],
    }),
  );
  await page.route('**/api/projects/p/members/2', (route) => {
    if (route.request().method() === 'DELETE') member = false;
    else {
      expect(route.request().method()).toBe('PUT');
      role = route.request().postDataJSON().role;
    }
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/projects/p/invitations', (route) =>
    route.fulfill({
      json: invitation
        ? [
            {
              id: 'i',
              email: 'invitada@example.org',
              role: 'VIEWER',
              expiresAt: '2028-01-03T14:00:00Z',
            },
          ]
        : [],
    }),
  );
  await page.route('**/api/invitations/i', (route) => {
    expect(route.request().method()).toBe('DELETE');
    invitation = false;
    return route.fulfill({ status: 204 });
  });
  await loginDemo(page);
  await page.getByRole('link', { name: 'Proyectos', exact: true }).click();
  // El cambio de ruta reemplaza la navegación de la vista anterior.
  const members = page.getByRole('button', { name: /Miembros de/ });
  await expect(members).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Principal' });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 568 });
    const sizes = await nav.evaluate((el) => ({
      available: el.clientWidth,
      content: el.scrollWidth,
      targets: Array.from(el.querySelectorAll('.icon'), (icon) => [
        icon.clientWidth,
        icon.clientHeight,
      ]),
    }));
    expect(sizes.content).toBeLessThanOrEqual(sizes.available);
    expect(sizes.targets.length).toBeGreaterThan(0);
    for (const [w, h] of sizes.targets) {
      expect(w).toBeGreaterThanOrEqual(44);
      expect(h).toBeGreaterThanOrEqual(44);
    }
  }
  await members.click();
  const modal = page.getByRole('dialog');
  await modal.getByRole('button', { name: 'Permitir editar a Laura' }).click();
  await expect(modal.getByRole('button', { name: 'Dejar en solo lectura a Laura' })).toBeVisible();
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  page.once('dialog', (dialog) => dialog.accept());
  await modal.getByRole('button', { name: 'Retirar acceso a Laura' }).click();
  await modal.getByRole('button', { name: 'Cancelar invitación a invitada@example.org' }).click();
  await expect(modal.getByText(/Ana \(tú\)/)).toBeVisible();
  await expect(modal.getByText('invitada@example.org')).toHaveCount(0);
  await expect(modal.getByText('Laura')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(members).toBeFocused();
});

test('retirar el acceso durante una edición oculta los datos compartidos y conserva las tareas propias', async ({
  page,
}) => {
  const title = 'Documento del equipo';
  const mine = 'Mi tarea personal';
  let canRead = true;
  await mockWorkspace(page, []);
  const shared = {
    ...project,
    role: 'EDITOR',
    capabilities: editorAccess,
    ownerId: '2',
    ownerName: 'Laura',
  };
  await page.route('**/api/projects', (route) => route.fulfill({ json: canRead ? [shared] : [] }));
  const plan = { category: null, tags: [], dueDate: null, priority: 'NORMAL', recurrence: null };
  const personal = {
    ...plan,
    id: '1',
    title: mine,
    status: 'PENDING',
    description: null,
    version: 1,
  };
  const task = { ...personal, id: '2', title, editable: true, projectId: shared.id };
  await page.route('**/api/tasks/page?*', (route) =>
    route.fulfill({
      json: { items: canRead ? [personal, task] : [personal], hasMore: false },
    }),
  );
  await page.route('**/api/tasks/2/plan', (route) =>
    route.fulfill({
      json: { plan: { ...plan, projectId: shared.id }, subtasks: [] },
    }),
  );
  await page.route('**/api/tasks/2', (route) => {
    expect(route.request().method()).toBe('PUT');
    canRead = false;
    return route.fulfill({ status: 404, json: { detail: 'La tarea ya no está disponible.' } });
  });
  await loginDemo(page);
  await page.getByRole('button', { name: 'Acciones de ' + title }).click();
  await page.getByRole('menuitem', { name: 'Editar tarea' }).click();
  await page.getByLabel('Título', { exact: true }).fill('Revisión compartida');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('La tarea ya no está disponible.')).toBeVisible();
  await expect(page.locator('aside')).toHaveCount(0);
  await expect(page.getByRole('button', { name: mine, exact: true })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Filtrar por proyecto' })).toHaveCount(0);
});
