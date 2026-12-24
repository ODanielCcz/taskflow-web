import { Reminders } from './application/reminders';
import { HttpReminders } from './infrastructure/http-reminders';
import { ReminderStore } from './state/reminder-store';

export const reminderProviders = [ReminderStore, { provide: Reminders, useClass: HttpReminders }];
