import { Priority } from '../domain/task';

export const priorities: Record<Priority, string> = {
  HIGH: 'Alta',
  NORMAL: 'Normal',
  LOW: 'Baja',
};
export const levels = Object.keys(priorities) as Priority[];
