import { Component, computed, input } from '@angular/core';
import { Label } from '@features/labels/domain/label';
import { Project } from '@features/projects/domain/project';
import { CatalogMark } from '@shared/ui/atoms/catalog-mark';

@Component({
  selector: 'app-task-labels',
  imports: [CatalogMark],
  host: { '[class.compact]': 'compact()' },
  template: `
    @if (project(); as p) {
      <span class="project" [title]="p.name">
        <app-catalog-mark [color]="p.color" [icon]="p.icon" [compact]="true" />
        <span>{{ p.name }}</span>
      </span>
    }
    @for (tag of visible(); track tag) {
      <span class="tag" [style.--hue]="color(tag)" [title]="tag">
        <span>{{ compact() ? '' : '#' }}{{ tag }}</span>
      </span>
    }
    @if (compact() && tags().length > visible().length) {
      <span>+{{ tags().length - visible().length }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      min-width: 0;
      max-width: 100%;
      flex-wrap: wrap;
      font-size: 0.88rem;
    }
    .project,
    .tag {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      max-width: 100%;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .tag {
      border-radius: 5px;
      padding: 0.1rem 0.4rem;
      background: color-mix(in srgb, var(--hue) 13%, transparent);
    }
    .tag::before {
      content: '';
      width: 0.5rem;
      height: 0.5rem;
      flex: none;
      border-radius: 50%;
      background: var(--hue);
      outline: 1px solid var(--color-control);
    }
    :host.compact {
      font-size: 0.78rem;
      color: var(--color-muted);
      gap: 0.4rem;
    }
    :host.compact .project span,
    :host.compact .tag span {
      max-width: 11rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class TaskLabels {
  readonly tags = input<readonly string[]>([]);
  readonly labels = input<readonly Label[]>([]);
  readonly project = input<Project>();
  readonly compact = input(false);
  protected readonly visible = computed(() =>
    this.compact() ? this.tags().slice(0, 2) : this.tags(),
  );
  protected color(name: string) {
    const owner = this.project()?.ownerId;
    return (
      this.labels().find((l) => l.name === name && (owner ? l.ownerId === owner : l.mine))?.color ??
      'var(--color-mint)'
    );
  }
}
