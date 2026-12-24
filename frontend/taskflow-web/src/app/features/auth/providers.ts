import { AccessApi } from './application/access';
import { HttpAccess } from './infrastructure/http-access';
import { Access } from './state/access';

export const accessProviders = [Access, { provide: AccessApi, useClass: HttpAccess }];
