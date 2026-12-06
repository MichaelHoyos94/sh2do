import { z } from 'zod';
import type { User } from '../../generated/prisma/client.js';

/** DTO de salida: el hash de la contraseña nunca sale de aquí. */
export interface UserDto {
  id: number;
  displayName: string;
  email: string;
  emailVerified: boolean;
  timezone: string;
}

export interface UserPreferencesDto {
  emailRemindersEnabled: boolean;
}

export const updatePreferencesSchema = z.strictObject({
  emailRemindersEnabled: z.boolean({
    error: 'Indica si quieres recibir los recordatorios por correo.',
  }),
});

export const toUserDto = (user: User): UserDto => ({
  id: user.id,
  displayName: user.displayName ?? '',
  email: user.email,
  emailVerified: user.emailVerifiedAt !== null,
  timezone: user.timezone,
});
