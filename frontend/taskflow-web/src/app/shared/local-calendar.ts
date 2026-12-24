import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
} from '@angular/core';
import { Preferences } from '@core/preferences';

function zoneForDisplay(value: string | null, device: string) {
  if (value) {
    try {
      return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
    } catch {
      // Older browsers can lack a recently added IANA zone.
    }
  }
  return device;
}

function civilTime(format: Intl.DateTimeFormat, timestamp: number) {
  const parts = format.formatToParts(timestamp);
  const field = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const date = [field('year').padStart(4, '0'), field('month'), field('day')].join('-');
  return { date, hour: field('hour'), minute: field('minute') };
}

function dayAt(format: Intl.DateTimeFormat, timestamp: number) {
  return civilTime(format, timestamp).date;
}

// The next local midnight can be 23 or 25 hours away when clocks change.
function nextDay(format: Intl.DateTimeFormat, now: number) {
  const day = dayAt(format, now);
  let left = now;
  let right = now + 48 * 3600000;
  while (right - left > 1) {
    const middle = Math.floor((left + right) / 2);
    if (dayAt(format, middle) === day) left = middle;
    else right = middle;
  }
  return right;
}

@Injectable({ providedIn: 'root' })
export class LocalCalendar {
  private readonly preferences = inject(Preferences).value;
  private readonly now = signal(Date.now());
  private readonly device = signal(Intl.DateTimeFormat().resolvedOptions().timeZone);
  readonly timeZone = computed(() => zoneForDisplay(this.preferences().timeZone, this.device()));
  readonly firstDayOfWeek = computed(() => this.preferences().firstDayOfWeek);
  readonly weekDays = computed(() => {
    const names = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'];
    return this.firstDayOfWeek() ? [...names.slice(1), 'Do'] : names;
  });
  private readonly dateFormat = computed(
    () =>
      new Intl.DateTimeFormat('en', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: this.timeZone(),
      }),
  );
  private readonly dateTimeFormat = computed(
    () =>
      new Intl.DateTimeFormat('es-MX', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: this.timeZone(),
      }),
  );
  readonly today = computed(() => dayAt(this.dateFormat(), this.now()));

  dateTimeInput(value: string | Date) {
    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) return '';
    const { date, hour, minute } = civilTime(this.dateTimeFormat(), timestamp);
    return date + 'T' + hour + ':' + minute;
  }

  instant(value: string | Date) {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? this.dateTimeFormat().format(date).replace(',', '')
      : '';
  }

  constructor() {
    const document = inject(DOCUMENT);
    let timer: ReturnType<typeof setTimeout>;
    const sync = () => {
      clearTimeout(timer);
      this.device.set(Intl.DateTimeFormat().resolvedOptions().timeZone);
      const now = Date.now();
      this.now.set(now);
      timer = setTimeout(sync, Math.max(1, nextDay(this.dateFormat(), now) - Date.now()));
    };
    let zone = this.timeZone();
    sync();
    effect(() => {
      const next = this.timeZone();
      if (zone !== next) {
        zone = next;
        untracked(sync);
      }
    });
    document.addEventListener('visibilitychange', sync);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', sync);
    });
  }
}
