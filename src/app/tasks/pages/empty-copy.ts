import { EmptyCopy } from '../../shared/molecules/empty-state';
import { View } from './presentation';
export const noMatches: EmptyCopy = {
  title: 'Sin coincidencias',
  description: 'Prueba con otro término o quita los filtros de esta vista.',
  action: 'Limpiar filtros',
  icon: 'search',
};
export const emptyCopy: Record<View, EmptyCopy> = {
  hoy: {
    title: 'Tu día está libre',
    description: 'No hay tareas para hoy ni pendientes vencidas.',
    action: 'Planificar una tarea',
    icon: 'check',
  },
  tareas: {
    title: 'Empieza con una tarea',
    description: 'Añade un título y organiza el resto cuando quieras.',
    action: 'Crear mi primera tarea',
  },
  proximas: {
    title: 'Sin tareas próximas',
    description: 'Las tareas con vencimiento después de hoy aparecerán aquí.',
    action: 'Planificar para mañana',
    icon: 'calendar',
  },
  completadas: {
    title: 'Aún no hay tareas completadas',
    description: 'Marca una tarea como completada para verla aquí.',
    action: 'Ver mis tareas',
    icon: 'check',
  },
  calendario: {
    title: 'Día sin tareas',
    description: 'Elige otra fecha o programa una tarea para este día.',
    action: 'Crear para esta fecha',
    icon: 'calendar',
  },
  tablero: {
    title: 'Tu tablero está vacío',
    description: 'Crea una tarea y arrástrala entre columnas para cambiar su prioridad.',
    action: 'Crear tarea',
  },
  estadisticas: {
    title: 'Aún no hay actividad',
    description: 'Aquí verás el progreso y la distribución de tus tareas.',
    action: 'Crear tarea',
  },
  papelera: {
    title: 'Papelera vacía',
    description: 'Las tareas que elimines se podrán restaurar desde aquí.',
    action: 'Ver mis tareas',
    icon: 'trash',
  },
};
