export interface Activity {
  id: number;
  taskId: string | null;
  projectId: string | null;
  actorName: string;
  actorId: string | null;
  title: string;
  event: string;
  detail: string | null;
  occurredAt: string;
}
