import { z } from 'zod';

/** Token de 32 bytes en base64url (`generateToken`): 43 caracteres. */
export const shareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
