export const accessModes = ['login', 'registro', 'recuperar', 'restablecer', 'verificar'] as const;
export type Mode = (typeof accessModes)[number];
