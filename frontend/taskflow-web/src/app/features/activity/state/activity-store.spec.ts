import { TestBed } from '@angular/core/testing';
import { Session } from '@core/session';
import { ActivityReader } from '../application/activity-reader';
import { ActivityStore } from './activity-store';

it('pagina hasta agotar la actividad usando solo el lector, sin transporte HTTP', async () => {
  const pages: string[] = [];
  const reader: ActivityReader = {
    async activity(filter, page) {
      pages.push(filter.projectId + '/' + page);
      return { items: [], hasMore: page === 0 };
    },
  };
  TestBed.configureTestingModule({
    providers: [
      ActivityStore,
      { provide: Session, useValue: { owner: 'one' } },
      { provide: ActivityReader, useValue: reader },
    ],
  });
  const history = TestBed.inject(ActivityStore);
  await history.load({ projectId: 'angular' });
  expect(history.more()).toBe(true);
  await history.next();
  expect(history.more()).toBe(false);
  await history.next();
  expect(pages).toEqual(['angular/0', 'angular/1']);
});
