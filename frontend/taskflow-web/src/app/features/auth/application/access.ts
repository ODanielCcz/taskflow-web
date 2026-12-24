export interface AccessFields {
  name: string;
  email: string;
  password: string;
  code: string;
}

export abstract class AccessApi {
  abstract register(name: string, email: string, password: string): Promise<void>;
  abstract recover(email: string): Promise<void>;
  abstract reset(code: string, newPassword: string): Promise<void>;
  abstract verify(code: string): Promise<void>;
}
