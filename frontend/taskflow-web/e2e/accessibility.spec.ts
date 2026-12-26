import { ownerAccess } from '../testing/capabilities';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { deskDefaults, loginDemo, mockWorkspace } from './workspace';

// Scan the rendered page including overlays. Keep account data and HTML out of CI messages.
async function checkScreen(page: Page, view: string) {
  await page.evaluate(() => document.fonts.ready);
  const { violations } = await new AxeBuilder({ page }).analyze();
  const failures = violations.map(({ id, nodes }) => ({ id, targets: nodes.map((n) => n.target) }));
  expect.soft(failures, view).toEqual([]);
  const overflow = await page.evaluate(() => {
    const containers = document.querySelectorAll(
      'html, main, .desk > .content, aside, dialog[open], nav, .bar, .action-menu',
    );
    return Array.from(containers)
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.tagName);
  });
  expect.soft(overflow, 'Desbordamiento horizontal en ' + view).toEqual([]);
}

for (const { theme, width, height } of [
  { theme: 'light', width: 320, height: 568 },
  { theme: 'dark', width: 390, height: 844 },
  { theme: 'light', width: 1024, height: 820 },
  { theme: 'dark', width: 1280, height: 820 },
] as const) {
  test.describe('Accesibilidad · ' + theme + ' · ' + width, () => {
    test.use({
      viewport: { width, height },
      colorScheme: theme,
      hasTouch: width <= 390,
      locale: 'es-MX',
      reducedMotion: 'reduce',
    });

    test.beforeEach(async ({ page }) => {
      // Before login TaskFlow uses the device preference stored by the theme button.
      await page.addInitScript((value) => localStorage.setItem('tf-theme', value), theme);
    });

    async function workspace(page: Page) {
      await mockWorkspace(page, [
        'Ensayar el teclado',
        'Revisar el texto de la versión para dispositivos móviles',
        'A'.repeat(136),
      ]);
      await page.routeWebSocket('**/api/live', (ws) => ws.onMessage(() => ws.send('ready')));
      const project = {
        id: 'p',
        name: 'Aprender Angular',
        ownerId: '1',
        ownerName: 'Ana',
        color: '#00694f',
        icon: 'book',
        role: 'OWNER',
        capabilities: ownerAccess,
        archived: false,
        total: 3,
        completed: 0,
      };
      const responses = {
        'users/me/preferences': { ...deskDefaults('/api/users/me/preferences'), theme },
        'users/me/settings': { email: 'ana@example.org', role: 'USER', verified: true },
        'users/me/sessions': [{ id: 'a', expiresAt: '2028-03-15T17:00:00Z' }],
        invitations: [],
        projects: [project],
        'projects/p/invitations': [],
        'projects/p/members': [{ id: '1', role: 'OWNER', name: 'Ana' }],
        'activity*': { items: [], hasMore: false },
        'tasks/stats*': {
          total: 3,
          completed: 1,
          pending: 2,
          overdue: 0,
          priorities: { NORMAL: 3, HIGH: 0, LOW: 0 },
        },
      };
      for (const [path, json] of Object.entries(responses)) {
        await page.route('**/api/' + path, (r) => r.fulfill({ json }));
      }
      await loginDemo(page);
      await expect(
        page.getByRole('button', { name: 'Ensayar el teclado', exact: true }),
      ).toBeVisible();
      expect(await page.locator('html').evaluate((el) => el.classList.contains('light'))).toBe(
        theme === 'light',
      );
    }

    test('los formularios de acceso y las muestras de diseño tienen estructura y nombres accesibles', async ({
      page,
    }) => {
      for (const path of [
        'login',
        'registro',
        'recuperar',
        'restablecer',
        'verificar',
        'diseno',
        'diseno/hoy',
      ]) {
        await page.goto('/' + path);
        const title = page.getByRole('heading', { level: 1 });
        await expect(title).toBeVisible();
        if (path === 'diseno/hoy') await expect(page).toHaveTitle(/Muestra de tareas/);
        else expect(await page.title()).toContain(await title.innerText());
        expect(await page.locator('html').evaluate((el) => el.classList.contains('light'))).toBe(
          theme === 'light',
        );
        await checkScreen(page, path);
      }
    });

    test('el menú, la paleta y la edición funcionan en vista estrecha y amplia', async ({
      page,
    }) => {
      await workspace(page);
      await checkScreen(page, 'Hoy');
      await page.getByRole('button', { name: 'Expandir menú' }).click();
      await expect(page.getByRole('link', { name: /Hoy 3 tareas/ })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await checkScreen(page, 'Navegación');
      await page.getByRole('button', { name: 'Contraer menú' }).click();
      await page.getByRole('button', { name: 'Menú de cuenta de Ana' }).press('Enter');
      await expect(page.getByRole('menuitem', { name: 'Mi cuenta' })).toBeVisible();
      await checkScreen(page, 'Perfil');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Acciones de Ensayar el teclado' }).press('Enter');
      if (width > 390) {
        await page.getByRole('menuitem', { name: 'Prioridad' }).press('ArrowRight');
      }
      await expect(page.getByRole('menuitemradio', { name: 'Normal' })).toBeChecked();
      await checkScreen(page, 'Prioridades de la tarea');
      if (width > 390) await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+k');
      const search = page.getByRole('combobox', { name: 'Buscar comandos' });
      await expect(search).toBeFocused();
      await checkScreen(page, 'Paleta');
      await search.fill('zzsinresultados');
      await expect(page.getByRole('dialog').getByRole('status')).toContainText('Sin coincidencias');
      await checkScreen(page, 'Paleta sin resultados');
      await search.press('Escape');
      const create = page.getByRole('button', { name: /Nueva tarea/ }).first();
      await create.click();
      await expect(page.getByLabel('Título', { exact: true })).toBeFocused();
      await checkScreen(page, 'Nueva tarea');
      const trigger = page.getByRole('button', { name: /^Vencimiento:/ });
      await trigger.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Elegir vencimiento' })).toBeVisible();
      await checkScreen(page, 'Selector de fecha');
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await page.getByRole('button', { name: 'Cerrar panel' }).click();
      await expect(create).toBeFocused();
      await page.getByRole('button', { name: 'Ensayar el teclado', exact: true }).press('Enter');
      await expect(page.locator('app-detail')).toBeVisible();
      await checkScreen(page, 'Detalle');
    });

    test('los destinos de navegación conservan nombre, título y jerarquía de encabezados', async ({
      page,
    }) => {
      await workspace(page);
      const nav = page.getByRole('navigation', { name: 'Principal' });
      for (const name of [
        'Tablero',
        'Calendario',
        'Estadísticas',
        'Mis tareas',
        'Completadas',
        'Papelera',
        'Próximas',
        'Proyectos',
        'Etiquetas',
        'Historial',
        'Cuenta',
      ]) {
        const link = nav.getByRole('link', { name, exact: true });
        await link.press('Enter');
        await expect(link).toHaveAttribute('aria-current', 'page');
        await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
        await expect(page.locator('app-loading-state')).toHaveCount(0);
        await checkScreen(page, name);
        if (name === 'Proyectos') {
          const members = page.getByRole('button', { name: 'Miembros de Aprender Angular' });
          await members.press('Enter');
          await expect(page.getByRole('dialog').getByText(/Ana \(tú\)/)).toBeVisible();
          await checkScreen(page, 'Miembros');
          await page.keyboard.press('Escape');
          await expect(members).toBeFocused();
        }
      }
    });
  });
}
