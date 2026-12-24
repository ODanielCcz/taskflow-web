import type { Activity } from '../domain/activity';

export interface ActivityFilter {
  projectId?: string;
  taskId?: string;
}

export interface ActivityPage {
  items: Activity[];
  hasMore: boolean;
}

export abstract class ActivityReader {
  abstract activity(filter: ActivityFilter, page: number): Promise<ActivityPage>;
}
