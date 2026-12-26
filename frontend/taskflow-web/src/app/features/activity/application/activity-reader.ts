import type { Activity } from '../domain/activity';

export interface ActivityFilter {
  projectId?: string;
  taskId?: string;
}

export interface ActivityPage {
  items: Activity[];
  hasMore: boolean;
  nextBeforeId?: string | null;
}

export abstract class ActivityReader {
  abstract activity(filter: ActivityFilter, position: number | string): Promise<ActivityPage>;
}
