import type { Mode } from '../application/access-modes';

export const screens = {
  login: { title: 'Iniciar sesión', action: 'Entrar' },
  registro: { title: 'Crear cuenta', action: 'Crear cuenta' },
  recuperar: { title: 'Recuperar acceso', action: 'Enviar código' },
  restablecer: { title: 'Nueva contraseña', action: 'Guardar contraseña' },
  verificar: { title: 'Verificar correo', action: 'Verificar correo' },
} satisfies Record<Mode, { title: string; action: string }>;
