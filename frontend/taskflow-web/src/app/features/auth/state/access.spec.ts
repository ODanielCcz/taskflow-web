import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { Profile, Session } from '@core/session';
import { accessProviders } from '../providers';
import { Access } from './access';

const fields = {
  name: ' Ana ',
  email: ' ana@example.org ',
  code: ' code ',
  password: ' password for the test ',
};

function setup() {
  const session = {
    profile: signal<Profile | null>(null),
    login: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn(),
  };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: Session, useValue: session },
      ...accessProviders,
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  return {
    session,
    navigate,
    access: TestBed.inject(Access),
    http: TestBed.inject(HttpTestingController),
  };
}

afterEach(() => TestBed.inject(HttpTestingController).verify());

it('registro e inicio conservan los espacios de la contraseña y limpian los campos de texto', async () => {
  const { access, session, navigate, http } = setup();
  const registration = access.submit('registro', fields);
  const request = http.expectOne({ method: 'POST', url: '/api/auth/register' });
  expect(request.request.body).toEqual({
    name: 'Ana',
    email: 'ana@example.org',
    password: fields.password,
  });
  request.flush({ id: '1' }, { status: 201, statusText: 'Created' });
  await registration;
  expect(navigate).toHaveBeenCalledWith('/login');
  await access.submit('login', fields);
  expect(session.login).toHaveBeenCalledWith('ana@example.org', fields.password);
  expect(navigate).toHaveBeenCalledWith('/inicio');
});

it('recuperación y restablecimiento envían solo los datos de cada paso', async () => {
  const { access, session, navigate, http } = setup();
  const recovery = access.submit('recuperar', fields);
  const first = http.expectOne({ method: 'POST', url: '/api/auth/recovery' });
  expect(first.request.body).toEqual({ email: 'ana@example.org' });
  first.flush(null, { status: 202, statusText: 'Accepted' });
  await recovery;
  expect(navigate).toHaveBeenCalledWith('/restablecer');
  const reset = access.submit('restablecer', fields);
  const second = http.expectOne({ method: 'POST', url: '/api/auth/reset' });
  expect(second.request.body).toEqual({ code: 'code', newPassword: fields.password });
  expect(session.clear).not.toHaveBeenCalled();
  second.flush(null, { status: 204, statusText: 'No Content' });
  await reset;
  expect(session.clear).toHaveBeenCalledOnce();
});

it('al verificar el correo con sesión activa vuelve a la cuenta', async () => {
  const { access, session, navigate, http } = setup();
  session.profile.set({ id: '1', name: 'Ana' });
  const verification = access.submit('verificar', fields);
  const request = http.expectOne({ method: 'POST', url: '/api/auth/verify' });
  expect(request.request.body).toEqual({ code: 'code' });
  request.flush(null, { status: 204, statusText: 'No Content' });
  await verification;
  expect(navigate).toHaveBeenCalledWith('/cuenta');
});
