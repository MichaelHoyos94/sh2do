# STD-16 — Recibir avisos internos y por correo · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 0 — Preparación (orquestador)

Nada que preparar: no hay dependencias nuevas (plan §7). La migración es del backend (T-B01).

## Fase 1 — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Esquema y migración `add_notifications`:** enum `NotificationKind`, modelos `Notification` y `UserPreference`, FK `email_deliveries.notification_id` (plan §5, R-11). `sh2do-model.json` no cambia. | — | CA-02, CA-03 |
| - [x] **T-B02** | **Compartido:** `formatLocalDateTime` en `shared/time.ts`; `REMINDERS_QUEUE` y `scheduleReminderDispatch` en `shared/queue/queues.ts` (R-03); plantilla `templates/reminder.ts` (R-08); `email-deliveries.repository` acepta `notificationId`. | — | CA-01, CA-03 |
| - [x] **T-B03** | **Servicios de otros módulos:** `usersService.getReminderRecipient` (R-02), `tasksService.getReminderTarget` y en `reminders` `findDue`, `claim`, `cancel`, `markSent` e `isCurrent` (R-04, R-05, R-10). | T-B01 | CA-01, CA-04 |
| - [x] **T-B04** | **Módulo `notifications`:** repositorio y `dispatchDueReminders` / `deliverReminder` en transacción, idempotencia (R-06), notificación (R-07), correo según preferencia y encolado tras el commit (R-08); `getReminderEmail`. | T-B02, T-B03 | CA-02–CA-04 |
| - [x] **T-B05** | **Worker:** `reminders.processor.ts`; en `email.processor.ts` el caso `reminder` con vigencia de 2 h; en `reconcile.ts` reencolar `reminder`; en `index.ts` el `Worker` de `reminders` (concurrencia 1), el scheduler, el ciclo inmediato al arrancar y el cierre ordenado (R-09). | T-B04 | CA-01, CA-05 |
| - [x] **T-B06** | **Pruebas** según el plan (§8): `test/reminder-dispatch.test.ts`, ampliar `test/email-worker.test.ts` y `test/time.test.ts`. Las existentes siguen en verde. Cobertura ≥ 80 %. | T-B05 | Todos |
| - [x] **T-B07** | **Verificación:** `lint`, `typecheck` y `test:coverage` sin errores; prueba de humo con la app levantada (correo en Mailpit y fila en `notifications`). | T-B06 | — |

## Fase 1B — Frontend

Sin tareas (plan R-01).

## Fase 2 — Integración (orquestador)

| ID | Tarea | Dep. |
|---|---|---|
| - [x] **T-I01** | Prueba de humo de punta a punta: pendiente con recordatorio a 1–2 min → notificación en MySQL y correo en Mailpit; con `email_reminders_enabled = 0` → solo notificación. | T-B07 |

## Fase 3 — QA (`qa-reviewer`)

| ID | Tarea | Dep. |
|---|---|---|
| - [x] **T-Q01** | Revisión contra STD-16, `product.md`, la constitución, el plan y el contrato; `lint`, `typecheck` y pruebas con cobertura. | T-I01 |
