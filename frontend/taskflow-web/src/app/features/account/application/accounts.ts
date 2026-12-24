export interface Settings {
  email: string;
  verified: boolean;
  role: string;
}

export interface Device {
  id: string;
  expiresAt: string;
}

export abstract class Accounts {
  abstract settings(): Promise<Settings>;
  abstract sessions(): Promise<Device[]>;
  abstract revoke(id?: string): Promise<void>;
  abstract verify(): Promise<void>;
  abstract rename(id: string, name: string, currentPassword: string): Promise<void>;
  abstract change(currentPassword: string, newPassword: string): Promise<void>;
  abstract delete(currentPassword: string): Promise<void>;
}
