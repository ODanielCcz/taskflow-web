import { Component, computed, effect, inject, input, OnInit, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LucideRefreshCw } from '@lucide/angular';
import { LiveUpdates } from '@core/live';
import { LocalCalendar } from '@shared/local-calendar';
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
  imports: [Shell, RouterLink, LoadingState, LucideRefreshCw],
  providers: activityProviders,
  templateUrl: './activity-page.html',
  styles: `
    select {
      width: min(17rem, 100%);
      min-width: 0;
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.5rem 2rem;
      padding: 1.1rem 0;
      border-top: 1px solid var(--color-line);
    }
    .change {
      border-left: 2px solid var(--color-control);
      padding-left: 1rem;
      display: grid;
      gap: 0.35rem;
    }
    .change a:hover {
      text-decoration: underline;
    }
    time {
      font-size: 0.8rem;
      color: var(--color-muted);
    }
    @media (max-width: 630px) {
      li {
        grid-template-columns: 1fr;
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
  }
  ngOnInit() {
    void this.catalog.loadProjects();
  }
  protected select(projectId: string) {
    void this.router.navigate(['/historial'], { queryParams: projectId ? { projectId } : {} });
  }
  protected refresh() {
    void this.history.load(this.filter());
    void this.catalog.loadProjects();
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
