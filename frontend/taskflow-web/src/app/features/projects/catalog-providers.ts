import { ProjectReader } from './application/projects';
import { HttpProjectReader } from './infrastructure/http-project-reader';
import { ProjectCatalog } from './state/project-catalog';

export const projectCatalogProviders = [
  ProjectCatalog,
  { provide: ProjectReader, useClass: HttpProjectReader },
];
