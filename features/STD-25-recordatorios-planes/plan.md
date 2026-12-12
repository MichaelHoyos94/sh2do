# STD-25 — Programar recordatorios propios para planes · Plan de implementación

> **Spec:** STD-25 en Jira (épica STD-4), refinada el 11-12-2026 · **Backlog:** US-011
> **Depende de:** STD-15 (`reminders`: slots, `reminderInstant`, `syncOccurrence`, página de recordatorios), STD-16 (despachador, notificación, correo, revalidación), STD-17 (preferencia de correos), STD-19/22/23 (planes, participaciones, detalle para asistentes).
> **Estado del plan:** aprobado el 11-12-2026.

---

## 1. Objetivo

Que cada participante `voy` de un plan, creador incluido, configure hasta 3 recordatorios propios del plan y los reciba como notificación interna y, si los tiene activos, por correo. Se reprograman si cambia la hora del plan y se anulan si el participante pasa a `no voy` o el plan se cancela o termina.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| `GET` / `PUT /plans/{planId}/reminders` (mis recordatorios del plan) | Avisos de cambios o cancelación del plan a los participantes (STD-26) |
| Reprogramar al cambiar la fecha u hora del plan | Recordatorios por defecto al responder `voy` |
| Quitar al pasar a `no voy`; anular al cancelar el plan | Ver o gestionar los recordatorios de otros participantes |
| Envío por el despachador de STD-16 (notificación y correo "Ver plan") | Cambios en la bandeja de notificaciones (STD-18) |
| Sección "Mis recordatorios" en el detalle y página `/plans/{id}/reminders` | |

## 3. Decisiones del refinamiento

Copiadas en la sección "Refinamiento" de STD-25 en Jira.

| # | Decisión |
|---|---|
| R-01 | **Quién:** el usuario de la sesión con una participación `going` en el plan (el creador la tiene siempre, D-10). Sin ella (ajeno, inexistente o `not_going`) → `404 "Este plan no existe."`, igual que el detalle (STD-23 R-05). Basta con sesión: `going` ya exige correo verificado. |
| R-02 | **API:** `GET` y `PUT /plans/{planId}/reminders`, subrecurso del plan, con el mismo formato que STD-15: `PUT { reminders: [{ minutesBefore }] }` (conjunto completo, `[]` los quita todos) → `200 { items: [{ minutesBefore, remindAt }] }` de menor a mayor anticipación. El mismo conjunto → `200` sin escribir. No cambia `updatedAt` del plan. |
| R-03 | **Validación como STD-15 (D-07):** de 0 a 43 200 minutos, máximo 3, sin repetir. Mensajes iguales salvo "Máximo 3 recordatorios por plan.". El esquema Zod de STD-15 pasa a ser una fábrica (`remindersBodySchema('pendiente' \| 'plan')`) para no duplicarlo; el mensaje de los pendientes no cambia. |
| R-04 | **Instante:** `reminderInstant(plan.startsAtUtc, plan.timezone, minutesBefore)` (STD-15 R-06: días de calendario en la zona del plan). Un instante ya pasado se guarda pero no se programa ("Ya pasó"). |
| R-05 | **Independientes (RN-REM-1):** la configuración cuelga de la participación (`reminder_settings.plan_participant_id`), con los mismos **slots estables** 1..3 de STD-15 R-10. Un participante solo ve y cambia los suyos. |
| R-06 | **Solo con el plan activo:** `PUT` sobre un plan cancelado o pasado → `409 PLAN_CANCELLED` / `PLAN_FINISHED` (`assertOpen`), también con `[]`. `GET` funciona en cualquier estado. |
| R-07 | **Concurrencia:** `PUT` abre una transacción con `plansService.lockById(planId, tx)` (`FOR UPDATE`, primera lectura), como responder (STD-22 R-04). Editar y cancelar el plan pasan a bloquear la misma fila (`requireOwned(…, tx)`), así que configurar, responder, editar y cancelar se serializan. |
| R-08 | **Recalcular (RN-REM-2):** `PATCH /plans/{id}` que cambia la fecha o la hora reprograma, **en la misma transacción**, los avisos de **todas** las participaciones `going` (algoritmo `sync` de STD-15 R-09: borrar `pending`, insertar los futuros con `skipDuplicates`). `dedupe_key = plan-reminder:{settingId}:{participantId}:{epochSegundos}`. |
| R-09 | **Pasar a `no voy` (D-09):** en la transacción de la respuesta (STD-22), los slots del participante pasan a `enabled = 0` y se borran sus `pending`. Si vuelve a `voy`, no tiene recordatorios y los configura de nuevo. |
| R-10 | **Cancelar el plan:** en la misma transacción se borran los `pending` de todas sus participaciones (la configuración se conserva; el plan ya no admite cambios). |
| R-11 | **Plan que empieza o termina:** no hay evento; desde su hora de inicio `PUT` responde `409` y nada nuevo se programa. Como la anticipación es ≥ 0, ningún aviso cae después del inicio; uno "a la hora exacta" se envía al empezar. El despachador descarta lo atrasado más de 2 h (D-12). |
| R-12 | **Envío (STD-16 R-03 a R-08):** `findDue` incluye las filas de participantes. Al revalidar dentro de la transacción se **cancela** si: el plan está cancelado, la participación ya no es `going` o no existe, el slot está desactivado, `fire_at_utc` ya no coincide con el instante actual, o hay más de 2 h de retraso. Si sigue vigente: notificación `kind = reminder` con `plan_id`, `scheduled_reminder_id`, `title` = título del plan, `body` = "Empieza el {fecha} a las {hora}." en la zona actual del usuario, `metadata = { planId, minutesBefore, startsAtUtc, fireAtUtc }` y `event_key` = `dedupe_key`; correo `reminder` si la preferencia está activa. |
| R-13 | **Correo:** la plantilla `reminder` admite los dos destinos. Plan: asunto "Recordatorio: {título}"; "Te recordamos el plan «{título}», que empieza el {fecha} a las {hora}."; enlace "Ver plan" a `{APP_URL}/plans/{planId}`. El de los pendientes no cambia. |
| R-14 | **Esquema:** las columnas `plan_participant_id` ya existen (STD-15/16) sin relación; se añaden las FK del modelo (`reminder_settings` y `scheduled_reminders` → `plan_participants`, `CASCADE`) y el índice único `uq_reminder_settings_participant_slot (plan_participant_id, slot)`, mismo criterio que `uq_reminder_settings_task_slot` (STD-15 R-11). Se actualiza `sh2do-model.json`. |

## 4. Diseño

### 4.1 Backend

Dirección de dependencias, sin ciclos: `plans → participation, users, reminders`; `share-links → plans, participation, reminders`; `notifications → reminders, tasks, plans, participation, users`. `reminders` y `participation` no importan módulos de dominio: reciben los datos como parámetros.

**Rutas nuevas** (en `plans.routes.ts`, tras `validatePlanId`; `requireAuth` ya está en el router)

| Ruta | Middleware |
|---|---|
| `GET /api/v1/plans/{planId}/reminders` | — |
| `PUT /api/v1/plans/{planId}/reminders` | `validateBody(remindersBodySchema('plan'))` |

**Cambios por archivo**

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` + migración | Relaciones `ReminderSetting.planParticipant` y `ScheduledReminder.planParticipant` (FK `CASCADE`), `@@unique([planParticipantId, slot], map: "uq_reminder_settings_participant_slot")`; se quitan los comentarios "sin relación hasta STD-25" |
| `docs/sh2do-model.json` | Índice único nuevo y comentario de `reminder_settings` actualizado |
| `modules/reminders/reminders.schemas.ts` | `remindersBodySchema(noun)`; `ReminderTarget` genérico (`{ startsAtUtc, timezone }`) para planes |
| `modules/reminders/reminders.repository.ts` | Variantes por participante: `findByParticipant`, `upsertSlots` con destino `taskId` o `planParticipantId`, `disableByParticipant`, `deletePendingByParticipants(ids)`, `createScheduled` con `planParticipantId`; `findDue` sin el filtro `taskOccurrenceId != null` |
| `modules/reminders/reminders.service.ts` | `listForParticipant`, `replaceForParticipant`, `syncParticipants(tx, participantIds, target)`, `removeForParticipant` (R-09), `clearForParticipants` (R-10), `planStaleReason` (R-12). Se reutiliza la lógica de STD-15 (slots, comparación de conjuntos, `sync`) sin duplicarla |
| `modules/participation/participation.service.ts` (+ repositorio) | `findGoing(planId, userId, db?)` → `{ id } \| null`; `goingParticipantIds(planId, db)`; `findById(id, db)`; `respond` devuelve también el id de la participación y si cambió a `not_going` |
| `modules/plans/plans.service.ts` / `controller` / `routes` | `getMyReminders`, `setMyReminders` (transacción R-07, `assertOpen`, `replaceForParticipant`); `update` y `cancel` en transacción con `requireOwned(…, tx)` y, respectivamente, `syncParticipants` (si cambió la fecha o la hora) y `clearForParticipants`; `getReminderTarget(planId, db)` interno para el despachador (`{ planId, title, status, startsAtUtc, timezone }`); `plansRepository.update`/`cancel` aceptan `tx` |
| `modules/share-links/share-links.service.ts` | En `respond`, si la respuesta pasó a `not_going`: `remindersService.removeForParticipant(tx, participantId)` |
| `modules/notifications/notifications.service.ts` | `deliverReminder` distingue el destino (ocurrencia o participante) y aplica R-12; `getReminderEmail` devuelve `{ target: 'task', taskId } \| { target: 'plan', planId }` con los datos comunes |
| `worker/email.processor.ts`, `shared/mail/templates/reminder.ts` | URL y textos según el destino (R-13) |

**Orden de comprobación en `PUT`:** `401` → `404` (id no válido) → `422` (body) → transacción: `404` (sin participación `going`) → `409` (plan cerrado) → `200`.

### 4.2 Frontend

| Archivo | Contenido |
|---|---|
| `package.json` (`gen:api`) | Genera `src/api/generated/std-25.ts`; tipos `PlanReminders` y `SetPlanRemindersRequest` en `api/types.ts` |
| `features/reminders/remindersApi.ts`, `useReminders.ts` | `getPlanReminders`, `setPlanReminders`; `usePlanReminders(planId)` con clave `['plans', planId, 'reminders']`, `useSetPlanReminders(planId)` |
| `features/reminders/RemindersForm.tsx` (extraído) | El formulario de `TaskRemindersPage` (filas, predefinidas y personalizada, máximo 3, errores `422` por fila) pasa a un componente común que recibe la mutación y la ruta de vuelta. `TaskRemindersPage` lo usa sin cambiar su comportamiento ni sus pruebas |
| `features/reminders/ReminderList.tsx` (extraído) | La lista de `TaskRemindersSection` ("15 minutos antes · 5 dic 2026, 09:45" o "Ya pasó"), común a las dos secciones |
| `features/plans/PlanRemindersSection.tsx` (nuevo) | En `PlanDetailPage`, para creador y asistentes: encabezado "Mis recordatorios", lista o "Sin recordatorios", enlace "Configurar recordatorios" si el plan está activo; con el plan cancelado o finalizado: "El plan está cancelado: no se enviarán sus recordatorios." / "El plan ya empezó: no se enviarán más recordatorios." |
| `features/plans/PlanRemindersPage.tsx` (nuevo) | Ruta `/plans/:planId/reminders`: título "Recordatorios de {título}", `RemindersForm`; al guardar vuelve al detalle. Plan cerrado: el aviso de la sección en lugar del formulario. `404` → `PlanNotFound`. El `409` se muestra como alerta |
| `app/router.tsx` | Ruta `/plans/:planId/reminders` |
| `features/plans/usePlans.ts` | Editar el plan invalida `['plans', id, 'reminders']` (cambian los instantes) |

**Accesibilidad:** la de STD-15 (etiquetas, `select` nativos, errores por fila con `aria-describedby`, `role="status"` / `role="alert"`), 360 px.

## 5. Datos

Migración `add_plan_participant_reminder_fks`: dos FK (`CASCADE`) y un índice único. No hay datos que migrar: hoy ninguna fila tiene `plan_participant_id`. `sh2do-model.json` añade `uq_reminder_settings_participant_slot` (desviación justificada en R-14, como la de STD-15).

## 6. API

Contrato completo en `contracts/openapi.yaml`.

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `GET /plans/{planId}/reminders` | Mis recordatorios del plan | `200` `PlanReminders` | 401, 404 |
| `PUT /plans/{planId}/reminders` | Fijar mis recordatorios del plan | `200` `PlanReminders` | 400, 401, 404, 409, 422 |

## 7. Dependencias

Ninguna nueva.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend (`test/plan-reminders.test.ts`, con reloj controlado) | Frontend |
|---|---|---|
| CA-01 Hasta 3 por participante `voy`, creador incluido | Creador y asistente `going` fijan 3 → `200` con `remindAt` correctos (incluido "1 día antes" con cambio de horario); 4 → `422` "Máximo 3 recordatorios por plan."; repetidos / fuera de rango → `422`; mismo conjunto sin escribir; instante pasado se guarda sin fila `pending`; ajeno, `not_going` e id no numérico → `404`; sin sesión → `401`; plan cancelado / pasado → `409` | `PlanRemindersSection`: lista, "Ya pasó", "Sin recordatorios", enlace solo con el plan activo; `PlanRemindersPage`: guardar y volver, máximo 3, `422` por fila, `409` como alerta, plan cerrado sin formulario, `404` |
| CA-02 Independientes entre usuarios | A y B configuran distinto; cada `GET` devuelve solo lo suyo; el `PUT` de A no cambia las filas de B | — |
| CA-03 Se recalculan si cambia la fecha u hora | `PATCH` de la hora → `fire_at_utc` nuevos para A y B en la misma transacción; cambiar solo el título no toca nada; el aviso viejo no se envía (revalidación "fire time changed") | Editar el plan invalida los recordatorios |
| CA-04 Se cancelan con `no voy`, plan cancelado o finalizado | `PUT rsvp not_going` → slots desactivados y sin `pending`; volver a `going` → `GET` vacío; cancelar → sin `pending` de nadie; el despachador cancela una fila de un plan cancelado, de un participante `not_going` o con más de 2 h de retraso | Textos de plan cancelado / empezado |
| Envío (R-12, R-13) | Despachador: crea la notificación con `plan_id`, título y cuerpo en la zona del usuario y el correo con "Ver plan" y `/plans/{id}`; sin correo si la preferencia está desactivada; sin duplicados (`event_key`); los recordatorios de pendientes siguen igual | — |

Cobertura ≥ 80 % en los dos workspaces. Las pruebas existentes de STD-15, STD-16, STD-19 y STD-22 deben seguir pasando.

## 9. Orden de ejecución

1. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
2. **Fase 2:** prueba de humo por el proxy de Vite (con el despachador del worker y Mailpit).
3. **Fase 3:** `qa-reviewer`.
4. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-25 pasa a **Done** y se abre la pull request hacia `main`.

## 10. Ajustes tras la revisión de QA (11-12-2026)

Veredicto: **aprobado con observaciones** (0 mayores y 7 menores).

| Hallazgo | Decisión |
|---|---|
| m1 Un aviso procesado tarde (p. ej. tras una caída del worker) después del inicio del plan, pero con menos de 2 h de retraso, se enviaba; `product.md` RN-REM-3 no emite recordatorios de planes finalizados | Corregido: la revalidación cancela con `plan started` si el plan ya empezó y la anticipación es mayor que 0. El de "a la hora exacta" se sigue enviando (es justo el inicio). Prueba nueva en `plan-reminders.test.ts`. Ajusta R-11 |
| m2 Comentario obsoleto en `Notification.planId` | Corregido: STD-25 ya escribe `plan_id`; la FK del modelo (SET NULL) queda para STD-26 junto con `plan_change_event_id` |
| m5 `reminders.service.ts` importaba el cliente Prisma como valor por defecto | Corregido: `db` opcional; el repositorio aplica su valor por defecto (constitución §4.2) |
| m7 Tras un `409` al guardar se perdía el foco; el aviso de plan cerrado usaba estilo de error en una carga normal | Corregido: tras el `409` el aviso es `role="alert"` y recibe el foco; en una carga normal es un aviso informativo sin rol de alerta. Pruebas actualizadas en `PlanRemindersPage.test.tsx` |
| m3 `RemindersForm` tipado con los tipos de pendientes; clave de caché escrita a mano | Aceptado sin cambios por el responsable |
| m4 Falta la prueba de frontend de que editar el plan vuelve a pedir los recordatorios | Aceptado sin cambios (cubierto en el backend) |
| m6 Sin prueba del orden 404 (participación) antes que 409 | Aceptado sin cambios por el responsable |
