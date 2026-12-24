import { randomUUID } from 'node:crypto';
import { expect, test as base, type Page } from '@playwright/test';

interface LiveAccount {
  signIn(page: Page): Promise<void>;
  headers: { Authorization: string };
}

// Each test owns the only account it is allowed to delete.
export const test = base.extend<{ account: LiveAccount }>({
  account: async ({ request }, use) => {
    const credentials = { email: 'qa-' + randomUUID() + '@example.org', password: randomUUID() };
    const registration = await request.post('/api/auth/register', {
      data: { ...credentials, name: 'Prueba de TaskFlow' },
    });
    expect(registration.status()).toBe(201);
    const login = async () => {
      const response = await request.post('/api/auth/login', { data: credentials });
      expect(response.status()).toBe(200);
      return { Authorization: 'Bearer ' + (await response.json()).accessToken };
    };
    const headers = await login();
    try {
      await use({
        headers,
        async signIn(page) {
          await page.goto('/login');
          await page.getByLabel('Correo electrónico').fill(credentials.email);
          await page.locator('#clave').fill(credentials.password);
          await page.getByRole('button', { name: 'Entrar', exact: true }).click();
          await expect(page.getByRole('button', { name: 'Menú de cuenta' })).toBeVisible();
        },
      });
    } finally {
      const remove = (auth: typeof headers) =>
        request.delete('/api/users/me', {
          headers: auth,
          data: { currentPassword: credentials.password },
        });
      let result = await remove(headers);
      if (result.status() === 401) result = await remove(await login());
      expect(result.status()).toBe(204);
    }
  },
});
