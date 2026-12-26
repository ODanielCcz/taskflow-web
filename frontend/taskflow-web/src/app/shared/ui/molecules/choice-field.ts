import { Component, computed, ElementRef, input, output, viewChild } from '@angular/core';

export interface Choice {
  value: string;
  label: string;
  disabled?: boolean;
}

@Component({
  selector: 'app-choice-field',
  template: `
    <label>
      @if (showLabel()) {
        <span>{{ label() }}</span>
      }
      <select
        #control
        class="field"
        [attr.aria-label]="showLabel() ? null : label()"
        [disabled]="disabled()"
        [value]="value()"
        (change)="valueChange.emit(control.value)"
      >
        <option value="" [selected]="!value()">{{ emptyLabel() }}</option>
        @for (choice of options(); track choice.value) {
          <option
            [value]="choice.value"
            [disabled]="!!choice.disabled"
            [selected]="choice.value === value()"
          >
            {{ choice.label }}
          </option>
        }
      </select>
    </label>
  `,
  styles: `
    :host,
    select,
    label {
      display: block;
      min-width: 0;
      max-width: 100%;
    }
    :host {
      overflow-wrap: anywhere;
    }
    select {
      text-overflow: ellipsis;
    }
  `,
})
export class ChoiceField {
  readonly label = input.required<string>();
  readonly emptyLabel = input.required<string>();
  readonly choices = input.required<readonly Choice[]>();
  readonly showLabel = input(false);
  readonly missingLabel = input('');
  readonly disabled = input(false);
  readonly value = input('');
  readonly valueChange = output<string>();
  private readonly control = viewChild.required<ElementRef<HTMLSelectElement>>('control');
  // Keep the selected option mounted across a catalog refresh, even when access is revoked.
  protected readonly options = computed<readonly Choice[]>(() => {
    const value = this.value();
    const choices = this.choices();
    if (!value || choices.some((item) => item.value === value)) return choices;
    const label = this.missingLabel();
    return [{ value, label: label || value, disabled: !!label }, ...choices];
  });

  focus() {
    this.control().nativeElement.focus();
  }
}
