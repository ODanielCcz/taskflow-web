import { Component, computed, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { CommandPalette, Command } from '../organisms/command-palette';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Brand } from '../atoms/brand';
import { Session } from '../../core/session';
import { Ui } from '../../core/ui';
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
  template: ` <header class="bar">
      <div class="brand-group">
        <button
          type="button"
          class="icon"
          aria-controls="sections"
          [attr.aria-expanded]="ui.expanded()"
          [attr.aria-label]="ui.expanded() ? 'Contraer menú' : 'Expandir menú'"
          [title]="ui.expanded() ? 'Contraer menú' : 'Expandir menú'"
          (click)="ui.toggleNavigation()"
        >
          <svg lucidePanelLeft></svg></button
        ><a routerLink="/hoy"><app-brand /></a>
      </div>
      @if (searchable()) {
        <div class="finder">
          <svg lucideSearch></svg
          ><input
            #search
            [value]="searchText()"
            type="search"
            maxlength="250"
            aria-label="Buscar en esta vista"
            placeholder="Buscar tareas, etiquetas o categorías…"
            (input)="query.emit(search.value)"
          /><button
            class="command-key"
            aria-label="Abrir paleta de comandos"
            title="Comandos (Ctrl K)"
            (click)="palette.show()"
          >
            Ctrl K
          </button>
        </div>
      } @else {
        <button class="command-key" aria-label="Abrir paleta de comandos" (click)="palette.show()">
          Ctrl K
        </button>
      }
      <app-command-palette
        #palette
        (termChange)="paletteQuery.emit($event)"
        [commands]="commands()"
      />
      <button
        [cdkMenuTriggerFor]="profile"
        class="profile flex items-center gap-2"
        aria-label="Menú de cuenta"
      >
        <b class="rounded-full bg-mint text-ink p-2">{{
          session.profile()?.name?.slice(0, 2)?.toUpperCase()
        }}</b><span class="hidden md:block truncate max-w-36">{{ session.profile()?.name }}</span
        ><svg lucideChevronDown class="size-4"></svg>
      </button>
      <ng-template #profile
        ><div cdkMenu class="action-menu" aria-label="Cuenta">
          <a cdkMenuItem routerLink="/cuenta"><svg lucideUser></svg>Mi cuenta</a>
          <button cdkMenuItem (cdkMenuItemTriggered)="ui.theme()">
            @if (ui.light()) {
              <svg lucideMoon></svg>Modo oscuro
            } @else {
              <svg lucideSun></svg>Modo claro
            }
          </button>
          <hr />
          <button cdkMenuItem (cdkMenuItemTriggered)="session.logout()">
            <svg lucideLogOut></svg>Salir
          </button>
        </div></ng-template
      >
    </header>
    <div class="frame">
      <nav id="sections" [class.expanded]="ui.expanded()" aria-label="Principal">
        @for (link of links; track link[0]) {
          <a
            [routerLink]="'/' + link[0]"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            [title]="link[1]"
            [attr.aria-label]="link[1]"
            class="icon"
            ><svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linejoin="round"
            >
              <path [attr.d]="link[2]" />
            </svg>
            @if (ui.expanded()) {
              <span>{{ link[1] }}</span>
              @if (counts()[link[0]] !== undefined) {
                <b class="nav-count">{{ counts()[link[0]] }}</b>
              }
            }
          </a>
        }
        <button class="icon" title="Cambiar tema" aria-label="Cambiar tema" (click)="ui.theme()">
          <svg lucideSun></svg>
          @if (ui.expanded()) {
            <span>Cambiar tema</span>
          }
        </button>
      </nav>
      <main class="min-w-0 flex-1"><ng-content /></main>
    </div>`,
})
export class Shell {
  protected session = inject(Session);
  protected ui = inject(Ui);
  counts = input<Record<string, number | undefined>>({});
  searchable = input(true);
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
            label: 'Buscar en esta vista',
            group: 'Acción',
            run: () => this.search()?.nativeElement.focus(),
          },
        ]
      : []),
    ...this.links.map(([path, label]) => ({
      label,
      group: 'Ir a',
      run: () => void this.router.navigateByUrl('/' + path),
    })),
    {
      label: this.ui.light() ? 'Usar modo oscuro' : 'Usar modo claro',
      group: 'Tema',
      run: () => this.ui.theme(),
    },
    ...this.extras().filter((c) => c.group === 'Tarea'),
  ]);
  launch(e: Event) {
    e.preventDefault();
    if (!document.querySelector('dialog[open]')) this.palette().show();
  }
  protected links = [
    ['hoy', 'Hoy', 'M3 10L12 3L21 10V21H15V14H9V21H3Z'],
    ['tareas', 'Mis tareas', 'M3 5H6M9 5H21M3 12H6M9 12H21M3 19H6M9 19H21'],
    ['proximas', 'Próximas', 'M5 5L12 12L5 19M13 5L20 12L13 19'],
    ['completadas', 'Completadas', 'M3 12L9 18L21 5'],
    ['tablero', 'Tablero', 'M3 4H8V16H3ZM11 4H15V20H11ZM18 4H22V12H18Z'],
    ['calendario', 'Calendario', 'M3 5H21V21H3ZM3 10H21M8 2V7M16 2V7'],
    ['estadisticas', 'Estadísticas', 'M4 20V11M12 20V4M20 20V8'],
    ['papelera', 'Papelera', 'M2 6H22M9 3H15M5 6L6 21H18L19 6M10 10V17M14 10V17'],
    ['cuenta', 'Cuenta', 'M12 3A4 4 0 1 0 12.1 3ZM3 21Q3 8 12 14Q21 8 21 21Z'],
  ];
}
