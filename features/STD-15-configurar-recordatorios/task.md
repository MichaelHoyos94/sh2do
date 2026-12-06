# STD-15 — Configurar mis recordatorios · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 0 — Preparación (orquestador)

Nada que preparar: no hay dependencias nuevas (plan §7). La migración es del backend (T-B01).

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Esquema y migración `add_reminders`:** enum y modelos `ReminderSetting` y `ScheduledReminder` (plan §5), índice `uq_reminder_settings_task_slot` (R-11); actualizar `sh2do-model.json`. | — | Todos |
| - [x] **T-B02** | **Compartido:** `runInTransaction` (R-12), `reminderInstant` (R-06) y el código `TASK_NOT_SCHEDULED`. | — | CA-01, CA-04, CA-06 |
| - [x] **T-B03** | **Módulo `reminders`:** esquemas y mensajes (R-04), repositorio con `Db`, servicio `listForTask`, `replaceForTask` (slots y no-op, R-03, R-10), `syncOccurrence` (R-09) y `removeForTask` (R-08). | T-B01, T-B02 | CA-01–CA-03, CA-05, CA-08 |
| - [x] **T-B04** | **Módulo `tasks`:** rutas y controlador `GET`/`PUT /:taskId/reminders`; `getReminders` y `setReminders` (`404`, `409`); `update` y `setStatus` en `runInTransaction` con la reprogramación (R-08); el repositorio recibe el `Db`. | T-B03 | CA-04, CA-06, CA-07, CA-09, CA-10 |
| - [x] **T-B05** | **Pruebas** según el plan (§8): `test/reminders.test.ts` y `reminderInstant` en `test/time.test.ts`; las de STD-8/STD-9 siguen en verde. Cobertura ≥ 80 %. | T-B04 | Todos |
| - [x] **T-B06** | **Verificación:** `lint`, `typecheck` y `test:coverage` sin errores; prueba de humo con curl. | T-B05 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-15.ts` y exportar `Reminder`, `TaskReminders` y `SetTaskRemindersRequest` en `api/types.ts`. | — | — |
| - [x] **T-F02** | **`anticipation.ts`:** presets, conversiones cantidad + unidad ↔ minutos y textos (R-16). | — | CA-01, CA-02 |
| - [x] **T-F03** | **API y hooks:** `remindersApi.ts`, `useReminders.ts` (clave `['tasks', id, 'reminders']`); `useSaveTask` invalida los recordatorios (R-17). | T-F01 | CA-06, CA-09 |
| - [x] **T-F04** | **`TaskRemindersSection`** en el detalle (R-14). | T-F02, T-F03 | CA-01, CA-04, CA-08, CA-09 |
| - [x] **T-F05** | **`TaskRemindersPage`** y su ruta (R-15), con errores por fila y el `409`. | T-F02, T-F03 | CA-01–CA-05 |
| - [x] **T-F06** | **Aviso en "Editar pendiente"** si tiene recordatorios (R-17). | T-F03 | CA-07 |
| - [x] **T-F07** | **Pruebas** con Testing Library según el plan (§8). Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F04–T-F06 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo a través del proxy de Vite: fijar 3 recordatorios, 4 (→ `422`), sin fecha u hora (→ `409`), cambiar la hora (→ `remindAt` nuevos y `scheduled_reminders` al día), quitar la hora (→ sin recordatorios), completar y reabrir, ajeno (→ `404`) y sin sesión (→ `401`). *(04-12: OK a través del proxy de Vite.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(Aprobado con observaciones: 6 menores, sin bloqueantes ni mayores.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-15 a **Done** o a **Returned**. *(Aprobado por el responsable el 05-12-2026.)*
- [x] **T-V02** Commit en `feature/STD-15-configurar-recordatorios` y pull request hacia `main`.
