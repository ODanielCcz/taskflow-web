import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LiveEvent, LiveUpdates } from '@core/live';
import { Session } from '@core/session';
import { ActivityPage } from './activity-page';

it.each([200, 403, 503])(
  'retira el historial del proyecto revocado aunque la lectura responda %i',
  async (status) => {
    let notify: (event: LiveEvent) => void = () => undefined;
    const live = {
      watch(listener: typeof notify) {
        notify = listener;
      },
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: LiveUpdates, useValue: live },
        { provide: Session, useValue: { owner: 'one', profile: () => null } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ActivityPage);
    async function settle() {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();
      fixture.detectChanges();
    }
    const host: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('projectId', 'p');
    fixture.detectChanges();
    const activity = () =>
      http.expectOne((r) => r.url === '/api/activity' && r.params.get('projectId') === 'p');
    const project = { id: 'p', name: 'Reserva', role: 'EDITOR', ownerName: 'Ana', archived: true };
    http.expectOne('/api/projects').flush([project]);
    activity().flush({ items: [], hasMore: false });
    await settle();
    const picker = host.querySelector<HTMLSelectElement>(
      'select[aria-label="Filtrar historial por proyecto"]',
    );
    expect(picker?.value).toBe('p');
    expect(picker?.selectedOptions[0]?.textContent?.trim()).toBe('Reserva · Ana · Archivado');
    notify('tasks');
    activity().flush({
      items: [
        {
          id: 1,
          projectId: 'p',
          title: 'Billetes',
          taskId: 't',
          actorName: 'Ana',
          event: 'TASK_CREATED',
          occurredAt: '2028-03-12T18:00:00Z',
        },
      ],
      hasMore: false,
    });
    await settle();
    expect(host.textContent).toContain('Billetes');
    notify('sync');
    http.expectOne('/api/projects').flush([]);
    const late = activity();
    if (status === 200) {
      late.flush({
        items: [{ id: 1, projectId: 'p', title: 'Billetes', occurredAt: '2028-03-12T18:00:00Z' }],
        hasMore: false,
      });
    } else {
      late.flush({}, { status, statusText: status === 403 ? 'Forbidden' : 'Offline' });
    }
    await settle();
    expect(host.textContent).not.toContain('Billetes');
    expect(host.textContent).not.toContain('Reserva');
    expect(picker?.selectedOptions[0]?.disabled).toBe(true);
    if (status !== 200) expect(host.querySelector('[role="alert"]')).not.toBeNull();
    http.verify();
  },
);
