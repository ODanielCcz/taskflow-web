import { accessModes } from '@features/auth/application/access-modes';
import { screens } from '@features/auth/presentation/screens';
import { titles, views } from '@core/navigation';
import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { Session } from '@core/session';
import { Preferences } from '@core/preferences';

const privatePage: CanActivateFn = async (route) => {
  const router = inject(Router);
  const preferences = inject(Preferences);
  const session = inject(Session);
  if (!(await session.restore())) return router.parseUrl('/login');
  const owner = session.owner;
  const prefs = await preferences.load();
  if (!owner || session.owner !== owner) return router.parseUrl('/login');
  return route.routeConfig?.path === 'inicio' ? router.parseUrl('/' + prefs.initialView) : true;
};
export const routes: Routes = [
  {
    path: 'diseno',
    title: 'Componentes · TaskFlow',
    loadComponent: () =>
      import('@features/design/presentation/pages/design-page').then((m) => m.DesignPage),
  },
  {
    path: 'diseno/hoy',
    title: 'Muestra de tareas · TaskFlow',
    loadComponent: () =>
      import('@features/design/presentation/pages/today-page').then((m) => m.TodayPage),
  },
  ...accessModes.map((mode) => ({
    path: mode,
    data: { mode },
    title: screens[mode].title + ' · TaskFlow',
    loadComponent: () =>
      import('@features/auth/presentation/pages/auth-page').then((m) => m.AuthPage),
  })),
  {
    path: 'cuenta',
    canActivate: [privatePage],
    title: 'Cuenta · TaskFlow',
    loadComponent: () =>
      import('@features/account/presentation/pages/account-page').then((m) => m.AccountPage),
  },
  {
    path: 'inicio',
    canActivate: [privatePage],
    children: [],
  },
  {
    path: 'proyectos',
    canActivate: [privatePage],
    title: 'Proyectos · TaskFlow',
    loadComponent: () =>
      import('@features/projects/presentation/pages/projects-page').then((m) => m.ProjectsPage),
  },
  {
    path: 'etiquetas',
    canActivate: [privatePage],
    title: 'Etiquetas · TaskFlow',
    loadComponent: () =>
      import('@features/labels/presentation/pages/labels-page').then((m) => m.LabelsPage),
  },
  {
    path: 'historial',
    canActivate: [privatePage],
    title: 'Historial · TaskFlow',
    loadComponent: () =>
      import('@features/activity/presentation/pages/activity-page').then((m) => m.ActivityPage),
  },
  ...views.map((view) => ({
    path: view,
    data: { view },
    canActivate: [privatePage],
    title: 'TaskFlow · ' + titles[view],
    loadComponent: () => import('@features/tasks/presentation/pages/desk').then((m) => m.Desk),
  })),
  { path: '**', redirectTo: 'inicio' },
];
