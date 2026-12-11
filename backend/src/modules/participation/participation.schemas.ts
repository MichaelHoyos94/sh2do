import { z } from 'zod';

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;
const MAX_INT = 2_147_483_647; // el id es INT en MySQL
const cursorMessage = 'El cursor no es válido.';
const limitMessage = `El límite debe ser un entero entre 1 y ${MAX_PAGE_SIZE}.`;

export const rsvpResponseSchema = z.enum(['going', 'not_going'], {
  error: 'Elige «Voy» o «No voy».',
});
export type RsvpResponse = z.infer<typeof rsvpResponseSchema>;

export const rsvpBodySchema = z.strictObject({ response: rsvpResponseSchema });

export const listParticipantsQuerySchema = z.strictObject({
  response: rsvpResponseSchema.optional(),
  cursor: z
    .string()
    .regex(/^[1-9]\d{0,9}$/, cursorMessage)
    .transform(Number)
    .pipe(z.number().max(MAX_INT, cursorMessage))
    .optional(),
  limit: z
    .string()
    .regex(/^\d+$/, limitMessage)
    .transform(Number)
    .pipe(z.number().min(1, limitMessage).max(MAX_PAGE_SIZE, limitMessage))
    .default(DEFAULT_PAGE_SIZE),
});
export type ListParticipantsQuery = z.output<typeof listParticipantsQuerySchema>;

export interface MyRsvpDto {
  response: RsvpResponse | null;
  respondedAt: string | null;
  isCreator: boolean;
}
