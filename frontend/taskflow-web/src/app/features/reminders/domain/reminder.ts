export interface Reminder {
  id: string;
  taskId: string;
  title: string;
  remindAt: string;
  due: boolean;
  emailStatus: 'CLAIMED' | 'FAILED' | 'SENT' | null;
}

export interface Schedule {
  localTime: string;
  timeZone: string;
}
