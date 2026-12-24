import { FormControl, Validators } from '@angular/forms';

export const passwordHint = 'Usa entre 15 y 128 caracteres.';

export function passwordControl(purpose: 'current' | 'new') {
  const field = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  if (purpose === 'new') {
    field.addValidators(({ value }) => {
      const text: string = value;
      // Match Kotlin's codePointCount without changing the user's password.
      const length = Array.from(text).length;
      return text.trim() && length >= 15 && length <= 128 ? null : { password: true };
    });
  }
  return field;
}
