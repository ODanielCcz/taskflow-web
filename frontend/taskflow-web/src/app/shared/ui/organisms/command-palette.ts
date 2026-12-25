import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { LucideSearch, LucideArrowUpRight } from '@lucide/angular';
export interface Command {
  id: string;
  label: string;
  group: string;
  run: () => void;
  keywords?: string;
}
function fold(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}
@Component({
  selector: 'app-command-palette',
  imports: [LucideSearch, LucideArrowUpRight],
  template: ` <dialog
    #modal
    class="palette"
    aria-label="Paleta de comandos"
    closedby="any"
    (close)="opened.set(modal.open); termChange.emit('')"
  >
    <div class="palette-search">
      <svg lucideSearch></svg>
      <input
        #field
        role="combobox"
        aria-label="Buscar comandos o tareas"
        aria-autocomplete="list"
        [attr.aria-expanded]="matches().length > 0"
        aria-controls="commands"
        [attr.aria-activedescendant]="activeDescendant()"
        placeholder="Comandos o tareas…"
        autocomplete="off"
        [value]="term()"
        (input)="filter(field.value)"
        (keydown)="key($event)"
      />
      <button
        type="button"
        (click)="modal.close()"
        aria-label="Cerrar paleta con Esc"
        aria-keyshortcuts="Escape"
      >
        Esc
      </button>
    </div>
    <div role="listbox" aria-label="Comandos" id="commands" #list [hidden]="!matches().length">
      @for (cmd of matches(); track cmd.id) {
        <button
          type="button"
          role="option"
          tabindex="-1"
          [id]="'command-' + cmd.id"
          [attr.aria-selected]="cmd === active()"
          (pointermove)="point(cmd)"
          (mousedown)="$event.preventDefault()"
          (click)="choose(cmd)"
        >
          <svg lucideArrowUpRight></svg><span>{{ cmd.label }}</span
          ><small>{{ cmd.group }}</small>
        </button>
      }
    </div>
    <p role="status" aria-live="polite" aria-atomic="true" class="sr-only">
      {{ announcement() }}
    </p>
    @if (!matches().length) {
      <p class="palette-empty p-6 text-muted" aria-hidden="true">{{ resultLabel() }}</p>
    }
    <p class="palette-help">↑ ↓ Elegir · Enter Ejecutar · Esc Cerrar</p>
  </dialog>`,
})
export class CommandPalette {
  termChange = output<string>();
  commands = input.required<Command[]>();
  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  private field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private list = viewChild.required<ElementRef<HTMLElement>>('list');
  opened = signal(false);
  term = signal('');
  private readonly selection = signal<{ id: string; keyboard: boolean } | null>(null);
  matches = computed(() => {
    if (!this.opened()) return [];
    const words = fold(this.term()).split(/\s+/);
    return this.commands()
      .filter((c) => {
        const text = fold([c.label, c.keywords, c.group].join(' '));
        return words.every((word) => text.includes(word));
      })
      .slice(0, 60);
  });
  // Remote suggestions can be inserted before the command chosen with the arrows.
  protected readonly active = computed(() => {
    const commands = this.matches();
    const id = this.selection()?.id;
    return commands.find((cmd) => cmd.id === id) ?? commands[0];
  });
  protected readonly activeDescendant = computed(() => {
    const command = this.active();
    return command ? 'command-' + command.id : null;
  });

  constructor() {
    afterRenderEffect(() => {
      if (!this.selection()?.keyboard || !this.matches().length) return;
      this.list()
        .nativeElement.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  protected point(cmd: Command) {
    this.selection.set({ id: cmd.id, keyboard: false });
  }

  protected readonly resultLabel = computed(() => {
    if (!this.opened()) return '';
    const total = this.matches().length;
    if (!total) return 'Sin coincidencias. Prueba con «Hoy» o «Cuenta».';
    return total === 1 ? '1 resultado.' : total + ' resultados.';
  });
  // Let assistive technology finish announcing the combobox state before the result.
  protected readonly announcement = toSignal(
    toObservable(this.resultLabel).pipe(debounceTime(180)),
  );
  show() {
    this.filter('');
    this.opened.set(true);
    this.dialog().nativeElement.showModal();
    this.field().nativeElement.focus();
  }
  filter(value: string) {
    this.termChange.emit(value);
    this.term.set(value);
    this.selection.set(null);
    this.list().nativeElement.scrollTop = 0;
  }
  choose(cmd: Command) {
    this.dialog().nativeElement.close();
    cmd.run();
  }
  key(event: KeyboardEvent) {
    const current = this.active();
    if (event.isComposing || !current) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.choose(current);
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const commands = this.matches();
    const n = commands.length;
    const index = commands.indexOf(current);
    const next = commands[(index + (event.key === 'ArrowDown' ? 1 : -1) + n) % n];
    if (next) this.selection.set({ id: next.id, keyboard: true });
  }
}
