import { passwordControl } from './password';

it('valida las contraseñas nuevas por puntos de código, igual que la API', () => {
  const field = passwordControl('new');
  for (const [value, valid] of [
    [' ', false],
    [' '.repeat(16), false],
    ['💬'.repeat(14), false],
    ['💬'.repeat(15), true],
    ['💬'.repeat(128), true],
    ['a'.repeat(129), false],
  ] as const) {
    field.setValue(value);
    expect(field.valid).toBe(valid);
  }
});

it('la contraseña actual conserva espacios y no se valida como nueva', () => {
  const field = passwordControl('current');
  expect(field.valid).toBe(false);
  field.setValue(' prueba ');
  expect(field.value).toBe(' prueba ');
  expect(field.valid).toBe(true);
});
