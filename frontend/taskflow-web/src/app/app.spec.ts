import { provideHttpClient } from '@angular/common/http';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TodayPage } from '@features/design/presentation/pages/today-page';

import { routes } from './app.routes';
import { App } from './app';

async function open(path = '/diseno/hoy') {
  TestBed.configureTestingModule({
    imports: [App],
    providers: [provideHttpClient(), provideRouter(routes, withComponentInputBinding())],
  });

  const fixture = TestBed.createComponent(App);

  fixture.detectChanges();

  await TestBed.inject(Router).navigateByUrl(path);

  await fixture.whenStable();

  return {
    root: fixture.nativeElement as HTMLElement,
    fixture,
  };
}

describe('TaskFlow', () => {
  it('abre Hoy en la galería', async () => {
    const { root, fixture } = await open();
    expect(fixture.debugElement.query(By.directive(TodayPage))).not.toBeNull();

    expect(root.querySelector('h1')?.textContent?.trim()).toBe('Hoy');

    expect(root.querySelectorAll('li').length).toBe(3);
  });

  it('redirige rutas desconocidas', async () => {
    await open('/otra');

    expect(TestBed.inject(Router).url).toBe('/login');
  });

  it('actualiza el recuento en ambos sentidos', async () => {
    const { root, fixture } = await open();

    const box = root.querySelector('input')!;

    const count = () => root.querySelector('p')?.textContent;

    expect(count()).toContain('1 de 3');

    box.click();

    await fixture.whenStable();

    expect(count()).toContain('2 de 3');

    box.click();

    await fixture.whenStable();

    expect(count()).toContain('1 de 3');
  });
});
it('conserva la contraseña al cambiar su visibilidad', async () => {
  const { root, fixture } = await open('/diseno');
  const input = root.querySelector('input[type="password"]') as HTMLInputElement;
  expect(input).not.toBeNull();
  input.value = 'prueba';
  input.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  const toggle = root.querySelector('button[aria-label="Mostrar contraseña"]') as HTMLButtonElement;
  toggle.click();
  await fixture.whenStable();
  expect(input.type).toBe('text');
  expect(input.value).toBe('prueba');
  expect(toggle.getAttribute('aria-label')).toBe('Ocultar contraseña');
});
