import { Component, computed, input, model } from '@angular/core';
import { Label } from '@features/labels/domain/label';

let fieldId = 0;
@Component({
  selector: 'app-tag-field',
  template: `
    <label
      >Etiquetas separadas por comas
      <input
        class="field"
        name="tags"
        #editor
        [attr.list]="listId"
        [value]="value()"
        [disabled]="disabled()"
        (input)="value.set(editor.value)"
        autocomplete="off"
      />
    </label>
    <datalist [id]="listId">
      @for (option of suggestions(); track option) {
        <option [value]="option"></option>
      }
    </datalist>
    @if (catalog().length) {
      <div role="group" aria-label="Etiquetas disponibles" class="flex flex-wrap gap-1 mt-2">
        @for (label of catalog().slice(0, 8); track label.id) {
          <button
            type="button"
            class="badge"
            [disabled]="disabled()"
            [attr.aria-pressed]="tokens().includes(label.name)"
            (click)="toggle(label.name)"
          >
            <span [style.background]="label.color"></span>{{ label.name }}
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .badge {
      display: inline-flex;
      max-width: 100%;
      align-items: center;
      gap: 0.4rem;
      min-height: 2rem;
      overflow-wrap: anywhere;
    }
    span {
      flex: none;
      width: 0.55rem;
      height: 0.55rem;
      border-radius: 50%;
      outline: 1px solid var(--color-control);
    }
    button:hover,
    button[aria-pressed='true'] {
      border-color: var(--color-mint);
      color: var(--color-paper);
    }
    button[aria-pressed='true']::after {
      content: '✓';
      color: var(--color-mint);
    }
  `,
})
export class TagField {
  readonly labels = input<readonly Label[]>([]);
  readonly ownerId = input<string | null>();
  readonly value = model('');
  readonly disabled = input(false);
  protected readonly listId = 'tf-tags-' + ++fieldId;
  protected readonly catalog = computed(() =>
    this.labels().filter((label) =>
      this.ownerId() ? label.ownerId === this.ownerId() : label.mine,
    ),
  );
  protected readonly tokens = computed(() =>
    this.value()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  );
  private readonly fragment = computed(() => this.value().split(',').at(-1)?.trim() ?? '');
  protected readonly suggestions = computed(() =>
    this.catalog()
      .filter((label) => !this.tokens().includes(label.name) && this.match(label.name))
      .map((label) => this.complete(label.name)),
  );

  private match(name: string) {
    return name.toLocaleLowerCase('es').startsWith(this.fragment().toLocaleLowerCase('es'));
  }
  private complete(name: string) {
    const prefix = this.tokens().slice();
    if (
      this.fragment() &&
      this.match(name) &&
      !this.catalog().some((l) => l.name === this.fragment())
    )
      prefix.pop();
    return [...prefix, name].join(', ');
  }
  protected toggle(name: string) {
    this.value.set(
      this.tokens().includes(name)
        ? this.tokens()
            .filter((t) => t !== name)
            .join(', ')
        : this.complete(name),
    );
  }
}
