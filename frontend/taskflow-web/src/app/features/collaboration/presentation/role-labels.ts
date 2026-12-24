import { ProjectRole } from '../domain/membership';

export const roleLabels: Record<ProjectRole, string> = {
  OWNER: 'Propietario',
  EDITOR: 'Edición',
  VIEWER: 'Solo lectura',
};
