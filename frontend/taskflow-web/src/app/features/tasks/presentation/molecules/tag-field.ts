import { Component, computed, input, model } from '@angular/core';
import type { LabelIndex } from '@features/labels/domain/label';

let fieldId = 0;
const maxSuggestions = 20;

export function tagNames(value: string) {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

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
    @if (badges().length) {
      <div role="group" aria-label="Etiquetas disponibles" class="flex flex-wrap gap-1 mt-2">
        @for (label of badges(); track label.id) {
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
  readonly labels = input.required<LabelIndex>();
  readonly ownerId = input<string | null>();
  readonly value = model('');
  readonly disabled = input(false);
  protected readonly listId = 'tf-tags-' + ++fieldId;
  private readonly catalog = computed(() => this.labels().forOwner(this.ownerId()));
  protected readonly badges = computed(() => Array.from(this.catalog().values()).slice(0, 8));
  protected readonly tokens = computed(() => tagNames(this.value()));
  private readonly fragment = computed(() => {
    const text = this.value();
    return text.slice(text.lastIndexOf(',') + 1).trim();
  });
  protected readonly suggestions = computed(() => {
    const results: string[] = [];
    const selected = new Set(this.tokens());
    for (const name of this.catalog().keys()) {
      if (selected.has(name) || !this.match(name)) continue;
      results.push(this.complete(name));
      if (results.length === maxSuggestions) break;
    }
    return results;
  });

  private match(name: string) {
    return name.toLocaleLowerCase('es').startsWith(this.fragment().toLocaleLowerCase('es'));
  }
  private complete(name: string) {
    const prefix = this.tokens().slice();
    if (this.fragment() && this.match(name) && !this.catalog().has(this.fragment())) prefix.pop();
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
