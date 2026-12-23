import { LoadingState } from '../../shared/molecules/loading-state';
import { monthCells, monthName, monthsFrom } from '../../shared/calendar';
import { Component, computed, inject, input, effect, untracked, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Command } from '../../shared/organisms/command-palette';
import { EmptyState } from '../../shared/molecules/empty-state';
import { UndoNotice } from '../../shared/molecules/undo-notice';
import { emptyCopy, noMatches } from './empty-copy';
import { CdkDrag, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';

import { CdkMenuModule } from '@angular/cdk/menu';
import { TaskAction, TaskMenu } from '../molecules/task-menu';
import { MenuButton } from '../../shared/atoms/menu-button';
import { LucideCalendarDays } from '@lucide/angular';
import { Shell } from '../../shared/templates/shell';
import { Editor } from '../organisms/editor';
import { Detail } from '../organisms/detail';
import { Row } from '../molecules/row';
import { Store } from '../application/store';
import { taskProviders } from '../providers';
import { Listing, Draft, priorities, Priority, Task } from '../application/tasks';
import { key, sections, titles, View } from './presentation';

@Component({
  selector: 'app-desk',
  imports: [
    LoadingState,
    EmptyState,
    UndoNotice,
    TaskMenu,
    MenuButton,
    CdkMenuModule,
    LucideCalendarDays,
    Shell,
    Editor,
    Detail,
    Row,
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
  ],
  providers: taskProviders,
  templateUrl: './desk.html',
})
export class Desk {
  view = input.required<View>();
  s = inject(Store);
  titles = titles;
  priorities = priorities;
  levels = Object.keys(priorities) as Priority[];
  today = key(new Date());
  date = new Date().toLocaleDateString('es-MX', { weekday: 'long', month: 'long', day: 'numeric' });
  day = signal(this.today);
  query = signal('');
  priority = signal('');
  editing = signal(false);
  rows = this.s.rows;
  private request = computed<Listing>(() => {
    const view = this.view();
    const calendar = view === 'calendario' ? this.day() : undefined;
    return {
      today: this.today,
      summaryOnly: view === 'estadisticas',
      calendar,
      filter: {
        q: this.query().trim(),
        priority: this.priority(),
        trash: view === 'papelera',
        agenda: view === 'hoy' ? this.today : undefined,
        after: view === 'proximas' ? this.today : undefined,
        status: view === 'proximas' ? 'PENDING' : view === 'completadas' ? 'COMPLETED' : undefined,
        on: calendar,
      },
    };
  });
  constructor() {
    let last = '';
    effect((cleanup) => {
      const request = this.request();
      const search = request.filter.q ?? '';
      if (search && last !== search) {
        const timer = setTimeout(() => {
          last = search;
          void this.s.load(request);
        }, 250);
        cleanup(() => clearTimeout(timer));
      } else {
        last = search;
        untracked(() => void this.s.load(request));
      }
    });
  }
  columns = computed(() =>
    this.levels.map((level) => ({ level, rows: this.rows().filter((t) => t.priority === level) })),
  );
  counts = computed<Record<string, number | undefined>>(() => {
    const stats = this.s.stats();
    if (!stats) return {};
    return {
      hoy: stats.today,
      tareas: stats.total,
      proximas: stats.upcoming,
      completadas: stats.completed,
      papelera: stats.trash,
    };
  });
  month = computed(() => monthName(this.day()));
  days = computed(() =>
    monthCells(this.day()).map((cell) => ({ ...cell, count: this.s.calendar()[cell.id] ?? 0 })),
  );
  groups = computed(() =>
    sections(
      this.rows().filter((t) => this.view() !== 'calendario' || t.dueDate === this.day()),
      this.view(),
      this.today,
    ).filter((g) => g.rows.length),
  );
  private router = inject(Router);
  filtered = computed(() => !!(this.query().trim() || this.priority()));
  empty = computed(() => (this.filtered() ? noMatches : emptyCopy[this.view()]));
  defaultDate = computed(() => {
    if (this.view() === 'calendario') return this.day();
    if (this.view() !== 'proximas') return this.today;
    const d = new Date(this.today + 'T12:00:00');
    d.setDate(d.getDate() + 1);
    return key(d);
  });
  commands = computed<Command[]>(() => {
    if (this.editing()) return [];
    const actions: Command[] = [];
    if (this.filtered())
      actions.push({ label: 'Limpiar filtros', group: 'Acción', run: () => this.resetFilters() });
    if (this.view() !== 'papelera') {
      actions.push({
        label: 'Nueva tarea',
        keywords: 'crear añadir',
        group: 'Acción',
        run: () => this.create(),
      });
      for (const t of this.s.options())
        actions.push({
          label: t.title,
          group: 'Tarea',
          keywords: [t.description, t.category, ...t.tags].join(' '),
          run: () => void this.s.select(t.id, t),
        });
    }
    return actions;
  });
  resetFilters() {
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
    void this.s.load(this.request());
  }
  shift(delta: number) {
    this.day.set(monthsFrom(this.day().slice(0, 8) + '01', delta));
  }
  pick(id: string | null) {
    this.editing.set(false);
    void this.s.select(id);
  }
  onAction(task: Task, action: TaskAction) {
    if (this.s.busy()) return;
    switch (action.kind) {
      case 'open':
        this.pick(task.id);
        break;
      case 'edit':
        this.editTask(task);
        break;
      case 'priority':
        void this.s.move(task, action.level);
        break;
      case 'complete':
      case 'trash':
        void this.s.change(task.id, action.kind);
        break;
    }
  }
  editTask(task: Task) {
    if (this.s.selected() !== task.id) this.pick(task.id);
    this.editing.set(true);
  }
  create() {
    this.pick(null);
    this.editing.set(true);
  }
  async save(d: Draft) {
    if (await this.s.save(d, this.s.current())) this.editing.set(false);
  }
  async add(t: Task, field: HTMLInputElement) {
    if (await this.s.subtask(t.id, 'add', { title: field.value, id: '', done: false }))
      field.value = '';
  }
}
