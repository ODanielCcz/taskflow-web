import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  OnInit,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LucideRefreshCw } from '@lucide/angular';
import { LiveUpdates } from '@core/live';
import { LocalCalendar } from '@shared/local-calendar';
import { ChoiceField } from '@shared/ui/molecules/choice-field';
import { projectOptions } from '@features/projects/presentation/project-options';
import { LoadingState } from '@shared/ui/molecules/loading-state';
import { Shell } from '@shared/ui/templates/shell';
import { Activity } from '../../domain/activity';
import { eventLabels } from '../event-labels';
import { activityProviders } from '../../providers';
import { priorities, levels } from '@features/tasks/presentation/priorities';
import { ActivityStore } from '../../state/activity-store';
import { ProjectCatalog } from '@features/projects/state/project-catalog';

@Component({
  selector: 'app-activity-page',
  imports: [Shell, RouterLink, LoadingState, LucideRefreshCw, ChoiceField],
  providers: activityProviders,
  templateUrl: './activity-page.html',
  styles: `
    app-choice-field {
      width: min(17rem, 100%);
      min-width: 0;
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.5rem 2rem;
      padding: 1.1rem 0;
      border-top: 1px solid var(--color-line);
      scroll-margin-block: 1rem;
    }
    .change {
      border-left: 2px solid var(--color-control);
      padding-left: 1rem;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.35rem;
    }
    .change a {
      min-height: 1.5rem;
      text-decoration: underline;
      text-underline-offset: 0.2em;
    }
    .change a:hover {
      text-decoration-thickness: 2px;
    }
    time {
      font-size: 0.8rem;
      color: var(--color-muted);
    }
    @media (max-width: 630px) {
      li {
        grid-template-columns: minmax(0, 1fr);
      }
      time {
        padding-left: 1rem;
      }
    }
  `,
})
export class ActivityPage implements OnInit {
  readonly projectId = input<string>();
  readonly taskId = input<string>();
  protected readonly calendar = inject(LocalCalendar);
  protected readonly history = inject(ActivityStore);
  protected readonly catalog = inject(ProjectCatalog);
  protected readonly projects = computed(() => projectOptions(this.catalog.projects()));
  protected readonly entries = computed(() => {
    const items = this.history.items();
    // A late history response must not restore a project removed from the latest catalog.
    if (!this.catalog.hasSnapshot() && !this.history.error()) return items;
    return items.filter((entry) => !entry.projectId || this.catalog.project(entry.projectId));
  });
  protected readonly events = eventLabels;
  private readonly filter = computed(() => ({
    projectId: this.projectId(),
    taskId: this.taskId(),
  }));
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly view = inject(DestroyRef);
  private readonly filterControl = viewChild<ElementRef<HTMLElement>>('filter');
  private readonly projectFilter = viewChild(ChoiceField);
  private readonly rows = viewChildren<ElementRef<HTMLLIElement>>('entryRow');
  private readonly retry = viewChild<ElementRef<HTMLButtonElement>>('retry');
  private readonly refreshButton =
    viewChild.required<ElementRef<HTMLButtonElement>>('refreshButton');

  constructor() {
    inject(LiveUpdates).watch(
      (event) => {
        void this.history.refresh();
        if (event !== 'tasks') void this.catalog.loadProjects(true);
      },
      () => this.history.loading() || this.catalog.loading(),
    );
    effect(() => {
      const filter = this.filter();
      untracked(() => void this.history.load(filter));
    });
    let initial = true;
    afterRenderEffect(() => {
      this.filter();
      if (!initial && document.activeElement === document.body) {
        const target = this.filterControl()?.nativeElement ?? this.projectFilter();
        target?.focus();
      }
      initial = false;
    });
  }
  ngOnInit() {
    void this.catalog.loadProjects();
  }
  protected select(projectId: string) {
    void this.router.navigate(['/historial'], { queryParams: projectId ? { projectId } : {} });
  }
  protected refresh() {
    if (this.history.loading()) return;
    void this.catalog.loadProjects();
    return this.history.load(this.filter());
  }
  protected async continueReading(button: HTMLButtonElement) {
    if (this.history.loading()) return;
    const append = this.history.more();
    const first = append ? this.entries().length : 0;
    await (append ? this.history.next() : this.refresh());
    if (this.view.destroyed) return;
    afterNextRender(
      () => {
        if (document.activeElement !== button && document.activeElement !== document.body) return;
        const next = this.retry() ?? this.rows()[first] ?? this.refreshButton();
        next.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
  protected detail(entry: Activity) {
    if (entry.event === 'MEMBER_JOINED' && entry.detail === entry.actorName) return null;
    if (entry.event !== 'PRIORITY_CHANGED') return entry.detail;
    return entry.detail
      ?.split(' → ')
      .map((value) => {
        const level = levels.find((p) => p === value);
        return level ? priorities[level] : value;
      })
      .join(' → ');
  }
}
