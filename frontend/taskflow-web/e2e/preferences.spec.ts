import { expect, test } from '@playwright/test';
import { loginDemo, mockWorkspace } from './workspace';

test.use({ timezoneId: 'UTC', colorScheme: 'dark' });

test('aplica la zona y el tema de la cuenta y recuerda los cambios al volver a entrar', async ({
  page,
}) => {
  const instant = '2028-03-01T02:30:00Z';
  await page.clock.setFixedTime(new Date(instant));
  await mockWorkspace(page, []);
  let saved = {
    timeZone: 'America/Mexico_City',
    firstDayOfWeek: 0,
    initialView: 'calendario',
    theme: 'system',
    inAppNotifications: true,
    emailNotifications: false,
  };
  let writes = 0;
  await page.route('**/api/auth/refresh', (route) =>
    route.fulfill({ json: { accessToken: 'test' } }),
  );
  await page.route('**/api/users/me/preferences', (route) => {
    if (route.request().method() === 'PUT') {
      if (!writes++) return route.fulfill({ status: 503 });
      saved = route.request().postDataJSON();
    }
    return route.fulfill({ json: saved });
  });
  await page.route('**/api/users/me/settings', (route) =>
    route.fulfill({ json: { email: 'ana@example.org', role: 'USER', verified: true } }),
  );
  await page.route('**/api/users/me/sessions', (route) =>
    route.fulfill({ json: [{ id: 'a', expiresAt: instant }] }),
  );
  await loginDemo(page);
  await expect(page).toHaveURL(/\/calendario$/);
  await expect(page.locator('app-task-calendar [aria-current=date]')).toHaveText('29');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveClass(/light/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).not.toHaveClass(/light/);
  await page.getByRole('link', { name: 'Cuenta', exact: true }).click();
  await expect(page.getByText(/Expira 29\/02\/2028 20:30/)).toBeVisible();
  await page.getByText('Preferencias', { exact: true }).click();
  const field = (name: string) => page.getByRole('combobox', { name });
  await expect(field('Primer día de la semana').locator('option:checked')).toHaveText('Domingo');
  await field('Zona horaria').selectOption({ label: 'Pacific/Kiritimati' });
  await field('Primer día de la semana').selectOption({ label: 'Lunes' });
  await field('Vista inicial').selectOption({ label: 'Tablero' });
  await field('Tema').selectOption({ label: 'Claro' });
  await page.getByLabel('Por correo electrónico').check();
  const submit = page.getByRole('button', { name: 'Guardar preferencias' });
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText(/No se pudieron guardar las preferencias/);
  await submit.click();
  await expect(page.getByText('Preferencias guardadas')).toBeVisible();
  await expect(page.getByText(/Expira 01\/03\/2028 16:30/)).toBeVisible();
  expect(saved).toEqual({
    timeZone: 'Pacific/Kiritimati',
    firstDayOfWeek: 1,
    initialView: 'tablero',
    theme: 'light',
    inAppNotifications: true,
    emailNotifications: true,
  });
  await page.goto('/inicio');
  await expect(page).toHaveURL(/\/tablero$/);
  await expect(page.locator('html')).toHaveClass(/light/);
});
