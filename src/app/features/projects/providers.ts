import { MembershipChanges } from '@features/collaboration/application/collaboration';
import { collaborationProviders } from '@features/collaboration/providers';
import { ProjectCatalog } from './state/project-catalog';
import { ProjectWriter } from './application/projects';
import { projectCatalogProviders } from './catalog-providers';
import { HttpProjectWriter } from './infrastructure/http-project-writer';
import { ProjectStore } from './state/project-store';

export const projectProviders = [
  ...projectCatalogProviders,
  ProjectStore,
  { provide: ProjectWriter, useClass: HttpProjectWriter },
  ...collaborationProviders,
  { provide: MembershipChanges, useExisting: ProjectCatalog },
];
