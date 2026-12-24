import type { Reminder, Schedule } from '../domain/reminder';

export abstract class Reminders {
  abstract list(): Promise<Reminder[]>;
  abstract schedule(taskId: string, data: Schedule): Promise<void>;
  abstract dismiss(id: string): Promise<void>;
}
