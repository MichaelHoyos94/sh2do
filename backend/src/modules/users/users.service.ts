import { Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import { usersRepository } from './users.repository.js';
import { toUserDto, type UserPreferencesDto } from './users.schemas.js';

export const usersService = {
  /** El correo ya llega normalizado (trim + minúsculas). La restricción UNIQUE evita duplicados incluso con peticiones simultáneas. */
  async create(
    data: { email: string; passwordHash: string; displayName: string; timezone: string },
    db?: Db,
  ) {
    try {
      return await usersRepository.create(data, db);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError('EMAIL_ALREADY_REGISTERED', 'Ya existe una cuenta con este correo.');
      }
      throw err;
    }
  },

  findByEmail: (email: string) => usersRepository.findByEmail(email),

  findById: (id: number) => usersRepository.findById(id),

  /** Solo la zona horaria: los demás módulos no necesitan (ni deben recibir) la fila con el hash. */
  async getTimezone(id: number) {
    const user = await usersRepository.findById(id);
    return user?.timezone ?? null;
  },

  /** Nombres visibles por id, sin ningún otro dato del usuario. */
  async getDisplayNames(userIds: number[]) {
    const users = await usersRepository.findDisplayNames(userIds);
    return new Map(users.map((u) => [u.id, u.displayName]));
  },

  /** Destinatarios de un aviso de plan (STD-26): sin el hash ni la preferencia de correos. */
  async getRecipients(userIds: number[], db?: Db) {
    const users = await usersRepository.findByIds(userIds, db);
    return users.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName ?? '',
      timezone: u.timezone,
    }));
  },

  /** Lo que necesita un aviso de recordatorio: sin el hash. Sin fila de preferencias, los correos están activos (R-02). */
  async getReminderRecipient(userId: number, db?: Db) {
    const user = await usersRepository.findById(userId, db);
    if (!user) return null;
    return {
      email: user.email,
      displayName: user.displayName ?? '',
      timezone: user.timezone,
      emailRemindersEnabled: (await usersRepository.findEmailRemindersEnabled(userId, db)) ?? true,
    };
  },

  updatePassword: (id: number, passwordHash: string, db?: Db) =>
    usersRepository.updatePassword(id, passwordHash, db),

  markEmailVerified: (id: number, at: Date, db?: Db) =>
    usersRepository.markEmailVerified(id, at, db),

  /** Sin fila de preferencias, los correos de recordatorio están activos y no se escribe nada (R-02). */
  async getPreferences(userId: number): Promise<UserPreferencesDto> {
    return {
      emailRemindersEnabled: (await usersRepository.findEmailRemindersEnabled(userId)) ?? true,
    };
  },

  async updatePreferences(
    userId: number,
    { emailRemindersEnabled }: UserPreferencesDto,
  ): Promise<UserPreferencesDto> {
    const save = () => usersRepository.upsertEmailRemindersEnabled(userId, emailRemindersEnabled);
    try {
      return { emailRemindersEnabled: await save() };
    } catch (err) {
      // En MySQL el upsert de Prisma lee y luego inserta: si otra petición creó la fila entre medias,
      // el INSERT choca con `uq_user_preferences_user` (P2002) y el reintento ya actualiza.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return { emailRemindersEnabled: await save() };
      }
      throw err;
    }
  },

  /** Usuario de la sesión actual; si ya no existe, la sesión deja de ser válida. */
  async getCurrent(userId: number) {
    const user = await usersRepository.findById(userId);
    if (!user) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
    return toUserDto(user);
  },
};
