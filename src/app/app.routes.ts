import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { Session } from './core/session';

const privatePage: CanActivateFn = () => {
  const router = inject(Router);
  return inject(Session)
    .restore()
    .then((active) => active || router.parseUrl('/login'));
};
export const routes: Routes = [
  { path: 'diseno', loadComponent: () => import('./design/design-page').then((m) => m.DesignPage) },
  {
    path: 'diseno/hoy',
    loadComponent: () => import('./tasks/pages/today-page').then((m) => m.TodayPage),
  },
  ...['login', 'registro', 'recuperar', 'restablecer', 'verificar'].map((mode) => ({
    path: mode,
    data: { mode },
    title: 'TaskFlow · Acceso',
    loadComponent: () => import('./auth/auth-page').then((m) => m.AuthPage),
  })),
  {
    path: 'cuenta',
    canActivate: [privatePage],
    title: 'Cuenta · TaskFlow',
    loadComponent: () => import('./account/account-page').then((m) => m.AccountPage),
  },
  ...[
    'hoy',
    'tareas',
    'proximas',
    'completadas',
    'tablero',
    'calendario',
    'estadisticas',
    'papelera',
  ].map((view) => ({
    path: view,
    data: { view },
    canActivate: [privatePage],
    title: 'TaskFlow · ' + view,
    loadComponent: () => import('./tasks/pages/desk').then((m) => m.Desk),
  })),
  { path: '**', redirectTo: 'hoy' },
];
