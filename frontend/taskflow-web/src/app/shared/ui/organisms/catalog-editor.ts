import { Component, computed, inject, input, output } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ModalDialog } from '../molecules/modal-dialog';
import { CatalogMark, catalogIcons } from '../atoms/catalog-mark';

export interface CatalogFields {
  createTitle: string;
  editTitle: string;
  createAction: string;
  nameLabel: string;
  nameHint: string;
  pattern: string;
  maxLength: number;
  showIcon: boolean;
}

interface Entry {
  name: string;
  color: string;
  icon?: string;
}

@Component({
  selector: 'app-catalog-editor',
  imports: [ModalDialog, CatalogMark, ReactiveFormsModule],
  templateUrl: './catalog-editor.html',
  styles: `
    fieldset {
      display: grid;
      min-width: 0;
      gap: 0.55rem;
    }
    legend {
      margin-bottom: 0.5rem;
    }
    button[aria-pressed] {
      width: 2.5rem;
      height: 2.5rem;
      display: grid;
      place-items: center;
      border-radius: 10px;
    }
    button[aria-pressed='true'] {
      box-shadow: 0 0 0 2px var(--color-mint);
    }
    app-catalog-mark {
      width: 100%;
    }
    .sample {
      width: 1.7rem;
      height: 1.7rem;
      border-radius: 50%;
      outline: 1px solid var(--color-control);
    }
    input[type='color'] {
      width: 2.75rem;
      height: 2.75rem;
      cursor: pointer;
      padding: 0.2rem;
    }
    .actions > button {
      flex: 1;
      white-space: normal;
    }
  `,
})
export class CatalogEditor {
  readonly fields = input.required<CatalogFields>();
  readonly original = input<Entry>();
  readonly busy = input(false);
  readonly error = input('');
  readonly cancelled = output<void>();
  readonly saved = output<Required<Entry>>();
  private readonly builder = inject(NonNullableFormBuilder);
  protected readonly icons = catalogIcons;
  protected readonly colors = [
    ['#7DE2B2', 'Menta'],
    ['#60A5FA', 'Azul'],
    ['#C4B5FD', 'Violeta'],
    ['#F9A8D4', 'Rosa'],
    ['#FB923C', 'Naranja'],
    ['#FCD34D', 'Amarillo'],
  ] as const;
  protected readonly title = computed(() =>
    this.original() ? this.fields().editTitle : this.fields().createTitle,
  );
  protected readonly form = computed(() => {
    const original = this.original();
    return this.builder.group({
      name: original?.name ?? '',
      icon: original?.icon ?? 'folder',
      color: original?.color ?? '#7DE2B2',
    });
  });
  protected submit() {
    const { name, icon, color } = this.form().getRawValue();
    if (this.busy() || !name.trim() || this.form().invalid) return;
    this.saved.emit({ name: name.trim(), icon, color: color.toUpperCase() });
  }
}
