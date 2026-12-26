import { labelCatalogProviders } from '@features/labels/catalog-providers';
import { projectCatalogProviders } from '@features/projects/catalog-providers';
import { reminderProviders } from '@features/reminders/providers';
import { DeskFacade } from './state/desk-facade';
import { TaskCatalog } from './state/task-catalog';
import { TaskReader, TaskWriter, Subtasks, TaskSuggestions } from './application/tasks';
import { TaskSearch } from './state/task-search';
import { TaskList } from './state/task-list';
import { TaskSelection } from './state/task-selection';
import { TaskStore } from './state/task-store';
import { HttpTasks } from './infrastructure/http-tasks';

export const taskProviders = [
  ...projectCatalogProviders,
  ...labelCatalogProviders,
  ...reminderProviders,
  TaskCatalog,
  DeskFacade,
  TaskStore,
  TaskList,
  TaskSelection,
  TaskSearch,
  HttpTasks,
  { provide: TaskReader, useExisting: HttpTasks },
  { provide: TaskWriter, useExisting: HttpTasks },
  { provide: Subtasks, useExisting: HttpTasks },
  { provide: TaskSuggestions, useExisting: HttpTasks },
];
