import { expect, test } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  test('contraste del formulario y sus controles en tema ' + theme, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('tf-theme', value), theme);
    await page.goto('/registro');
    const email = page.getByRole('textbox', { name: 'Correo electrónico' });
    await email.focus();
    // axe cannot infer the backing color of a radial gradient. Check both stops,
    // compositing the translucent field and its placeholder as the browser does.
    const ratios = await email.evaluate((input) => {
      const style = getComputedStyle(input);
      const placeholder = getComputedStyle(input, '::placeholder');
      const auth = getComputedStyle(input.closest('app-auth-page')!);
      const gradient = Array.from(
        auth.backgroundImage.matchAll(/rgba?\([^)]+\)/g),
        ([color]) => color,
      );
      if (auth.backgroundImage !== 'none' && !gradient.length) {
        throw new Error('Revisa los extremos del fondo de acceso');
      }
      if (placeholder.opacity !== '1') throw new Error('Mide también la opacidad del ejemplo');
      gradient.push('transparent');
      const context = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
      const token = (name: string) => style.getPropertyValue('--color-' + name);
      const luminance = (colors: string[]) => {
        for (const color of colors) {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
        }
        const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, (value) => {
          const c = value / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        if (r === undefined || g === undefined || b === undefined) {
          throw new Error('No se pudieron leer los canales de color del píxel');
        }
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = (bg: string[], fg: string) => {
        const a = luminance(bg),
          b = luminance([...bg, fg]);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      return gradient.map((stop) => {
        const surface = [token('ink'), stop];
        const field = [...surface, style.backgroundColor];
        return {
          text: contrast(surface, token('paper')),
          hint: contrast(surface, token('muted')),
          link: contrast(surface, token('mint')),
          error: contrast(surface, token('danger')),
          button: contrast([token('mint')], token('ink')),
          value: contrast(field, style.color),
          example: contrast(field, placeholder.color),
          border: contrast(surface, style.borderTopColor),
        };
      });
    });
    for (const stop of ratios) {
      for (const [label, ratio] of Object.entries(stop)) {
        expect
          .soft(ratio, theme + ' · ' + label)
          .toBeGreaterThanOrEqual(label === 'border' ? 3 : 4.5);
      }
    }
  });
}
