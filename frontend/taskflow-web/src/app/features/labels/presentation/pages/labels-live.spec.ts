import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LiveUpdates, type LiveEvent } from '@core/live';
import { Session } from '@core/session';
import { LabelsPage } from './labels-page';

it('actualiza las etiquetas de la cuenta al editarla en otra sesión sin retirar el foco', async () => {
  let notify: (event: LiveEvent) => void = () => undefined;
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: LiveUpdates, useValue: { watch: (fn: typeof notify) => (notify = fn) } },
      { provide: Session, useValue: { owner: 'one', profile: () => ({ id: 'u' }) } },
    ],
  });
  const fixture = TestBed.createComponent(LabelsPage);
  const http = TestBed.inject(HttpTestingController);
  const host: HTMLElement = fixture.nativeElement;
  const label = { id: 'tag', name: 'Curso', color: '#123456', ownerId: 'u' };
  fixture.detectChanges();
  http.expectOne('/api/tags').flush([label]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fixture.whenStable();
  fixture.detectChanges();
  const button = host.querySelector<HTMLButtonElement>('[aria-label="Editar Curso"]')!;
  button.focus();
  notify('projects');
  fixture.detectChanges();
  expect(document.activeElement).toBe(button);
  http.expectOne('/api/tags').flush([{ ...label, name: 'Angular' }]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fixture.whenStable();
  fixture.detectChanges();
  expect(host.textContent).toContain('#Angular');
  expect(document.activeElement).toBe(button);
  http.verify();
});
