import type { Draft } from '../domain/task';
import type { TaskWriter } from './tasks';

/** Un reintento del mismo borrador puede llegar después de un alta confirmada por la API. */
export class CreateTask {
  private pending?: { key: string; data: string };

  constructor(
    private readonly tasks: Pick<TaskWriter, 'create'>,
    private readonly nextKey: () => string,
  ) {}

  reset() {
    this.pending = undefined;
  }

  async execute(draft: Draft) {
    const data = JSON.stringify(draft, Object.keys(draft).sort());
    if (this.pending?.data !== data) this.pending = { data, key: this.nextKey() };
    const attempt = this.pending;
    const task = await this.tasks.create(draft, attempt.key);
    if (this.pending === attempt) this.reset();
    return task;
  }
}
