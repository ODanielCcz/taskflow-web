import { Component, input, output } from '@angular/core';
import {
  LucideInbox,
  LucideSearchX,
  LucideCalendarDays,
  LucideTrash2,
  LucideCircleCheck,
} from '@lucide/angular';
export interface EmptyCopy {
  title: string;
  description: string;
  action: string;
  icon?: 'search' | 'calendar' | 'trash' | 'check';
}
@Component({
  selector: 'app-empty-state',
  imports: [LucideInbox, LucideSearchX, LucideCalendarDays, LucideTrash2, LucideCircleCheck],
  template: ` <section class="empty-state">
    @switch (copy().icon) {
      @case ('search') {
        <svg lucideSearchX></svg>
      }
      @case ('trash') {
        <svg lucideTrash2></svg>
      }
      @case ('calendar') {
        <svg lucideCalendarDays></svg>
      }
      @case ('check') {
        <svg lucideCircleCheck></svg>
      }
      @default {
        <svg lucideInbox></svg>
      }
    }
    <h2>{{ copy().title }}</h2>
    <p>{{ copy().description }}</p>
    <button class="btn btn-secondary" (click)="activate.emit()">{{ copy().action }}</button>
  </section>`,
})
export class EmptyState {
  copy = input.required<EmptyCopy>();
  activate = output<void>();
}
