import { Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { LucideSearch, LucideArrowUpRight } from '@lucide/angular';
export interface Command {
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
        aria-label="Buscar comandos"
        aria-autocomplete="list"
        aria-expanded="true"
        aria-controls="commands"
        [attr.aria-activedescendant]="matches().length ? 'command-' + index() : null"
        placeholder="Buscar comandos o tareas…"
        autocomplete="off"
        [value]="term()"
        (input)="filter(field.value)"
        (keydown)="key($event)"
      />
      <button type="button" (click)="modal.close()" aria-label="Cerrar paleta">Esc</button>
    </div>
    <div role="listbox" aria-label="Comandos" id="commands" #list>
      @for (cmd of matches(); track cmd; let i = $index) {
        <button
          type="button"
          role="option"
          tabindex="-1"
          [id]="'command-' + i"
          [attr.aria-selected]="i === index()"
          (pointermove)="index.set(i)"
          (mousedown)="$event.preventDefault()"
          (click)="choose(cmd)"
        >
          <svg lucideArrowUpRight></svg><span>{{ cmd.label }}</span
          ><small>{{ cmd.group }}</small>
        </button>
      } @empty {
        <p class="p-6 text-muted">Sin coincidencias. Prueba con «Hoy» o «Cuenta».</p>
      }
    </div>
    <footer>↑ ↓ Seleccionar · Enter Ejecutar · Esc Cerrar</footer>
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
  index = signal(0);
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
  show() {
    this.filter('');
    this.opened.set(true);
    this.dialog().nativeElement.showModal();
    this.field().nativeElement.focus();
  }
  filter(value: string) {
    this.termChange.emit(value);
    this.term.set(value);
    this.index.set(0);
    this.list().nativeElement.scrollTop = 0;
  }
  choose(cmd: Command) {
    this.dialog().nativeElement.close();
    cmd.run();
  }
  key(event: KeyboardEvent) {
    const n = this.matches().length;
    if (event.isComposing || !n) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const cmd = this.matches()[this.index()];
      if (cmd) this.choose(cmd);
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    this.index.update((i) => (i + (event.key === 'ArrowDown' ? 1 : -1) + n) % n);
    this.list().nativeElement.children[this.index()]?.scrollIntoView({ block: 'nearest' });
  }
}
