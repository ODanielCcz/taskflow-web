import { Tasks } from './application/tasks';
import { Store } from './application/store';
import { HttpTasks } from './infrastructure/http-tasks';

export const taskProviders = [Store, { provide: Tasks, useClass: HttpTasks }];
