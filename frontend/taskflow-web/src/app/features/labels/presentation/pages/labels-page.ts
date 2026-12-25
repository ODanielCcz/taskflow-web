import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucidePencil, LucidePlus } from '@lucide/angular';
import { LiveUpdates } from '@core/live';
import { Shell } from '@shared/ui/templates/shell';
import { LoadingState } from '@shared/ui/molecules/loading-state';
import { Label, LabelDraft } from '../../domain/label';
import { labelProviders } from '../../providers';
import { CatalogEditor, CatalogFields } from '@shared/ui/organisms/catalog-editor';
import { LabelCatalog } from '../../state/label-catalog';
import { LabelStore } from '../../state/label-store';

@Component({
  selector: 'app-labels-page',
  imports: [Shell, RouterLink, LoadingState, CatalogEditor, LucidePencil, LucidePlus],
  providers: labelProviders,
  templateUrl: './labels-page.html',
  styles: `
    li {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding-block: 0.65rem;
      border-bottom: 1px solid var(--color-line);
    }
    li a {
      display: flex;
      align-items: center;
      gap: 0.8rem;
      min-width: 0;
      flex: 1;
      min-height: 2.75rem;
    }
    li a:hover {
      color: var(--color-mint);
    }
    li a span:last-child {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .dot {
      width: 0.78rem;
      height: 0.78rem;
      border-radius: 50%;
      box-shadow: 0 0 0 0.3rem color-mix(in srgb, var(--hue) 15%, transparent);
      background: var(--hue);
      flex: none;
      margin-left: 0.4rem;
      outline: 1px solid var(--color-control);
    }
    .icon svg {
      width: 1.1rem;
      height: 1.1rem;
    }
  `,
})
export class LabelsPage implements OnInit {
  protected readonly fields: CatalogFields = {
    createTitle: 'Nueva etiqueta',
    editTitle: 'Editar etiqueta',
    createAction: 'Crear etiqueta',
    nameLabel: 'Nombre de la etiqueta',
    nameHint: 'Escribe un nombre sin comas',
    pattern: '^[^,]*[^,\\s][^,]*$',
    maxLength: 40,
    showIcon: false,
  };
  protected readonly catalog = inject(LabelCatalog);
  protected readonly editor = inject(LabelStore);
  protected readonly editing = signal<Label | null | undefined>(undefined);
  protected readonly mine = computed(() => this.catalog.labels().filter((label) => label.mine));
  private readonly injector = inject(Injector);
  private readonly create = viewChild.required<ElementRef<HTMLButtonElement>>('create');
  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('editButton');
  constructor() {
    inject(LiveUpdates).watch(
      () => void this.catalog.loadLabels(true),
      () => this.editor.busy() || this.catalog.loading(),
    );
  }

  ngOnInit() {
    void this.catalog.loadLabels();
  }
  protected edit(label: Label | null) {
    this.editor.clearWriteError();
    this.editing.set(label);
  }
  protected async save(data: LabelDraft) {
    const id = this.editing()?.id;
    if (!(await this.editor.saveLabel(data, id))) return;
    this.editing.set(undefined);
    // Reloading the catalog replaces the original button, even if the label only changed color.
    afterNextRender(
      () => {
        const index = this.mine().findIndex((label) => label.id === id);
        (this.buttons()[index] ?? this.create()).nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
