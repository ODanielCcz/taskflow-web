import { projectCatalogProviders } from '@features/projects/catalog-providers';
import { ActivityReader } from './application/activity-reader';
import { HttpActivity } from './infrastructure/http-activity';
import { ActivityStore } from './state/activity-store';

export const activityProviders = [
  ...projectCatalogProviders,
  ActivityStore,
  { provide: ActivityReader, useClass: HttpActivity },
];
