import { navigation, Destination, focusContent } from '@core/navigation';
import { Component, computed, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { CommandPalette, Command } from '../organisms/command-palette';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Brand } from '../atoms/brand';
import { Session } from '@core/session';
import { Ui } from '@core/ui';
import { CdkMenuModule } from '@angular/cdk/menu';
import {
  LucidePanelLeft,
  LucideChevronDown,
  LucideLogOut,
  LucideMoon,
  LucideSearch,
  LucideSun,
  LucideUser,
} from '@lucide/angular';

@Component({
  selector: 'app-shell',
  imports: [
    LucidePanelLeft,
    CommandPalette,
    CdkMenuModule,
    LucideChevronDown,
    LucideUser,
    LucideMoon,
    Brand,
    RouterLink,
    RouterLinkActive,
    LucideSearch,
    LucideLogOut,
    LucideSun,
  ],
  host: {
    '(document:keydown.control.k)': 'launch($event)',
    '(document:keydown.meta.k)': 'launch($event)',
  },
  templateUrl: './shell.html',
})
export class Shell {
  protected session = inject(Session);
  protected ui = inject(Ui);
  counts = input<Record<string, number | undefined>>({});
  searchable = input(true);
  modalOpen = input(false);
  query = output<string>();
  private search = viewChild<ElementRef<HTMLInputElement>>('search');
  private router = inject(Router);
  private palette = viewChild.required(CommandPalette);
  searchText = input('');
  extras = input<Command[]>([]);
  paletteQuery = output<string>();
  commands = computed<Command[]>(() => [
    ...this.extras().filter((c) => c.group !== 'Tarea'),
    ...(this.searchable()
      ? [
          {
            id: 'search',
            label: 'Buscar en esta vista',
            group: 'Acción',
            run: () => this.search()?.nativeElement.focus(),
          },
        ]
      : []),
    ...this.links.map(({ path, label }) => ({
      id: 'nav-' + path,
      label,
      group: 'Ir a',
      run: () => void this.router.navigateByUrl('/' + path),
    })),
    {
      id: 'theme',
      label: this.ui.light() ? 'Usar modo oscuro' : 'Usar modo claro',
      group: 'Tema',
      run: () => this.ui.theme(),
    },
    ...this.extras().filter((c) => c.group === 'Tarea'),
  ]);
  protected skip(event: Event) {
    event.preventDefault();
    focusContent();
  }

  launch(e: Event) {
    e.preventDefault();
    if (!document.querySelector('dialog[open], [aria-modal="true"]')) this.palette().show();
  }
  protected readonly links = (Object.keys(navigation) as Destination[]).map((path) => ({
    path,
    label: navigation[path],
    icon: icons[path],
  }));
}

const icons: Record<Destination, string> = {
  hoy: 'M3 10L12 3L21 10V21H15V14H9V21H3Z',
  tareas: 'M3 5H6M9 5H21M3 12H6M9 12H21M3 19H6M9 19H21',
  proximas: 'M5 5L12 12L5 19M13 5L20 12L13 19',
  completadas: 'M3 12L9 18L21 5',
  tablero: 'M3 4H8V16H3ZM11 4H15V20H11ZM18 4H22V12H18Z',
  calendario: 'M3 5H21V21H3ZM3 10H21M8 2V7M16 2V7',
  estadisticas: 'M4 20V11M12 20V4M20 20V8',
  papelera: 'M2 6H22M9 3H15M5 6L6 21H18L19 6M10 10V17M14 10V17',
  proyectos: 'M3 5H10L12 8H21V19H3ZM3 10H21',
  etiquetas: 'M3 3H12L22 13L13 22L3 12ZM8 7A1 1 0 1 0 8 9A1 1 0 1 0 8 7',
  historial: 'M3 12A9 9 0 1 1 5 18M3 6V12H9M12 7V12L16 15',
  cuenta: 'M12 3A4 4 0 1 0 12.1 3ZM3 21Q3 8 12 14Q21 8 21 21Z',
};
