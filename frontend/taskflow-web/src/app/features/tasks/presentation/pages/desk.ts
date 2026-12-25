import { levels, priorities } from '../priorities';
import { LoadingState } from '@shared/ui/molecules/loading-state';
import { fullDate, localDay } from '@shared/calendar';
import { LocalCalendar } from '@shared/local-calendar';
import {
  afterRenderEffect,
  Component,
  computed,
  inject,
  input,
  effect,
  ElementRef,
  untracked,
  signal,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Preferences } from '@core/preferences';
import { Ui } from '@core/ui';
import { LiveEvent, LiveUpdates } from '@core/live';
import { ReminderInbox } from '@features/reminders/presentation/organisms/reminder-inbox';
import { ReminderForm } from '@features/reminders/presentation/organisms/reminder-form';
import { ReminderStore } from '@features/reminders/state/reminder-store';
import { OfflineDrafts } from '@core/offline';
import { TaskCatalog } from '../../state/task-catalog';
import { ScopeFilters } from '../molecules/scope-filters';
import { Command } from '@shared/ui/organisms/command-palette';
import { EmptyState } from '@shared/ui/molecules/empty-state';
import { UndoNotice } from '@shared/ui/molecules/undo-notice';
import { emptyCopy, noMatches } from './empty-copy';

import { TaskAction, TaskMenu } from '../molecules/task-menu';
import { MenuButton } from '@shared/ui/atoms/menu-button';
import { LucideCalendarDays } from '@lucide/angular';
import { Shell } from '@shared/ui/templates/shell';
import { Editor } from '../organisms/editor';
import { Detail } from '../organisms/detail';
import { TaskCalendar } from '../organisms/task-calendar';
import { TaskBoard } from '../organisms/task-board';
import { TaskStats } from '../organisms/task-stats';
import { TaskListItem } from '../organisms/task-list-item';
import { TaskStore } from '../../state/task-store';
import { taskProviders } from '../../providers';
import { canCreateIn } from '../../domain/assignment';
import { Draft, Task } from '../../domain/task';
import { sections, listingFor, newTaskDate } from './presentation';
import { titles, View } from '@core/navigation';
import { DeskFocus } from './desk-focus';

const readOnlyNotice = 'La tarea pasó a solo lectura. Se cerró el editor.';

@Component({
  selector: 'app-desk',
  imports: [
    CdkDropList,
    CdkDropListGroup,
    CdkTrapFocus,
    ScopeFilters,
    ReminderInbox,
    ReminderForm,
    LoadingState,
    EmptyState,
    UndoNotice,
    TaskMenu,
    MenuButton,
    LucideCalendarDays,
    Shell,
    Editor,
    Detail,
    TaskListItem,
    TaskBoard,
    TaskCalendar,
    TaskStats,
  ],
  providers: taskProviders,
  templateUrl: './desk.html',
  styleUrl: './desk.css',
})
export class Desk {
  view = input.required<View>();
  readonly store = inject(TaskStore);
  readonly catalog = inject(TaskCatalog);
  readonly reminders = inject(ReminderStore);
  readonly preferences = inject(Preferences).value;
  private readonly editor = viewChild(Editor);
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  protected readonly focus = new DeskFocus();
  private readonly viewport = toSignal(inject(BreakpointObserver).observe('(max-width: 940px)'), {
    requireSync: true,
  });
  private readonly ui = inject(Ui);
  private readonly refreshing = signal<LiveEvent | null>(null);
  private readonly offline = inject(OfflineDrafts);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly projectId = computed(() => this.params().get('projectId') ?? '');
  readonly tag = computed(() => this.params().get('tag') ?? '');
  readonly canCreate = computed(() => {
    const id = this.projectId();
    if (!id || id === 'none') return true;
    return canCreateIn(this.catalog.project(id));
  });
  readonly fullDate = fullDate;
  readonly subtaskTitle = linkedSignal({ source: this.store.selected, computation: () => '' });
  titles = titles;
  priorities = priorities;
  levels = levels;
  readonly today = inject(LocalCalendar).today;
  readonly date = computed(() =>
    localDay(this.today()).toLocaleDateString('es-MX', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }),
  );
  readonly day = linkedSignal<string, string>({
    source: this.today,
    computation: (today, previous) =>
      previous && previous.value !== previous.source ? previous.value : today,
  });
  query = signal('');
  priority = signal('');
  editing = signal<{ original?: Task; date: string; projectId?: string; tag?: string } | null>(
    null,
  );
  protected readonly saveError = linkedSignal({ source: this.editing, computation: () => '' });
  protected readonly modalOpen = computed(
    () => this.viewport().matches && !!(this.editing() || this.store.current()),
  );
  rows = this.store.rows;
  private readonly request = computed(() =>
    listingFor(this.view(), {
      today: this.today(),
      day: this.day(),
      query: this.query(),
      priority: this.priority(),
      projectId: this.projectId(),
      tag: this.tag(),
    }),
  );
  constructor() {
    // A refreshed object for the same task must not interrupt the user.
    const panelState = computed(() => this.editing() ?? this.store.current()?.id);
    let previous: ReturnType<typeof panelState>;
    afterRenderEffect(() => {
      const entry = panelState();
      const modal = this.modalOpen();
      if (entry === previous) {
        // Resizing may turn a docked panel into a modal while focus is outside it.
        if (modal && !this.panel()?.nativeElement.contains(document.activeElement))
          this.focusPanel();
      } else if (typeof entry === 'string') {
        const active = document.activeElement;
        if (
          typeof previous !== 'object' ||
          active === document.body ||
          active?.hasAttribute('data-task-id')
        )
          this.focusPanel();
      } else if (!entry && previous) this.focus.closed();
      previous = entry;
    });
    inject(LiveUpdates).watch(
      (event) => void this.refresh(event),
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
      if (task?.editable !== false) return;
      this.subtaskTitle.set('');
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
      const request = this.request();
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
    this.editing.set(null);
    this.ui.toast(reason);
  }
  private checkAccess() {
    const event = this.refreshing();
    if ((event === 'access' || event === 'sync') && this.catalog.projectsReady()) {
      this.store.enforceAccess(this.catalog.projects());
    }
  }
  private async refresh(event: LiveEvent) {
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
      const projectId = this.editor()?.projectId() ?? draft.projectId;
      const project = this.catalog.project(projectId);
      const lostProject =
        projectId &&
        this.catalog.projectsReady() &&
        (draft.original ? !project || project.role === 'VIEWER' : !canCreateIn(project));
      if (lostProject) {
        this.endEditing(
          draft.original?.projectId === projectId && project?.role === 'VIEWER'
            ? readOnlyNotice
            : 'Ya no puedes guardar tareas en este proyecto. Se cerró el editor.',
        );
      }
    } finally {
      this.refreshing.set(null);
    }
  }
  counts = computed<Record<string, number | undefined>>(() => {
    const stats = this.store.stats();
    if (!stats) return {};
    return {
      hoy: stats.today,
      tareas: stats.total,
      proximas: stats.upcoming,
      completadas: stats.completed,
      papelera: stats.trash,
    };
  });
  groups = computed(() =>
    sections(
      this.rows().filter((t) => this.view() !== 'calendario' || t.dueDate === this.day()),
      this.view(),
      this.today(),
    ).filter((g) => g.rows.length),
  );
  private router = inject(Router);
  filtered = computed(
    () => !!(this.query().trim() || this.priority() || this.projectId() || this.tag()),
  );
  empty = computed(() => (this.filtered() ? noMatches : emptyCopy[this.view()]));
  commands = computed<Command[]>(() => {
    if (this.editing()) return [];
    const actions: Command[] = [];
    if (this.filtered())
      actions.push({
        id: 'reset',
        label: 'Limpiar filtros',
        group: 'Acción',
        run: () => this.resetFilters(),
      });
    if (this.view() !== 'papelera') {
      if (this.canCreate())
        actions.push({
          id: 'create',
          label: 'Nueva tarea',
          keywords: 'crear añadir',
          group: 'Acción',
          run: () => this.create(),
        });
      for (const t of this.store.options())
        actions.push({
          id: 'task-' + t.id,
          label: t.title,
          group: 'Tarea',
          keywords: [t.description, t.category, ...t.tags].join(' '),
          run: () => this.pick(t.id, t),
        });
    }
    return actions;
  });
  scope(projectId: string, tag: string) {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { projectId: projectId || null, tag: tag || null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  resetFilters() {
    if (this.projectId() || this.tag()) this.scope('', '');
    this.query.set('');
    this.priority.set('');
  }
  emptyAction() {
    if (this.filtered()) this.resetFilters();
    else if (['papelera', 'completadas'].includes(this.view()))
      void this.router.navigateByUrl('/tareas');
    else this.create();
  }
  reload() {
    void this.store.load(this.request());
  }
  protected nextPage() {
    if (this.store.appending()) return;
    const request = this.request();
    const start = this.rows().length;
    void this.focus.after(this.store.next(), () => {
      if (this.request() !== request) return;
      const rows = this.rows();
      if (rows[start]) return rows[start].id;
      return this.store.more() ? undefined : rows.at(-1)?.id;
    });
  }
  private focusPanel() {
    const panel = this.panel()?.nativeElement;
    if (panel?.parentElement) panel.parentElement.scrollTop = 0;
    // Focus the heading of a modal to avoid reading every field as one long announcement.
    const title = this.modalOpen() ? panel?.querySelector<HTMLElement>('#task-panel-title') : null;
    (title ?? panel)?.focus({ preventScroll: true });
  }
  pick(id: string | null, preview?: Task) {
    if (id) this.focus.remember(id);
    this.reminders.clearWriteError();
    if (id && this.store.selected() === id && !this.editing()) this.focusPanel();
    this.editing.set(null);
    void this.store.select(id, preview);
  }
  protected escapePanel(event: Event) {
    if (event.defaultPrevented || (event.target as HTMLElement).closest('dialog')) return;
    event.preventDefault();
    if (this.editing()) this.editing.set(null);
    else this.pick(null);
  }
  onAction(task: Task, action: TaskAction) {
    if (this.store.busy() || (task.editable === false && action.kind !== 'open')) return;
    switch (action.kind) {
      case 'open':
        this.pick(task.id);
        break;
      case 'edit':
        this.editTask(task);
        break;
      case 'priority':
        void this.focus.after(this.store.move(task, action.level), task.id);
        break;
      case 'complete':
      case 'trash':
        void this.focus.after(
          this.store.change(task.id, action.kind),
          task.id,
          action.kind === 'trash' ? 'undo' : 'row',
        );
        break;
    }
  }
  editTask(task: Task) {
    if (this.store.selected() !== task.id) this.pick(task.id);
    this.editing.set({ original: task, date: task.dueDate ?? '' });
  }
  create() {
    if (!this.canCreate()) return;
    this.focus.remember();
    this.store.newDraft();
    this.pick(null);
    this.editing.set({
      date: newTaskDate(this.view(), this.today(), this.day()),
      projectId: this.projectId() === 'none' ? '' : this.projectId(),
      tag: this.tag(),
    });
  }
  async save(d: Draft) {
    const editor = this.editing();
    if (!editor) return;
    this.saveError.set('');
    const saved = await this.store.save(d, editor.original, (reason) => {
      if (this.editing() === editor) this.saveError.set(reason);
      else this.ui.toast('No se pudo guardar la tarea anterior. ' + reason);
    });
    if (saved && this.editing() === editor) this.editing.set(null);
  }
  async add(id: string, title: string) {
    const saved = await this.store.addSubtask(id, title);
    if (saved && this.store.selected() === id && title === this.subtaskTitle()) {
      this.subtaskTitle.set('');
    }
  }
}
