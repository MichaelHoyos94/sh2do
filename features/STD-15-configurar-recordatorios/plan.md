# STD-15 — Configurar mis recordatorios · Plan de implementación

> **Spec:** STD-15 en Jira (épica STD-4), refinada el 04-12-2026 · **Backlog:** US-006
> **Depende de:** STD-8 (módulo `tasks`, `task_occurrences.scheduled_at_utc`), STD-9 (estado y `completed_at`).
> **Estado del plan:** aprobado el 04-12-2026.

---

## 1. Objetivo

Que el usuario configure hasta 3 recordatorios por pendiente (15 min, 1 hora, 1 día o una anticipación personalizada), vea cuándo le avisará cada uno, y que esos instantes queden **programados en MySQL** y se recalculen solos cuando cambian la fecha, la hora o el estado del pendiente. STD-16 tomará esa programación para enviar los avisos.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| `GET` y `PUT /tasks/{taskId}/reminders` (conjunto completo, máx. 3) | **Enviar** avisos: jobs de BullMQ, notificaciones internas, correos y reconciliación (STD-16) |
| Tablas `reminder_settings` y `scheduled_reminders` (migración) | Recordatorios por serie u ocurrencia de una recurrencia (STD-12 a STD-14: aún no existen recurrencias) |
| Cálculo del instante de cada recordatorio y su programación durable (`scheduled_reminders` en `pending`) | Recordatorios de planes (STD-25) |
| Recalcular al editar fecha u hora, al quitarlas y al cambiar el estado | Preferencia de correos de recordatorio (STD-17) |
| Sección "Recordatorios" en el detalle y página "Recordatorios" para configurarlos | Configurar recordatorios desde el formulario de crear o editar el pendiente · Ver recordatorios en la lista |

## 3. Decisiones del refinamiento

Están también en la sección "Refinamiento" de STD-15 en Jira.

| # | Decisión |
|---|---|
| R-01 | **Solo pendientes simples (ocurrencia 0).** RN-REM-1 también habla de series y ocurrencias, pero las recurrencias aún no existen (STD-12 a STD-14). El modelo ya lo prevé: los recordatorios del pendiente se guardan con `reminder_settings.task_id` (la "plantilla"), y la ocurrencia los usa mientras `reminders_overridden = 0`. STD-13/STD-14 añadirán la sobrescritura por ocurrencia sin cambiar esto. |
| R-02 | **Frontera con STD-16.** STD-15 guarda la configuración (`reminder_settings`) y mantiene al día la **programación durable** (`scheduled_reminders`: una fila `pending` con su `fire_at_utc` por cada aviso futuro). STD-16 crea los jobs de BullMQ a partir de esas filas, los procesa, crea la notificación y el correo, y reconcilia al arrancar. STD-15 **no toca** Redis, BullMQ ni el worker. Del enabler EN-002, STD-15 cubre el registro durable y STD-16 el resto. |
| R-03 | **API: `GET` y `PUT /tasks/{taskId}/reminders`**, como subrecurso del pendiente. `PUT` recibe el **conjunto completo** (`{ reminders: [{ minutesBefore }] }`, `[]` los quita todos), en cualquier orden; la respuesta va de menor a mayor anticipación. El mismo conjunto que ya tiene → `200` sin escribir. No cambia el `updatedAt` del pendiente (los recordatorios no son campos del pendiente). |
| R-04 | **Anticipación en minutos enteros, de 0 a 43 200 (30 días)** (D-07). Predefinidas: 15, 60 y 1440. La personalizada se escribe en minutos, horas o días y el frontend la convierte a minutos. Máximo **3** y sin repetir la misma anticipación. Errores `422`: en `reminders` ("Máximo 3 recordatorios por pendiente." · "No repitas la misma anticipación.") y en `reminders.{i}.minutesBefore` ("Indica una anticipación válida." · "La anticipación debe estar entre 0 minutos y 30 días."). |
| R-05 | **Requiere fecha y hora** (D-05). `PUT` con recordatorios para un pendiente sin fecha o sin hora → **`409 TASK_NOT_SCHEDULED`** "Para añadir recordatorios, el pendiente necesita fecha y hora." (es un conflicto con el estado del pendiente, no un campo inválido). `[]` siempre se acepta. |
| R-06 | **Instante del aviso** = instante del pendiente − anticipación. Si la anticipación es múltiplo de 1440 se restan **días de calendario** en la zona de la ocurrencia (Luxon `minus({ days })`): "1 día antes" de un pendiente a las 09:00 avisa a las 09:00 del día anterior, aunque haya cambio de horario en medio. El resto se resta en minutos exactos ("1 hora antes" es siempre 60 min reales). Función `reminderInstant` en `shared/time.ts`. |
| R-07 | **Instante ya pasado** (D-07): el recordatorio **se guarda pero no se programa**, y se muestra "Ya pasó". No es un `422`: si después se mueve el pendiente a más tarde, vuelve a programarse. |
| R-08 | **Recalcular ante cambios** (RN-REM-2), siempre en la **misma transacción** que el cambio: <br>• `PATCH /tasks` que cambia la fecha o la hora → se reprograma. <br>• `PATCH /tasks` que **quita** la fecha o la hora → los recordatorios **se quitan** (D-05) y se borra lo programado. <br>• `PUT /status` a `completed` → se borra lo programado (RN-PEN-4); al volver a `pending` o `in_progress` → se reprograman los que aún no han pasado. <br>• `PUT /reminders` → se reprograma. <br>Los contratos de STD-8 y STD-9 no cambian. |
| R-09 | **Algoritmo único de programación** (`syncOccurrence`): 1) borra las filas `pending` de la ocurrencia; 2) si la ocurrencia no está completada y tiene instante, inserta una fila `pending` por cada recordatorio activo cuyo instante sea posterior a `now`, con `dedupe_key = task-reminder:{settingId}:{occurrenceId}:{epochSegundos}` e `INSERT … skipDuplicates`. Así un aviso ya procesado por STD-16 (`sent`, `failed`, `processing`) **nunca se duplica** si el pendiente vuelve al mismo instante (RN-REM-4). Se **borran** las `pending` en vez de marcarlas `cancelled` porque no son historial (no se envió nada) y porque una `cancelled` bloquearía por `dedupe_key` volver a programar ese mismo instante. |
| R-10 | **Slots estables.** Cada pendiente tiene como mucho 3 filas en `reminder_settings` (`slot` 1..3) que **no se borran**: `PUT` reescribe `minutes_before` y `enabled` de cada slot (ordenados de menor a mayor anticipación) y quitar un recordatorio es `enabled = 0`. Así las filas que STD-16 marque `sent` conservan su FK y su historial. Quitar la fecha o la hora pone `enabled = 0` en todos. |
| R-11 | **Índice único `uq_reminder_settings_task_slot (task_id, slot)`** (desviación del modelo, que dice "unicidad validada por servicio"): evita slots duplicados si llegan dos `PUT` a la vez para un pendiente que aún no tiene filas. MySQL admite varios `NULL`, así que no afecta a las filas por ocurrencia o por participante de features futuras. Se añade a `sh2do-model.json`. |
| R-12 | **Fronteras de módulos.** Las rutas van en el router de `tasks` (subrecurso); `tasksService` comprueba la propiedad, la fecha y hora (R-05), abre la transacción y delega en `remindersService`, que es el único que toca `reminder_settings` y `scheduled_reminders`. `reminders` no importa nada de `tasks` (sin dependencia circular): recibe los datos de la ocurrencia como parámetro. Las transacciones se abren con un helper `runInTransaction` de `shared/db/prisma.ts`, y los repositorios implicados reciben el cliente `Db` de la transacción. |
| R-13 | **Ajeno, inexistente o id no numérico → `404 NOT_FOUND`** (mismo `validateTaskId`); sin sesión → `401`. |
| R-14 | **UI en el detalle:** sección "Recordatorios" con la lista ("15 minutos antes · 5 dic 2026, 09:45" en la zona del usuario, o "Ya pasó") y el enlace "Configurar recordatorios". Sin fecha u hora: "Para añadir recordatorios, ponle fecha y hora al pendiente." con enlace a "Editar". Sin recordatorios: "Sin recordatorios". Completado: "El pendiente está completado: no se enviarán sus recordatorios." |
| R-15 | **Página "Recordatorios" (`/tasks/:taskId/reminders`):** hasta 3 filas; cada una con un `<select>` nativo "Anticipación" (15 minutos antes · 1 hora antes · 1 día antes · Personalizada). Con "Personalizada" aparecen "Cantidad" (número entero) y "Unidad" (`<select>`: minutos, horas, días). "Añadir recordatorio" (con 3 se deshabilita y se muestra "Máximo 3 recordatorios"), "Quitar" en cada fila, "Guardar" y "Cancelar". Al guardar vuelve al detalle. Un pendiente sin fecha u hora muestra el mismo aviso de R-14 en lugar del formulario. Los `422` se muestran en su fila (`reminders.{i}.minutesBefore`) o arriba del formulario (`reminders`); el `409`, como alerta. |
| R-16 | **Textos de la anticipación:** `0` → "A la hora exacta"; múltiplo de 1440 → "N día(s) antes"; múltiplo de 60 → "N hora(s) antes"; si no, "N minuto(s) antes". Al abrir la página, una anticipación guardada que coincide con una predefinida se muestra como tal; cualquier otra, como "Personalizada" en la unidad más grande exacta. |
| R-17 | **Aviso en "Editar pendiente":** si el pendiente tiene recordatorios, junto a la fecha y la hora se muestra "Si quitas la fecha o la hora, se quitarán sus recordatorios." Guardar el pendiente o cambiar su estado invalida la consulta de sus recordatorios. |

## 4. Diseño

### 4.1 Backend

| Archivo | Contenido |
|---|---|
| `prisma/schema.prisma` + migración `add_reminders` | Enum `ScheduledReminderStatus` (`pending`, `processing`, `sent`, `cancelled`, `failed`); modelos `ReminderSetting` y `ScheduledReminder` fieles a `sh2do-model.json` (§5); relaciones en `User`, `Task` y `TaskOccurrence` |
| `shared/db/prisma.ts` | `runInTransaction(fn: (tx: Db) => Promise<T>)` (R-12) |
| `shared/time.ts` | `reminderInstant(scheduledAtUtc, timezone, minutesBefore): Date` (R-06) |
| `shared/http/problem.ts` | Código `TASK_NOT_SCHEDULED` (`409`, "Pendiente sin fecha y hora") |
| `reminders/reminders.schemas.ts` (nuevo) | `setRemindersSchema` (`z.strictObject`, máx. 3, sin repetidos, enteros 0..43 200, mensajes de R-04); `ReminderDto`; `toReminderDtos(settings, occurrence)` (ordenados por `minutesBefore`) |
| `reminders/reminders.repository.ts` (nuevo) | Con `db: Db = prisma`: `findByTask(taskId)`, `upsertSlots(db, userId, taskId, slots)`, `disableByTask(db, taskId)`, `deletePendingByOccurrence(db, occurrenceId)`, `createScheduled(db, rows)` (`skipDuplicates`) |
| `reminders/reminders.service.ts` (nuevo) | `listForTask(taskId, occurrence)`; `replaceForTask(db, userId, taskId, occurrence, minutesList)` (no-op si es el mismo conjunto, R-03; slots, R-10); `syncOccurrence(db, taskId, occurrence)` (R-09); `removeForTask(db, taskId, occurrenceId)` (R-08). `occurrence` = `{ id, scheduledAtUtc, timezone, status }` |
| `tasks/tasks.routes.ts` y `tasks/tasks.controller.ts` | `GET` y `PUT /:taskId/reminders` con `validateTaskId` y `validateBody(setRemindersSchema)` |
| `tasks/tasks.service.ts` | `getReminders` y `setReminders` (propiedad → `404`; R-05 → `409`); `update` y `setStatus` abren `runInTransaction` y llaman a `syncOccurrence` o `removeForTask` cuando cambia la fecha, la hora o el estado (R-08) |
| `tasks/tasks.repository.ts` | `update` y `updateStatus` reciben el `Db` de la transacción en lugar de abrir la suya |

### 4.2 Frontend

| Archivo | Contenido |
|---|---|
| `package.json` (`gen:api`) y `api/types.ts` | Genera `src/api/generated/std-15.ts`; exporta `Reminder`, `TaskReminders` y `SetTaskRemindersRequest` |
| `features/reminders/remindersApi.ts` (nuevo) | `getTaskReminders(taskId)`, `setTaskReminders(taskId, body)` |
| `features/reminders/useReminders.ts` (nuevo) | `useTaskReminders(taskId)` con la clave `['tasks', taskId, 'reminders']`; `useSetTaskReminders(taskId)` deja la consulta al día con `setQueryData` |
| `features/reminders/anticipation.ts` (nuevo) | Presets, conversión cantidad + unidad ↔ minutos y `formatAnticipation` (R-16) |
| `features/reminders/TaskRemindersSection.tsx` (nuevo) | Sección del detalle (R-14) |
| `features/reminders/TaskRemindersPage.tsx` (nuevo) | Página de configuración (R-15) |
| `app/router.tsx` | Ruta `/tasks/:taskId/reminders` |
| `tasks/TaskDetailPage.tsx` | Muestra `TaskRemindersSection` |
| `tasks/EditTaskPage.tsx` o `tasks/TaskForm.tsx` | Aviso de R-17 |
| `tasks/useTasks.ts` | `useSaveTask` invalida también `['tasks', id, 'reminders']` (R-17) |

- **Accesibilidad:** cada fila de la página es un `fieldset` con `legend` "Recordatorio N" (visible o `sr-only`); los campos con `label` asociada; "Quitar" con nombre accesible "Quitar recordatorio N"; al añadir una fila el foco va a su "Anticipación", y al quitarla, a "Añadir recordatorio"; errores asociados con `aria-describedby` y anunciados (`role="alert"`); "Máximo 3 recordatorios" como texto visible, no solo el botón deshabilitado. La sección del detalle es una lista (`ul`) con título "Recordatorios". Las filas se apilan a 360 px.
- **Textos:** "Recordatorios", "Configurar recordatorios", "Anticipación", "15 minutos antes", "1 hora antes", "1 día antes", "Personalizada", "Cantidad", "Unidad", "minutos", "horas", "días", "A la hora exacta", "Añadir recordatorio", "Quitar", "Máximo 3 recordatorios", "Guardar", "Cancelar", "Sin recordatorios", "Ya pasó", "Para añadir recordatorios, ponle fecha y hora al pendiente.", "El pendiente está completado: no se enviarán sus recordatorios.", "Si quitas la fecha o la hora, se quitarán sus recordatorios.".

## 5. Datos

Migración nueva `add_reminders` con dos tablas de `sh2do-model.json`:

**`reminder_settings`:** `id`, `user_id` (FK `users`), `task_id` (FK `tasks`, `ON DELETE CASCADE`), `task_occurrence_id` (FK `task_occurrences`, `ON DELETE CASCADE`; sin uso hasta STD-13), `plan_participant_id` (sin FK hasta que exista `plan_participants`, STD-22; mismo criterio que `recurrence_rule_id`), `slot` TINYINT, `minutes_before` INT, `enabled` BOOLEAN (def. 1), `created_at`, `updated_at`. Índices del modelo + **`uq_reminder_settings_task_slot (task_id, slot)`** (R-11).

**`scheduled_reminders`:** `id`, `reminder_setting_id` (FK `reminder_settings`), `task_occurrence_id` (FK `task_occurrences`, `ON DELETE CASCADE`), `plan_participant_id` (sin FK todavía), `fire_at_utc`, `status` (enum, def. `pending`), `dedupe_key` VARCHAR(160) único, `attempts` (def. 0), `last_attempt_at`, `sent_at`, `created_at`, `updated_at`. Índices del modelo.

Reglas que el esquema no expresa y valida el servicio (constitución §5): exactamente una FK destino no nula (STD-15 solo usa `task_id` en `reminder_settings` y `task_occurrence_id` en `scheduled_reminders`), slot 1..3, `minutes_before` 0..43 200.

**`sh2do-model.json`:** se añade el índice `uq_reminder_settings_task_slot` y se ajusta el comentario de `reminder_settings` para decir que la unicidad de slot por pendiente la garantiza ese índice.

**Nota para STD-16:** la FK `notifications.scheduled_reminder_id` no tendrá problemas de borrado: STD-15 solo borra filas `pending`, que nunca tienen notificación.

## 6. API

El contrato está en `contracts/openapi.yaml`. Va bajo `/api/v1` y requiere sesión.

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `GET /tasks/{taskId}/reminders` | Recordatorios del pendiente | `200` `TaskReminders` | 401, 404 |
| `PUT /tasks/{taskId}/reminders` | Fija el conjunto completo | `200` `TaskReminders` | 400, 401, 404, 409, 422 |
| `PATCH /tasks/{taskId}` (STD-8) y `PUT /tasks/{taskId}/status` (STD-9) | Sin cambios de contrato; ahora recalculan los recordatorios (R-08) | sin cambios | sin cambios |

Código de error nuevo: **`TASK_NOT_SCHEDULED`** (`409`).

## 7. Dependencias

**Ninguna nueva.** Se usan Luxon (ya instalado) y Prisma.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend (`test/reminders.test.ts`, `test/time.test.ts`) | Frontend |
|---|---|---|
| CA-01 Configurar hasta 3 | `PUT` con 15, 60 y 1440 → `200` ordenados con su `remindAt`; tres filas `pending` con el `fire_at_utc` correcto; `GET` los devuelve; mismo conjunto en otro orden → `200` sin escribir | Elegir presets y guardar envía los minutos; el detalle lista cada recordatorio con su fecha y hora |
| CA-02 Personalizada y rango | `0` y `43200` se aceptan; `-1`, `43201`, `1.5` y ausente → `422` en `reminders.{i}.minutesBefore` | "Personalizada" 2 horas envía `120`; un `422` se muestra en su fila |
| CA-03 Máximo 3 y sin repetidos | 4 → `422` en `reminders`; repetidos → `422`; la BD no cambia | Con 3 filas, "Añadir recordatorio" se deshabilita y se ve "Máximo 3 recordatorios" |
| CA-04 Requiere fecha y hora | Sin fecha o sin hora → `409 TASK_NOT_SCHEDULED`; `[]` → `200` | Sin fecha u hora, el detalle y la página muestran el aviso y no el formulario |
| CA-05 Cambiar y quitar | Pasar de 3 a 1 deja 1 (slots 2 y 3 `enabled = 0`) y borra sus `pending`; `[]` deja ninguno | "Quitar" una fila y guardar envía el conjunto restante |
| CA-06 Recalcular | `PATCH` de la hora → `fire_at_utc` nuevos y ninguna `pending` vieja; volver a un instante ya `sent` no crea duplicado (fila `sent` insertada en la prueba) | Guardar el pendiente invalida sus recordatorios |
| CA-07 Quitar fecha u hora | `PATCH` sin hora → `GET` vacío y ninguna `pending` | En editar, con recordatorios, se ve el aviso de R-17 |
| CA-08 Instante pasado | Reloj controlado: recordatorio ya pasado → guardado, en `GET` y sin fila `pending` | Se muestra "Ya pasó" |
| CA-09 Completar y reabrir | `PUT /status` `completed` → ninguna `pending`; `pending` otra vez → se reprograman solo los futuros | Pendiente completado: se ve el aviso de R-14 |
| CA-10 Propiedad y sesión | Ajeno o inexistente → `404` en `GET` y `PUT`; sin sesión → `401` | — (las rutas privadas ya redirigen) |

Además, unitarias de `reminderInstant` (`test/time.test.ts`): "1 día antes" cruzando el cambio de horario (America/New_York, 14-03-2027) conserva la hora local; "1 hora antes" cruzándolo resta 60 min reales; fin de mes (pendiente el 01-03 con "1 día antes" → 28-02 o 29-02). Y de `anticipation.ts` en el frontend (conversiones y textos de R-16). La cobertura sigue con el umbral del 80 % en los dos workspaces.

## 9. Orden de ejecución

1. **Fase 0 (orquestador):** nada que preparar (sin dependencias nuevas). La migración la crea el backend con `prisma migrate dev` y la app levantada (`scripts/up.ps1`).
2. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
3. **Fase 2, integración:** prueba de humo a través del proxy de Vite.
4. **Fase 3:** `qa-reviewer`.
5. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-15 pasa a **Done** y se abre la **pull request** hacia `main`.

## 10. Resultado de la revisión de QA (04-12-2026)

Veredicto: **aprobado con observaciones** (6 menores, sin bloqueantes ni mayores). El responsable aprobó las pruebas manuales el 05-12-2026 y aceptó los hallazgos sin cambios.

| Hallazgo | Decisión |
|---|---|
| m1 `setReminders` usa la ocurrencia leída fuera de la transacción (carrera con un `PATCH` o `PUT /status` simultáneo) | Aceptado. **STD-16 debe revalidar en MySQL** antes de enviar: ocurrencia no completada, `scheduled_at_utc` no nulo y `fire_at_utc` vigente (constitución §4.3) |
| m2 Dos `PUT` simultáneos sobre un pendiente sin filas → `500` (`P2002`) | Aceptado: el índice único mantiene la integridad |
| m3 FK `reminder_settings.user_id` y `scheduled_reminders.reminder_setting_id` con `RESTRICT` en lugar de `CASCADE` | Aceptado: mismo criterio que STD-7 y STD-8 (no hay borrado de cuentas ni de pendientes, D-01) |
| m4 a m6 Comentario de `slot`, mensaje "Los recordatorios deben ser una lista." fuera del contrato, prueba de hora inexistente por cambio de horario | Aceptados sin cambios |

**Nota para STD-16:** `syncOccurrence` recrea las filas `pending` en cada recálculo (cambian sus `id`); los jobs deben identificarse por `dedupe_key` o apoyarse en la reconciliación.
