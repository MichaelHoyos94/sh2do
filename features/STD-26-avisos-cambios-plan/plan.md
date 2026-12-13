# STD-26 — Recibir avisos de cambios o cancelación · Plan de implementación

> **Spec:** STD-26 en Jira (épica STD-4), refinada el 12-12-2026 · **Backlog:** US-012
> **Depende de:** STD-16 (notificaciones, `email_deliveries`, worker de correo, reconciliación), STD-17 (preferencia de correos, que aquí **no** aplica), STD-19 (editar y cancelar plan), STD-22 (participaciones `voy`), STD-25 (`update` y `cancel` ya transaccionales con la fila del plan bloqueada).
> **Estado del plan:** aprobado el 12-12-2026.

---

## 1. Objetivo

Que los participantes con `voy` de un plan reciban una notificación interna y un correo cuando el creador cambie de verdad la fecha, la hora o la ubicación del plan, o lo cancele. El correo llega aunque hayan desactivado los correos de recordatorio.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| Detectar los cambios reales de fecha, hora y ubicación al editar, y la cancelación | Avisos de cambios de título, descripción o notas |
| Registrar cada evento en `plan_change_events` | Avisar a quien respondió `no voy` o al propio creador |
| Notificación `plan_updated` / `plan_cancelled` por destinatario, con texto en su zona horaria | Abrir el plan al pulsar la notificación (la bandeja de STD-18 no enlaza destinos) |
| Correo de cambios y de cancelación con "Ver plan", siempre enviado | Contestar notificaciones; notificaciones personalizadas |
| FK pendientes de `notifications.plan_id` y `plan_change_event_id` (STD-25 m2) | Cambios en la interfaz o rutas nuevas |

## 3. Decisiones del refinamiento

| # | Decisión |
|---|---|
| R-01 | **Cambio real.** En `PATCH /plans/{id}` avisan solo `startDate`, `startTime` y `locationText`, comparados con los valores guardados **después** de la normalización de Zod (sin espacios sobrantes; `""` = `null`). Poner, cambiar o quitar la ubicación cuentan. Cambiar solo el título, la descripción o las notas, o guardar los mismos valores, no crea evento ni aviso. Varios cambios relevantes en una edición = **un evento** y un aviso por destinatario. `POST /plans/{id}/cancel` siempre crea evento. |
| R-02 | **Destinatarios:** participaciones `going` leídas **en la misma transacción**, después del `FOR UPDATE` de la fila del plan que ya hacen `update` y `cancel` (STD-25 R-07). Responder (`respond`) bloquea la misma fila, así que el conjunto es exactamente el de "`voy` en el momento del evento". Se excluye al autor del cambio, que siempre es el creador (RN-PLA-7). Sin destinatarios, el evento se registra igualmente. |
| R-03 | **`plan_change_events`.** Una fila por evento, en la misma transacción que el cambio: `event_type` `updated` \| `cancelled`, `changed_by_user_id`, `changed_fields` (subconjunto de `["startDate","startTime","locationText"]`, o `["status"]` al cancelar), `before_data` y `after_data` con solo esos campos. Si cambió la fecha u hora, también `startsAtUtc` y `timezone`, para poder mostrarlas en otra zona. Al cancelar se guardan `status` y `startsAtUtc`. La tabla es del módulo `plans`. |
| R-04 | **Notificación.** `kind` `plan_updated` \| `plan_cancelled`; `plan_id` y `plan_change_event_id`; `title` = título actual del plan; `event_key = plan-change:{eventId}:{userId}` (único: no se duplica). El `body` va en la zona del destinatario (D-06) y une estas frases en este orden: <br>· fecha u hora: "Ahora empieza el {fecha} a las {hora}." <br>· ubicación: "Nueva ubicación: {lugar}." o "Ya no tiene ubicación." <br>· cancelación: "Se canceló. Iba a empezar el {fecha} a las {hora}." <br>`metadata`: `{ planId, eventId, changedFields, before, after }`, igual que el evento. |
| R-05 | **Correo, siempre** (RN-PLA-7, RN-REM-6): no se mira `emailRemindersEnabled`. `email_deliveries` con `kind` `plan_updated` \| `plan_cancelled`, `dedupe_key = {kind}:{notificationId}`, creado en la transacción y encolado **después del commit**, como los recordatorios. Si encolar falla, se registra y la reconciliación lo reencola: estos dos kinds no llevan token y se añaden a los reencolables. Reintentos según D-12. **No** se aplica la regla de 2 h: solo es de los recordatorios. |
| R-06 | **Plantilla `plan-change`.** El correo se construye al enviarlo, desde `metadata` y en la zona actual del destinatario. <br>· Cambios. Asunto "Cambios en el plan: {título}". Texto "El plan «{título}» cambió:" seguido de una línea por cambio: "Fecha y hora: ahora el {fecha} a las {hora} (antes, el {fecha} a las {hora})." y "Ubicación: ahora {lugar} (antes, {lugar})." Una ubicación anterior vacía se escribe "sin ubicación"; si se quitó, "Ubicación: se quitó (antes, {lugar})." *(enmendado tras QA m1)* <br>· Cancelación. Asunto "Plan cancelado: {título}". Texto "El plan «{título}», previsto para el {fecha} a las {hora}, se canceló." <br>Las dos llevan el enlace "Ver plan" → `/plans/{id}`, que el asistente `going` puede abrir aunque el plan esté cancelado (STD-23). |
| R-07 | **Orquestación y fronteras.** `plansService.update` / `cancel` escriben el evento con su repositorio y llaman a `notificationsService.notifyPlanChange(tx, …)`. Ese método carga los destinatarios con `usersService` y crea notificaciones y envíos, y devuelve los jobs de correo. `plans` los encola tras el commit con `notificationsService.enqueueEmails(jobs)`. <br>La arista nueva `plans → notifications` cierra un ciclo con `notifications → plans` (despachador de STD-25). Se acepta porque las dos referencias se usan solo dentro de funciones, nunca al cargar el módulo, así que ESM lo resuelve. Se descartó procesar el evento después en el worker: no podría saber quién tenía `voy` en ese instante sin guardar los destinatarios en otra tabla, y añadiría hasta 15 s de retraso. |
| R-08 | **Esquema con una desviación.** Migración `add_plan_change_events`: tabla según el modelo con el índice `idx_plan_events_plan (plan_id, created_at)`; FK `plan_id` → `plans` (CASCADE) y `changed_by_user_id` → `users` (RESTRICT); y las FK pendientes `notifications.plan_id` → `plans` (SET NULL) y `notifications.plan_change_event_id` → `plan_change_events` (SET NULL). `changed_fields`, `before_data` y `after_data` son `NOT NULL`, porque cada evento siempre los tiene: es la **única desviación** del modelo, que las declaraba anulables, y `sh2do-model.json` se actualiza *(enmendado tras QA M1)*. Se quitan los comentarios "hasta STD-26" de `schema.prisma`. |
| R-09 | **Sin API ni interfaz nuevas.** Las respuestas de `PATCH` y `cancel` no cambian. La campana (STD-18) ya muestra el título y el cuerpo de cualquier `kind`. El contrato de STD-26 solo documenta los efectos. La nota "hoy solo se generan `reminder`" del contrato de STD-18 se actualiza y se regeneran sus tipos (cambia solo un comentario). No se lanza `frontend-implementer`. |

## 4. Diseño

### 4.1 Backend

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` + migración `add_plan_change_events` | Enum `PlanChangeEventType` (`updated`, `cancelled`); modelo `PlanChangeEvent`; relaciones `Notification.plan` y `Notification.planChangeEvent` (SET NULL); inversas en `Plan` y `User` (R-08) |
| `modules/plans/plans.repository.ts` | `createChangeEvent(tx, data)` |
| `modules/plans/plans.service.ts` | `updatePlan` calcula los cambios relevantes (R-01). Si hay alguno, crea el evento y llama a `notifyPlanChange`. `cancel` hace lo mismo con `cancelled`. Las dos encolan los correos tras `runInTransaction`. Los destinatarios salen de `participationService` (ids de usuario `going` menos el creador) |
| `modules/participation/participation.{repository,service}.ts` | `goingUserIds(planId, tx)` (o ampliar `findGoing*` si ya sirve) |
| `modules/users/users.{repository,service}.ts` | `getRecipients(userIds, tx)` → `{ id, email, displayName, timezone }[]`, sin preferencia |
| `modules/notifications/notifications.service.ts` | `notifyPlanChange(tx, { event, plan, recipientIds })` crea una notificación y un envío por destinatario (R-04, R-05) y devuelve `SendEmailJob[]`. `enqueueEmails(jobs)` registra los fallos sin lanzar. `getPlanChangeEmail(notificationId)` devuelve los datos de la plantilla en la zona del destinatario |
| `shared/mail/templates/plan-change.ts` | Plantilla de cambios y de cancelación (R-06), texto y HTML escapado |
| `worker/email.processor.ts` | `buildMail` para `plan_updated` / `plan_cancelled`; sin regla de 2 h para estos kinds |
| `worker/reconcile.ts` | Reencola `plan_updated` y `plan_cancelled` como `reminder` y `password_changed` |

**Flujo de `update` (una transacción):**
1. `requireOwned(…, tx)` (`FOR UPDATE`) y `assertOpen`.
2. Calcular los cambios. Si no hay ninguno, devolver sin escribir.
3. `plansRepository.update`; si cambió la fecha u hora, `syncParticipants` (STD-25).
4. Si cambió la fecha, la hora o la ubicación: `createChangeEvent` y `notifyPlanChange`.
5. Commit, y después `enqueueEmails`.

### 4.2 Frontend

Sin cambios de código (R-09). Solo se regenera `src/api/generated/std-18.ts` por la nota del contrato.

## 5. Datos

**`plan_change_events`:** `id`, `plan_id` (FK `plans`, CASCADE), `changed_by_user_id` (FK `users`, RESTRICT), `event_type` ENUM(`updated`, `cancelled`), `changed_fields` JSON, `before_data` JSON, `after_data` JSON y `created_at`. Índice `idx_plan_events_plan (plan_id, created_at)`.

**`notifications`:** FK nuevas `plan_id` → `plans` (SET NULL) y `plan_change_event_id` → `plan_change_events` (SET NULL). No cambian columnas.

Ejemplo de evento con cambio de hora y ubicación:
```json
{ "changedFields": ["startTime", "locationText"],
  "before": { "startTime": "19:00", "startsAtUtc": "2027-04-11T00:00:00.000Z", "timezone": "America/Bogota", "locationText": null },
  "after":  { "startTime": "20:30", "startsAtUtc": "2027-04-11T01:30:00.000Z", "timezone": "America/Bogota", "locationText": "Bar La Esquina" } }
```

## 6. API

No hay rutas nuevas. `contracts/openapi.yaml` (OpenAPI 3.1, sin `paths`) documenta los efectos de `PATCH /plans/{planId}` y `POST /plans/{planId}/cancel` y los kinds `plan_updated` y `plan_cancelled` de la bandeja de STD-18. Las respuestas siguen siendo las de STD-19.

## 7. Dependencias

Sin dependencias nuevas.

## 8. Pruebas: qué prueba verifica cada criterio

Archivo `backend/test/plan-change-notifications.test.ts`, con reloj controlado y correo simulado.

| Criterio | Pruebas |
|---|---|
| **CA-01:** solo cambios reales de fecha, hora o ubicación, y la cancelación | Cambiar la fecha, la hora o la ubicación (poner, cambiar, quitar) avisa. Varios cambios en un `PATCH` dan un solo aviso por destinatario, con las dos frases. Cambiar solo el título, la descripción o las notas, los mismos valores, o una ubicación que solo difiere en espacios, no crea evento ni aviso. Cancelar avisa. Se comprueba el evento (`changed_fields`, `before`, `after`, autor). |
| **CA-02:** destinatarios con `voy` en el momento del evento | El invitado `going` recibe el aviso. El `not_going` y el creador no. Un invitado que responde `voy` después del cambio no recibe ese aviso, pero sí el siguiente. Sin destinatarios, el evento existe y no hay notificaciones. |
| **CA-03:** notificación y correo aunque estén desactivados los correos de recordatorio | Con `emailRemindersEnabled = false` se crean la notificación y el envío. `kind`, `plan_id`, `plan_change_event_id`, `event_key`, título y cuerpo van en la zona del destinatario (p. ej. Tokio). `processEmailJob` con transporte simulado da el asunto, las líneas antes y después y "Ver plan" → `/plans/{id}`. Un envío procesado más de 2 h después igual se manda. La reconciliación reencola estos kinds. |
| Regresión | STD-16/18/19/22/25 siguen pasando; el `PATCH` de fecha u hora sigue reprogramando los recordatorios. |

Cobertura ≥ 80 %.

## 9. Orden de ejecución

1. `backend-implementer`: T-B01–T-B06.
2. Orquestador: nota del contrato de STD-18 y `gen:api` (T-I01); prueba de humo por el proxy de Vite con Mailpit (T-I02).
3. `qa-reviewer` (T-Q01).
4. Tus pruebas manuales, Done, commit y PR (T-V01, T-V02).

## 10. Ajustes tras la revisión de QA (12-12-2026)

Veredicto: **aprobado con observaciones** (1 mayor, documental, y 7 menores).

| Hallazgo | Decisión |
|---|---|
| M1 Las tres columnas JSON de `plan_change_events` son `NOT NULL` en la migración, pero anulables en `sh2do-model.json`, y R-08 decía "sin desviaciones" | Corregido: `notNull: true` en `sh2do-model.json` y R-08 enmendado (única desviación, justificada). Sin migración nueva |
| m1 El correo decía "Ubicación: ahora sin ubicación (antes, …)." al quitar la ubicación | Corregido: "Ubicación: se quitó (antes, {lugar})."; R-06 enmendado y prueba añadida |
| m2 Una prueba dejaba `enqueueSendEmail` rechazando para siempre (mock global) | Corregido: `mockRejectedValueOnce` por cada llamada de la prueba |
| m3 La reconciliación solo se probaba con `plan_updated` y envejecía todos los envíos | Corregido: la prueba cubre cambio y cancelación y solo envejece esos dos kinds |
| m4 El escapado HTML de la plantilla no tenía prueba | Corregido: prueba con título `<b>x</b>` y ubicación `A & B` |
| m7 `getPlanChangeEmail` usaba la consulta de recordatorios solo para la zona horaria | Corregido: usa `usersService.getTimezone` |
| m5 Sin prueba concurrente de responder y editar a la vez | Aceptado sin cambios: lo garantiza el `FOR UPDATE` de la fila del plan, revisado por QA |
| m6 La reconciliación solo corre al arrancar el worker | Aceptado sin cambios: ya existía desde STD-16 y estaba asumido en R-05 |
