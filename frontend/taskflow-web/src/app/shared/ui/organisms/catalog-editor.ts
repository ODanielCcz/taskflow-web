import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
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
      container-type: inline-size;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-width: 0;
      gap: 0.55rem;
    }
    #catalog-name-hint {
      color: var(--color-muted);
    }
    legend {
      margin-bottom: 0.5rem;
    }
    [role='toolbar'] {
      display: grid;
      grid-template-columns: repeat(6, 2.75rem);
      gap: 0.5rem;
    }
    @container (width < 19rem) {
      [role='toolbar'] {
        grid-template-columns: repeat(3, 1fr);
      }
    }
    button[aria-pressed] {
      min-height: 2.75rem;
      display: grid;
      place-items: center;
      border-radius: 10px;
    }
    button[aria-pressed='true'] {
      box-shadow: 0 0 0 2px var(--color-mint);
    }
    @media (forced-colors: active) {
      button[aria-pressed='true'] {
        border: 2px solid Highlight;
      }
      .sample {
        forced-color-adjust: none;
      }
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
  private readonly nameField = viewChild.required<ElementRef<HTMLInputElement>>('nameField');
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
  protected readonly iconTab = linkedSignal(() =>
    Math.max(
      0,
      this.icons.findIndex((item) => item.name === this.form().controls.icon.value),
    ),
  );
  protected readonly colorTab = linkedSignal(() =>
    Math.max(
      0,
      this.colors.findIndex(([value]) => value === this.form().controls.color.value.toUpperCase()),
    ),
  );

  constructor() {
    afterRenderEffect(() => {
      if (this.error() && !this.busy() && document.activeElement === document.body) {
        this.nameField().nativeElement.focus();
      }
    });
  }

  protected navigate(event: KeyboardEvent, group: HTMLElement, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const buttons = Array.from(group.querySelectorAll('button'));
    const columns = buttons.findIndex((button) => button.offsetTop !== buttons[0]?.offsetTop);
    const step = columns > 0 ? columns : 1;
    const target: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index - step,
      ArrowDown: index + step,
      Home: 0,
      End: buttons.length - 1,
    };
    const next = target[event.key];
    if (typeof next !== 'number') return;
    event.preventDefault();
    buttons[(next + buttons.length) % buttons.length]?.focus();
  }
  protected submit() {
    const { name, icon, color } = this.form().getRawValue();
    if (this.busy() || !name.trim() || this.form().invalid) return;
    this.saved.emit({ name: name.trim(), icon, color: color.toUpperCase() });
  }
}
