import { ownerAccess } from '../../../../../../testing/capabilities';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LiveEvent, LiveUpdates } from '@core/live';
import { Session } from '@core/session';
import { ProjectMembers } from '@features/collaboration/presentation/organisms/project-members';
import { ModalDialog } from '@shared/ui/molecules/modal-dialog';
import { ProjectsPage } from './projects-page';

// jsdom no implementa showModal. Conservamos el formulario y sus controles reales.
@Component({ selector: 'app-modal-dialog', template: '<h2>{{ title() }}</h2><ng-content />' })
class DialogContent {
  readonly title = input('');
  readonly busy = input(false);
}

const project = {
  id: 'p',
  name: 'Viaje',
  color: '#123456',
  icon: 'book',
  archived: false,
  ownerId: 'u',
  role: 'OWNER',
  capabilities: ownerAccess,
  total: 1,
  completed: 0,
};
const owner = { id: 'u', name: 'Ana', role: 'OWNER' };
const expiresAt = '2028-03-12T18:00:00Z';

async function setup() {
  let notify: (event: LiveEvent) => void = () => undefined;
  let busy = () => false;
  const live = {
    watch(listener: typeof notify, blocked: typeof busy) {
      notify = listener;
      busy = blocked;
    },
  };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: LiveUpdates, useValue: live },
      { provide: Session, useValue: { owner: 'one', profile: () => owner } },
    ],
  }).overrideComponent(ProjectMembers, {
    remove: { imports: [ModalDialog] },
    add: { imports: [DialogContent] },
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(ProjectsPage);
  const host: HTMLElement = fixture.nativeElement;
  async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
  }
  fixture.detectChanges();
  http.expectOne('/api/projects').flush([project]);
  http.expectOne('/api/invitations').flush([]);
  await settle();
  return { http, host, notify, busy, settle };
}

afterEach(() => TestBed.inject(HttpTestingController).verify());

it('actualiza miembros y ambas bandejas sin desmontar el formulario y cierra el equipo revocado', async () => {
  const { host, http, notify, settle } = await setup();
  host.querySelector<HTMLButtonElement>('[aria-label="Miembros de Viaje"]')!.click();
  http.expectOne('/api/projects/p/members').flush([owner]);
  http.expectOne('/api/projects/p/invitations').flush([]);
  await settle();
  const email = host.querySelector<HTMLInputElement>('input[type="email"]')!;
  email.value = 'en-curso@example.org';
  email.focus();
  notify('projects');
  http.expectOne('/api/projects').flush([{ ...project, name: 'Ruta' }]);
  http.expectOne('/api/invitations').flush([
    {
      id: 'i',
      projectId: 'q',
      projectName: 'Otro equipo',
      ownerName: 'Sol',
      role: 'EDITOR',
      expiresAt,
    },
  ]);
  await settle();
  expect(document.activeElement).toBe(email);
  http
    .expectOne('/api/projects/p/members')
    .flush([owner, { id: 'v', name: 'Luz', role: 'VIEWER' }]);
  http
    .expectOne('/api/projects/p/invitations')
    .flush([{ id: 's', email: 'nueva@example.org', role: 'EDITOR', expiresAt }]);
  await settle();
  expect(document.activeElement).toBe(email);
  expect(email.value).toBe('en-curso@example.org');
  expect(host.textContent).toContain('Miembros de Ruta');
  expect(host.textContent).toContain('Otro equipo');
  expect(host.textContent).toContain('Luz');
  expect(host.textContent).toContain('nueva@example.org');
  notify('access');
  http.expectOne('/api/projects').flush([]);
  http.expectOne('/api/invitations').flush([]);
  await settle();
  expect(host.querySelector('app-project-members')).toBeNull();
  expect(host.textContent).not.toContain('Otro equipo');
});

it('un cambio de tareas actualiza los contadores y conserva el botón con foco', async () => {
  const { host, http, notify, busy, settle } = await setup();
  const button = host.querySelector<HTMLButtonElement>('[aria-label="Miembros de Viaje"]')!;
  button.focus();
  expect(busy()).toBe(false);
  notify('tasks');
  expect(busy()).toBe(true);
  await settle();
  expect(document.activeElement).toBe(button);
  http.expectOne('/api/projects').flush([{ ...project, completed: 1 }]);
  await settle();
  expect(host.textContent).toContain('1 de 1 completadas');
  expect(document.activeElement).toBe(button);
  expect(busy()).toBe(false);
});

it('un fallo temporal de miembros conserva el correo, una denegación del catálogo cierra el diálogo', async () => {
  const { host, http, notify, settle } = await setup();
  host.querySelector<HTMLButtonElement>('[aria-label="Miembros de Viaje"]')!.click();
  http.expectOne('/api/projects/p/members').flush([owner]);
  http.expectOne('/api/projects/p/invitations').flush([]);
  await settle();
  const field = host.querySelector<HTMLInputElement>('input[type="email"]')!;
  field.value = 'borrador@example.org';
  notify('sync');
  http.expectOne('/api/invitations').flush([]);
  http.expectOne('/api/projects').flush([project]);
  await settle();
  http.expectOne('/api/projects/p/members').flush({}, { status: 503, statusText: 'Offline' });
  http.expectOne('/api/projects/p/invitations').flush([]);
  await settle();
  expect(host.querySelector('input[type="email"]')).toBe(field);
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  notify('access');
  http.expectOne('/api/invitations').flush([]);
  http.expectOne('/api/projects').flush({}, { status: 403, statusText: 'Forbidden' });
  await settle();
  expect(host.querySelector('app-project-members')).toBeNull();
});
