import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { titles, View, views } from '@core/navigation';
import { PreferenceValues, Theme } from '@core/preferences';

@Component({
  selector: 'app-preference-form',
  imports: [ReactiveFormsModule],
  templateUrl: './preference-form.html',
})
export class PreferenceForm {
  readonly values = input.required<PreferenceValues>();
  readonly saving = input(false);
  readonly unavailable = input(false);
  readonly failure = input(false);
  readonly saved = output<PreferenceValues>();
  readonly retried = output<void>();
  protected readonly opened = signal(false);
  protected readonly views = views;
  protected readonly titles = titles;
  protected readonly device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  protected readonly zones = computed(() => {
    const list = new Set(Intl.supportedValuesOf?.('timeZone') ?? []);
    const current = this.values().timeZone;
    if (current) list.add(current);
    list.add(this.device);
    list.add('UTC');
    return Array.from(list).sort();
  });
  private readonly builder = inject(NonNullableFormBuilder);
  protected readonly form = this.builder.group({
    timeZone: this.builder.control<string | null>(null),
    firstDayOfWeek: this.builder.control<0 | 1>(1),
    initialView: this.builder.control<View>('hoy'),
    theme: this.builder.control<Theme>('dark'),
    inAppNotifications: true,
    emailNotifications: false,
  });

  constructor() {
    // Keep edited fields when updates arrive from a second tab or device.
    effect(() => {
      const values = this.values();
      for (const key of Object.keys(this.form.controls) as (keyof PreferenceValues)[]) {
        const control: AbstractControl = this.form.controls[key];
        if (!control.dirty || control.value === values[key]) control.reset(values[key]);
      }
    });
  }

  protected submit() {
    if (!this.saving() && !this.unavailable()) this.saved.emit(this.form.getRawValue());
  }
}
