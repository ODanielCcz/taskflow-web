import { Collaboration } from './application/collaboration';
import { HttpCollaboration } from './infrastructure/http-collaboration';
import { SharingStore } from './state/sharing-store';

export const collaborationProviders = [
  SharingStore,
  { provide: Collaboration, useClass: HttpCollaboration },
];
