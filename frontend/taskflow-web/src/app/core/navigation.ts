export const titles = {
  hoy: 'Hoy',
  tareas: 'Mis tareas',
  proximas: 'Próximas',
  completadas: 'Completadas',
  tablero: 'Tablero',
  calendario: 'Calendario',
  estadisticas: 'Estadísticas',
  papelera: 'Papelera',
};
export type View = keyof typeof titles;

export const views = Object.keys(titles) as View[];
export const navigation = {
  ...titles,
  proyectos: 'Proyectos',
  etiquetas: 'Etiquetas',
  historial: 'Historial',
  cuenta: 'Cuenta',
};
export type Destination = keyof typeof navigation;

/** Start after the repeated navigation without adding a stop to the regular tab order. */
export function focusContent() {
  const heading = document.querySelector<HTMLElement>('main h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
}
