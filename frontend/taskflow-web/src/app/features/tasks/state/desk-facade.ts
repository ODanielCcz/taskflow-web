import { effect, inject, Injectable, signal, Signal, untracked } from '@angular/core';
import { LiveEvent, LiveUpdates } from '@core/live';
import { OfflineDrafts } from '@core/offline';
import { Ui } from '@core/ui';
import { ReminderStore } from '@features/reminders/state/reminder-store';
import { Listing } from '../application/tasks';
import { canCreateIn, canEdit } from '../domain/assignment';
import { Task } from '../domain/task';
import { TaskStore } from './task-store';
import { TaskCatalog } from './task-catalog';

interface EditorSession {
  original?: Task;
  date: string;
  projectId?: string;
  tag?: string;
}

const readOnlyNotice = 'La tarea pasó a solo lectura. Se cerró el editor.';

@Injectable()
export class DeskFacade {
  readonly store = inject(TaskStore);
  readonly catalog = inject(TaskCatalog);
  readonly reminders = inject(ReminderStore);
  private readonly ui = inject(Ui);
  private readonly offline = inject(OfflineDrafts);
  private readonly refreshing = signal<LiveEvent | null>(null);
  private readonly draft = signal<EditorSession | null>(null);
  readonly editing = this.draft.asReadonly();

  open(session: EditorSession) {
    this.draft.set(session);
  }

  close() {
    this.draft.set(null);
  }

  // Bound once in the page's injection context. The form owns its current destination.
  connect(listing: Signal<Listing>, destination: () => string | undefined) {
    inject(LiveUpdates).watch(
      (event) => void this.refresh(event, destination),
      () =>
        !!this.refreshing() ||
        this.store.busy() ||
        this.store.loading() ||
        this.store.appending() ||
        this.store.reading() ||
        this.catalog.loading() ||
        this.reminders.busy() ||
        this.reminders.loading(),
    );
    // Apply confirmed permissions even if task, label or reminder requests are still pending.
    effect(() => this.checkAccess());
    effect(() => {
      const denied = this.store.unavailable();
      if (denied && untracked(this.editing)?.original?.id === denied.id) {
        this.endEditing('La tarea ya no está disponible. Se cerró el editor.');
      }
    });
    effect(() => {
      const task = this.store.current();
      if (!task || canEdit(task)) return;
      if (this.editing()?.original?.id === task.id) {
        this.endEditing(readOnlyNotice);
      }
    });
    effect(() => {
      this.store.changed();
      this.offline.revision();
      untracked(() => {
        void this.catalog.loadCatalog();
        void this.reminders.refresh();
      });
    });
    let last = '';
    effect((cleanup) => {
      this.offline.revision();
      const request = listing();
      const search = request.filter.q ?? '';
      if (search && last !== search) {
        const timer = setTimeout(() => {
          last = search;
          void this.store.load(request);
        }, 250);
        cleanup(() => clearTimeout(timer));
      } else {
        last = search;
        untracked(() => void this.store.load(request));
      }
    });
  }
  private endEditing(reason: string) {
    this.close();
    this.ui.toast(reason);
  }
  private checkAccess() {
    const event = this.refreshing();
    if ((event === 'access' || event === 'sync') && this.catalog.projectsReady()) {
      this.store.enforceAccess(this.catalog.projects());
    }
  }
  private async refresh(event: LiveEvent, destination: () => string | undefined) {
    const draft = this.editing();
    this.refreshing.set(event);
    try {
      await Promise.all([
        this.catalog.loadCatalog(true),
        event !== 'projects' && this.store.refresh(draft?.original),
        event !== 'projects' && this.reminders.refresh(),
      ]);
      this.checkAccess();
      if (!draft || this.editing() !== draft || this.store.busy()) return;
      const projectId = destination() ?? draft.projectId ?? draft.original?.projectId;
      const project = this.catalog.project(projectId);
      if (!projectId || !this.catalog.projectsReady()) return;
      const original = draft.original;
      const sameProject = original?.projectId === projectId;
      const allowed = !original
        ? canCreateIn(project)
        : sameProject
          ? project?.capabilities?.editTasks
          : project?.capabilities?.receiveTask;
      if (!allowed) {
        this.endEditing(
          sameProject && project
            ? readOnlyNotice
            : 'Ya no puedes guardar tareas en este proyecto. Se cerró el editor.',
        );
      }
    } finally {
      this.refreshing.set(null);
    }
  }
}
