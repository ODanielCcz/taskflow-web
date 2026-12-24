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
