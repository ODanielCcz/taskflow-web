import { Component, computed, input } from '@angular/core';

export const catalogIcons = [
  {
    name: 'folder',
    label: 'Carpeta',
    path: 'M3 6Q3 4 5 4H10L13 7H19Q21 7 21 9V18Q21 20 19 20H5Q3 20 3 18Z',
  },
  {
    name: 'book',
    label: 'Libro',
    path: 'M5 20V5Q5 3 7 3H19V21H7Q5 21 5 19Q5 17 7 17H19M9 7H15M9 11H13',
  },
  { name: 'home', label: 'Casa', path: 'M3 10L12 3L21 10V21H15V14H9V21H3Z' },
  { name: 'briefcase', label: 'Trabajo', path: 'M3 7H21V20H3ZM8 7V4H16V7M3 12H21M12 11V14' },
  {
    name: 'star',
    label: 'Estrella',
    path: 'M12 2L15 9L22 10L17 15L18 22L12 18L6 22L7 15L2 10L9 9Z',
  },
  {
    name: 'heart',
    label: 'Corazón',
    path: 'M12 21L4 13A5.5 5.5 0 1 1 12 5.4A5.5 5.5 0 1 1 20 13Z',
  },
] as const;

@Component({
  selector: 'app-catalog-mark',
  host: { 'aria-hidden': 'true', '[style.--hue]': 'color()', '[class.compact]': 'compact()' },
  template: `<svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linejoin="round"
    stroke-linecap="round"
  >
    <path [attr.d]="path()" />
  </svg>`,
  styles: `
    :host {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 2.75rem;
      aspect-ratio: 1;
      border-radius: 12px;
      background: color-mix(in srgb, var(--hue) 16%, var(--color-panel));
      color: color-mix(in srgb, var(--hue) 60%, var(--color-paper));
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hue) 35%, transparent);
    }
    svg {
      width: 58%;
    }
    :host.compact {
      width: 1.3rem;
      border-radius: 5px;
    }
    :host.compact svg {
      width: 78%;
    }
  `,
})
export class CatalogMark {
  readonly icon = input('folder');
  readonly color = input('#7DE2B2');
  readonly compact = input(false);
  protected readonly path = computed(
    () => catalogIcons.find((icon) => icon.name === this.icon())?.path ?? catalogIcons[0].path,
  );
}
