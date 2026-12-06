# STD-16 — Recibir avisos internos y por correo · Plan de implementación

> **Spec:** STD-16 en Jira (épica STD-4), refinada el 05-12-2026 · **Backlog:** US-007
> **Depende de:** STD-15 (`reminder_settings`, `scheduled_reminders` en `pending` con su `fire_at_utc`), STD-6 (cola `email`, `email_deliveries`, worker).
> **Estado del plan:** aprobado el 05-12-2026.

---

## 1. Objetivo

Que cada recordatorio programado por STD-15 **se procese a su hora** en el worker: se crea una **notificación interna persistente** y, si el usuario tiene activos los correos de recordatorio, un **correo** con reintentos (D-12). Sin avisos obsoletos ni duplicados lógicos (RN-REM-3, RN-REM-4), aunque haya reinicios.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| Procesamiento periódico en el worker (BullMQ) de `scheduled_reminders` vencidos | Campanita, bandeja, `GET /notifications`, leídas/no leídas y conteo (STD-18) |
| Tabla `notifications` y notificación `reminder` persistente | API y UI para cambiar la preferencia de correos (STD-17) |
| Tabla `user_preferences` y lectura de `email_reminders_enabled` (sin fila = activos) | Avisos de cambios o cancelación de planes (STD-26) y recordatorios de planes (STD-25) |
| Correo de recordatorio (plantilla, envío, reintentos, vigencia de 2 h) | Cualquier cambio de frontend |
| Revalidación, cancelación de avisos obsoletos y reconciliación al arrancar (EN-002) | |

## 3. Decisiones del refinamiento

Están también en la sección "Refinamiento" de STD-16 en Jira.

| # | Decisión |
|---|---|
| R-01 | **Solo backend** (decisión del responsable, 05-12-2026). STD-16 genera y guarda las notificaciones; la campanita, la bandeja y su API son de STD-18. No hay rutas HTTP nuevas ni cambios de frontend. La prueba manual se hace con Mailpit y una consulta a MySQL. |
| R-02 | **Preferencia de correos** (decisión del responsable): STD-16 crea `user_preferences` según el modelo. **Sin fila, los correos de recordatorio están activos** (RN-REM-5); no se crea la fila al registrarse. STD-17 añadirá la API y la UI para cambiarla. |
| R-03 | **Despachador periódico, no un job por recordatorio.** Un *job scheduler* de BullMQ (`dispatch-reminders`, cola `reminders`, cada **15 s**, concurrencia 1) lee de MySQL las filas `pending` con `fire_at_utc <= now`, de la más antigua a la más nueva, hasta 100 por ciclo. Motivo: `syncOccurrence` (STD-15) borra y recrea las filas `pending` en cada cambio (cambian sus `id`, nota de QA de STD-15), así que un job retrasado por fila quedaría huérfano o desfasado. Con el despachador, **MySQL es la única fuente de la verdad**, no hay jobs que reconciliar y se cumple §4.3 (el registro durable existe antes de cualquier job). Puntualidad: ≤ 15 s + procesamiento, dentro del objetivo de 60 s. |
| R-04 | **Un recordatorio = una transacción.** 1) **Reclamar**: `updateMany` de `pending` a `sent` con `where { id, status: 'pending' }`; si afecta 0 filas, otro ciclo ya lo tomó o STD-15 lo borró, y se omite. 2) Revalidar (R-05). 3) Crear la notificación (R-07). 4) Si la preferencia está activa, crear el `email_delivery` (R-08). 5) Guardar `sent_at`, `attempts + 1` y `last_attempt_at`. El job de correo se encola **después del commit**. El estado `processing` no se usa: la transacción lo hace innecesario. Si la transacción falla, la fila sigue `pending`, se registra el error y el siguiente ciclo la reintenta (hasta que quede obsoleta, R-05). |
| R-05 | **Revalidación** dentro de la transacción (constitución §4.3; hallazgo m1 de QA de STD-15). La fila pasa a **`cancelled`**, sin notificación ni correo, si: la ocurrencia está completada (RN-PEN-4), no tiene `scheduled_at_utc`, el `reminder_setting` está desactivado, `fire_at_utc` ya no coincide con `reminderInstant(scheduled_at_utc, timezone, minutes_before)` actual, o **han pasado más de 2 h** desde `fire_at_utc` (aviso obsoleto, D-12 y RN-REM-3). Cada cancelación se registra en el log con su motivo. |
| R-06 | **Sin duplicados lógicos** (RN-REM-4), en capas: `scheduled_reminders.dedupe_key` único (STD-15) → reclamación condicional (R-04) → `notifications.event_key` = el `dedupe_key` del recordatorio (único) → `email_deliveries.dedupe_key = reminder:{notificationId}` (único) → `jobId = email-{deliveryId}`. Un `P2002` sobre `event_key` se trata como "ya avisado": no se crea nada más. |
| R-07 | **Notificación** (`kind = reminder`): `user_id`, `task_occurrence_id`, `scheduled_reminder_id`; `title` = título del pendiente; `body` = "Programado para el 5 de diciembre de 2026 a las 10:00." en la **zona horaria actual del usuario** (Luxon, locale `es`); `metadata` = `{ taskId, minutesBefore, scheduledAtUtc, fireAtUtc }` (para que STD-18 pueda mostrar otros formatos); `read_at = null`. La notificación se crea siempre, falle o no el correo (D-12). |
| R-08 | **Correo** (`kind = reminder`) por la cola `email` existente: 1 intento + **3 reintentos** con espera exponencial (30 s, 60 s, 120 s), ya configurada (D-12). Plantilla `reminder.ts`: asunto "Recordatorio: {título}"; cuerpo "Hola, {nombre}. Te recordamos tu pendiente «{título}», programado para el {fecha} a las {hora}." y el enlace "Ver pendiente" a `{APP_URL}/tasks/{taskId}`; HTML escapado. El procesador lee los datos de la notificación (`email_deliveries.notification_id`). **Antes de cada intento**, si han pasado más de 2 h desde `fireAtUtc`, el envío se marca `failed` (`stale`) y no se manda. Todo fallo se registra (constitución §10). |
| R-09 | **Reconciliación al arrancar** (EN-002, constitución §4.3): el worker registra el *job scheduler* (`upsertJobScheduler`, idempotente) y ejecuta **un ciclo inmediato**, que procesa los `pending` atrasados y cancela los obsoletos. Además, `reconcileEmailDeliveries` **reencola** los `reminder` en `queued` que perdieron su job (no llevan token, igual que `password_changed`). |
| R-10 | **Fronteras de módulos.** El módulo **`notifications`** orquesta y es el único que toca `notifications`. Usa `remindersService` (buscar vencidos, reclamar, cancelar, marcar enviado), `tasksService.getReminderTarget(occurrenceId, db)` (nuevo, interno, sin comprobar propietario: `{ taskId, title, userId, status, scheduledAtUtc, timezone }`) y `usersService.getReminderRecipient(userId, db)` (nuevo: `email`, `displayName`, `timezone`, `emailRemindersEnabled`; nunca el hash). `user_preferences` la toca solo el repositorio de `users`. Ni `reminders` ni `tasks` importan `notifications` (sin ciclos). |
| R-11 | **Esquema fiel al modelo, sin desviaciones.** FKs según `sh2do-model.json`: `notifications.user_id` (CASCADE), `task_occurrence_id` y `scheduled_reminder_id` (SET NULL), `email_deliveries.notification_id` (SET NULL, pendiente desde STD-6), `user_preferences.user_id` (CASCADE). `plan_id` y `plan_change_event_id` quedan **sin FK** hasta que existan sus tablas (STD-19, STD-26), mismo criterio que `recurrence_rule_id`. `sh2do-model.json` no cambia. |

## 4. Diseño

### 4.1 Backend

| Archivo | Contenido |
|---|---|
| `prisma/schema.prisma` + migración `add_notifications` | Enum `NotificationKind` (`reminder`, `plan_updated`, `plan_cancelled`); modelos `Notification` y `UserPreference` (§5); relación `EmailDelivery.notification`; relaciones inversas en `User`, `TaskOccurrence` y `ScheduledReminder` |
| `shared/time.ts` | `formatLocalDateTime(instant, zone): { date, time }` → `"5 de diciembre de 2026"`, `"10:00"` (Luxon, `es`) |
| `shared/queue/queues.ts` | `REMINDERS_QUEUE`, `DISPATCH_EVERY_MS = 15_000` y `scheduleReminderDispatch(queue)` (`upsertJobScheduler('dispatch-reminders', { every }, { name, opts: { removeOnComplete: true, removeOnFail: true } })`). La cola `reminders` la crea solo el worker |
| `shared/mail/templates/reminder.ts` (nuevo) | Plantilla del correo (R-08) |
| `modules/users/users.repository.ts` y `users.service.ts` | `findEmailRemindersEnabled(userId, db)`; `getReminderRecipient(userId, db)` (R-02, R-10) |
| `modules/tasks/tasks.repository.ts` y `tasks.service.ts` | `getReminderTarget(occurrenceId, db)` (R-10) |
| `modules/reminders/reminders.repository.ts` y `reminders.service.ts` | `findDue(now, limit)` (con su `reminder_setting`), `claim(db, id)` (R-04), `cancel(db, id)`, `markSent(db, id, now)`, `isCurrent(row, target, now)` (R-05) |
| `modules/notifications/notifications.repository.ts` (nuevo) | `create(db, data)`, `findById(id)` |
| `modules/notifications/notifications.service.ts` (nuevo) | `dispatchDueReminders()` → `{ sent, cancelled, failed }`; `deliverReminder(row)` en `runInTransaction` (R-04 a R-08); encola el correo tras el commit; `getReminderEmail(notificationId)` para el procesador de correo |
| `shared/mail/email-deliveries.repository.ts` | `create` acepta `notificationId` |
| `worker/reminders.processor.ts` (nuevo) | Llama a `notificationsService.dispatchDueReminders()` y registra el resumen |
| `worker/email.processor.ts` | Caso `reminder`: datos desde la notificación, vigencia de 2 h antes de cada intento (R-08) |
| `worker/reconcile.ts` | Reencolar los `reminder` sin job (R-09) |
| `worker/index.ts` | `Worker` de la cola `reminders` (concurrencia 1), `scheduleReminderDispatch`, ciclo inmediato al arrancar y cierre ordenado de la cola |

### 4.2 Frontend

Sin cambios (R-01).

## 5. Datos

Migración nueva `add_notifications`, fiel a `sh2do-model.json`:

**`notifications`:** `id`, `user_id` (FK `users`, CASCADE), `plan_id` (sin FK aún), `task_occurrence_id` (FK `task_occurrences`, SET NULL), `scheduled_reminder_id` (FK `scheduled_reminders`, SET NULL), `plan_change_event_id` (sin FK aún), `kind` ENUM(`reminder`, `plan_updated`, `plan_cancelled`), `title` VARCHAR(200), `body` TEXT NULL, `metadata` JSON NULL, `event_key` VARCHAR(160) **único**, `read_at` NULL, `created_at`. Índice `idx_notifications_inbox (user_id, read_at, created_at)`.

**`user_preferences`:** `id`, `user_id` (FK `users`, CASCADE), `email_reminders_enabled` BOOLEAN (def. 1), `created_at`, `updated_at`. Único `uq_user_preferences_user (user_id)`.

**`email_deliveries`:** se añade la FK `notification_id → notifications.id` (SET NULL). La columna ya existe.

Reglas que el esquema no expresa y valida el servicio: exactamente una FK de origen por notificación (en STD-16, siempre `scheduled_reminder_id` + `task_occurrence_id`).

## 6. API

**Sin rutas nuevas ni cambios de contrato** (R-01). `contracts/openapi.yaml` lo deja explícito. La API de notificaciones la define STD-18.

## 7. Dependencias

**Ninguna nueva.** BullMQ (*job schedulers*, ya en v6), Luxon, Nodemailer y Prisma ya están instalados.

## 8. Pruebas: qué prueba verifica cada criterio

Backend, en `test/reminder-dispatch.test.ts` (nuevo) y `test/email-worker.test.ts` (ampliado). Reloj controlado con `clock.now`, transporte de correo simulado y `enqueueSendEmail` espiado.

| Criterio (Jira) | Pruebas |
|---|---|
| CA-01 Se procesa a su hora | Una fila con `fire_at_utc <= now` se procesa; una con `fire_at_utc > now` sigue `pending`; `scheduleReminderDispatch` registra el scheduler cada 15 s con id fijo (espía sobre `upsertJobScheduler`) |
| CA-02 Notificación interna persistente | Tras el ciclo: una fila en `notifications` (`kind`, `user_id`, `task_occurrence_id`, `scheduled_reminder_id`, `title`, `body` en la zona del usuario, `metadata`, `read_at = null`); el recordatorio queda `sent` con `sent_at` |
| CA-03 Correo según la preferencia | Sin fila de preferencias → `email_delivery` `queued` con `notification_id` y job encolado; con `email_reminders_enabled = 0` → notificación sí, correo no; el procesador envía la plantilla (asunto, título, fecha y hora, enlace) y marca `accepted` |
| CA-04 Sin avisos obsoletos ni duplicados | Más de 2 h tarde → `cancelled`, sin notificación ni correo; ocurrencia completada, recordatorio desactivado o instante desfasado → `cancelled`; dos ciclos seguidos o simultáneos → una sola notificación; una notificación previa con el mismo `event_key` → no se duplica; correo de recordatorio que llega tarde (> 2 h) → `failed` sin enviarse |
| CA-05 Reintentos (D-12) | Fallo SMTP → error registrado, el job se relanza y la notificación sigue; último intento → `failed`; la reconciliación reencola un `reminder` `queued` sin job; un ciclo inmediato al arrancar procesa los atrasados |

Además, unitaria de `formatLocalDateTime` en `test/time.test.ts`. Las pruebas existentes siguen en verde y la cobertura del backend se mantiene ≥ 80 %.

## 9. Orden de ejecución

1. **Fase 0 (orquestador):** nada que preparar (sin dependencias nuevas).
2. **Fase 1:** `backend-implementer` (T-B*). No se lanza `frontend-implementer` (R-01).
3. **Fase 2, integración:** prueba de humo con la app levantada (`scripts/up.ps1`): recordatorio a 1–2 min, correo en Mailpit y fila en `notifications`.
4. **Fase 3:** `qa-reviewer`.
5. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-16 pasa a **Done** y se abre la **pull request** hacia `main`.

## 10. Resultado de la revisión de QA (06-12-2026)

Veredicto: **aprobado con observaciones** (8 menores, sin bloqueantes ni mayores). El responsable pidió corregir m1, m3, m4 y el conteo de m2 antes de las pruebas manuales.

| Hallazgo | Decisión |
|---|---|
| m1 La configuración del recordatorio se leía antes de la transacción | **Corregido:** `claim` devuelve la fila con su `reminder_setting` releída en la transacción, y la revalidación usa esa lectura. Prueba nueva |
| m2 Si falla el encolado tras el commit, el resumen contaba la fila en `sent` y en `failed` | **Corregido el conteo:** el fallo del encolado tiene su propio `try` y su log ("Reminder email enqueue failed"). Se acepta que el envío siga `queued` hasta que la reconciliación lo reencole al reiniciar el worker. Prueba nueva |
| m3 Un fallo del ciclo inmediato de arranque tumbaba el worker | **Corregido:** se registra el error y el despachador periódico reintenta a los 15 s |
| m4 El descarte de un correo obsoleto o sustituido no quedaba en el log | **Corregido:** `logger.warn` "Email delivery dropped" con el motivo |
| m5 a m8 `!` justificados, rama `notificationId = null` sin prueba, leve solapamiento de pruebas, ventana de carrera mínima | Aceptados sin cambios |
| Fuera de alcance (STD-6) `email_deliveries.user_id` sin `CASCADE`, a diferencia del modelo | Anotado; no se cambia en STD-16 |
