import { ProgressBar } from '@shared/ui/atoms/progress-bar';
import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArchive,
  LucideArchiveRestore,
  LucideHistory,
  LucidePencil,
  LucideUsers,
} from '@lucide/angular';
import { Project } from '../../domain/project';
import { CatalogMark } from '@shared/ui/atoms/catalog-mark';
import { roleLabels } from '@features/collaboration/presentation/role-labels';

@Component({
  selector: 'app-project-card',
  imports: [
    ProgressBar,
    RouterLink,
    CatalogMark,
    LucideArchive,
    LucideArchiveRestore,
    LucideHistory,
    LucidePencil,
    LucideUsers,
  ],
  template: `
    @let p = project();
    <article>
      <a class="heading" routerLink="/tareas" [queryParams]="{ projectId: p.id }">
        <app-catalog-mark [icon]="p.icon" [color]="p.color" />
        <div class="min-w-0">
          <span class="sr-only">Ver tareas de </span>
          <h2>{{ p.name }}</h2>
          <small
            ><span>{{ roles[p.role] }}</span
            >{{ p.role !== 'OWNER' && p.ownerName ? ' · ' + p.ownerName : '' }}</small
          >
        </div>
      </a>
      <div class="mt-auto">
        <div class="flex items-center justify-between gap-2 text-sm text-muted">
          <span>{{ p.completed }} de {{ p.total }} completadas</span>
          <span class="font-mono">{{ p.total ? round((100 * p.completed) / p.total) : 0 }}%</span>
        </div>
        <app-progress-bar
          [label]="'Progreso de ' + p.name"
          [value]="p.completed"
          [total]="p.total"
        />
      </div>
      <div class="actions">
        <button
          [attr.aria-label]="'Miembros de ' + p.name"
          aria-haspopup="dialog"
          (click)="share.emit()"
          [disabled]="busy()"
        >
          <svg lucideUsers></svg>Miembros
        </button>
        <a
          class="icon"
          title="Ver historial"
          routerLink="/historial"
          [queryParams]="{ projectId: p.id }"
          [attr.aria-label]="'Historial de ' + p.name"
        >
          <svg lucideHistory></svg>
        </a>
        @if (p.capabilities?.manageProject) {
          <button
            class="icon"
            aria-haspopup="dialog"
            [attr.data-edit]="p.id"
            title="Editar proyecto"
            [attr.aria-label]="'Editar ' + p.name"
            [disabled]="busy()"
            (click)="edit.emit()"
          >
            <svg lucidePencil></svg>
          </button>
          <button
            class="icon"
            [title]="p.archived ? 'Restaurar proyecto' : 'Archivar proyecto'"
            [attr.aria-label]="(p.archived ? 'Restaurar ' : 'Archivar ') + p.name"
            [disabled]="busy()"
            (click)="archive.emit()"
          >
            @if (p.archived) {
              <svg lucideArchiveRestore></svg>
            } @else {
              <svg lucideArchive></svg>
            }
          </button>
        }
      </div>
    </article>
  `,
  styles: `
    :host {
      min-width: 0;
    }
    article {
      display: flex;
      flex-direction: column;
      height: 100%;
      gap: 1.5rem;
      background: var(--color-panel);
      border: 1px solid var(--color-line);
      border-radius: 0.8rem;
      padding: 1.1rem 1.1rem 0.5rem;
    }
    article:focus-within,
    article:hover {
      border-color: var(--color-control);
    }
    .heading h2 {
      padding: 0;
      font-size: 1.13rem;
      letter-spacing: -0.02em;
    }
    .heading {
      display: flex;
      gap: 0.9rem;
      align-items: center;
    }
    .heading:hover h2,
    .actions :is(button, a):hover {
      color: var(--color-mint);
    }
    app-progress-bar {
      display: block;
      width: 100%;
      margin-top: 0.6rem;
    }
    .actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.15rem;
      border-top: 1px solid var(--color-line);
      padding-top: 0.45rem;
    }
    .actions button:first-child {
      display: flex;
      gap: 0.45rem;
      align-items: center;
      min-height: 2.75rem;
      margin-right: auto;
      font-size: 0.92rem;
    }
    .actions .icon {
      width: 2.75rem;
      height: 2.75rem;
      color: var(--color-muted);
    }
    .actions svg {
      width: 1.1rem;
      height: 1.1rem;
    }
    .actions :is(button, a):hover {
      background: var(--color-ink);
      border-radius: 0.4rem;
    }
  `,
})
export class ProjectCard {
  readonly project = input.required<Project>();
  readonly busy = input(false);
  readonly share = output<void>();
  readonly edit = output<void>();
  readonly archive = output<void>();
  protected readonly round = Math.round;
  protected readonly roles = roleLabels;
}
