# STD-22 — Confirmar o rechazar asistencia · Plan de implementación

> **Spec:** STD-22 en Jira (épica STD-5), refinada el 10-12-2026 · **Backlog:** US-010
> **Depende de:** STD-19 (`plans`, `plan_participants`, `assertOpen`, `participationService.addCreator`), STD-20/21 (`share-links`, `/p/{token}`, `SharedPlanPage`), STD-6 (`requireAuth`, `requireVerifiedEmail`, `consume`).
> **Estado del plan:** aprobado el 10-12-2026.

---

## 1. Objetivo

Que un usuario con sesión y correo verificado responda `voy` o `no voy` desde el enlace de un plan, y pueda cambiar su respuesta mientras el plan siga abierto; y que el creador vea quién va y quién no en el detalle del plan.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| Responder y cambiar la respuesta desde `/p/{token}` | `Mis planes` (STD-23) |
| Ver la propia respuesta en el enlace | Recordatorios de planes y su cancelación al pasar a `no voy` (STD-25) |
| Lista de respuestas para el creador en el detalle del plan | Avisos de cambios o cancelación (STD-26) |
| Bloquear respuestas en planes cancelados o pasados | Notificar al creador cada respuesta; comentarios |
| | Responder sin enlace (p. ej. un `voy` tras revocarse el enlace): llegará con STD-23/24 si hace falta |

## 3. Decisiones del refinamiento

Copiadas en la sección "Refinamiento" de STD-22 en Jira.

| # | Decisión |
|---|---|
| R-01 | **Se responde desde el enlace:** la API recibe el token del enlace. Un enlace revocado, inexistente o mal formado → el mismo `404` "Este enlace no está disponible." de STD-21. Así se cumple "puede cambiar a `voy` mientras tenga un enlace vigente" (D-09). |
| R-02 | **Sesión y correo verificado** (RN-PRO-3): responder exige `requireAuth` (`401`) y `requireVerifiedEmail` (`403 EMAIL_NOT_VERIFIED`). Consultar la propia respuesta solo exige sesión. |
| R-03 | **Una respuesta vigente** (RN-PLA-4): `upsert` sobre `uq_plan_user (plan_id, user_id)`. Cambiarla actualiza `rsvp_status` y `responded_at`. Repetir la misma respuesta no escribe ni cambia `responded_at`. |
| R-04 | **Plan abierto** (RN-PLA-6, D-11): en una transacción se bloquea la fila del plan (`SELECT … FOR UPDATE`) y se aplica `plansService.assertOpen` → `409 PLAN_CANCELLED` / `PLAN_FINISHED`. Con el bloqueo, una respuesta no se cuela mientras el creador cancela, y dos respuestas simultáneas del mismo usuario no chocan en la clave única. |
| R-05 | **Creador (D-10):** responder `voy` no cambia nada (`200`); responder `no voy` → `409 CREATOR_CANNOT_DECLINE` ("Organizas este plan: no puedes responder que no vas. Si no vas a asistir, cancela el plan."). En el enlace ve "Organizas este plan." en lugar de los botones. |
| R-06 | **`no voy` (D-09):** se guarda como cualquier respuesta. Hoy no hay recordatorios, `Mis planes` ni avisos de planes; las features que los crean (STD-23, STD-25, STD-26) filtrarán por `going`, y STD-25 cancelará en esta misma transacción los recordatorios del participante que pase a `not_going`. |
| R-07 | **Respuestas para el creador** (RN-PLA-8): `GET /plans/{planId}/participants?response=going|not_going&cursor=&limit=`, solo el creador (`404` si no), en cualquier estado del plan. Cada elemento: `displayName` (o `null`), `response`, `respondedAt`, `isCreator`. **Nunca correos ni ids.** Paginación por cursor (constitución §6): orden por llegada (`id` ascendente), `limit` 1–100 (por defecto 50), `counts: { going, notGoing }` del plan completo. |
| R-08 | **Límite de intentos** en las rutas por token con sesión: `consume('rl:plan-rsvp:{userId}', 30, 60)` por usuario (no por IP, para no compartir cupo detrás de un proxy; QA STD-21 M5). |
| R-09 | **Sin notificaciones** al creador por cada respuesta (no lo pide la spec ni RN-PLA-7). |

## 4. Diseño

### 4.1 Backend

Dirección de dependencias entre módulos (sin ciclos): `share-links → plans, participation` y `plans → participation, users`. `participation` no importa otros módulos de dominio.

**Rutas nuevas**

| Ruta | Módulo / montaje | Middleware |
|---|---|---|
| `GET /api/v1/share-links/{token}/rsvp` | `share-links`, en `publicShareLinksRoutes` | `requireAuth` |
| `PUT /api/v1/share-links/{token}/rsvp` | idem | `requireAuth`, `requireVerifiedEmail`, `validateBody(rsvpBodySchema)` |
| `GET /api/v1/plans/{planId}/participants` | `plans.routes.ts` (tras `validatePlanId`) | `requireAuth` (ya en el router), `validateQuery` |

**Cambios por archivo**

| Archivo | Cambio |
|---|---|
| `modules/participation/participation.repository.ts` | `findByPlanAndUser(planId, userId, db?)`, `upsert(…, tx)`, `listPage(planId, { response?, cursor?, limit })`, `countByResponse(planId)` |
| `modules/participation/participation.schemas.ts` (nuevo) | `rsvpBodySchema` (`{ response: 'going' \| 'not_going' }`, estricto), `listParticipantsQuerySchema` (`response` opcional, `cursor`, `limit` con los mensajes de las otras listas) |
| `modules/participation/participation.service.ts` | `getResponse(planId, userId)`; `respond(plan, userId, response, now, tx)`: aplica R-03 y R-05 (`plan.createdByUserId`); `listPage(…)` |
| `modules/plans/plans.repository.ts` + `plans.service.ts` | `plansService.lockById(planId, tx)` (`FOR UPDATE`, entidad o `null`); `plansService.listParticipants(userId, planId, query)`: `requireOwned` → `participationService.listPage` → nombres con `usersService.getDisplayNames(ids)` |
| `modules/users/users.service.ts` (+ repositorio) | `getDisplayNames(userIds)` → `Map<id, displayName \| null>` |
| `modules/share-links/share-links.service.ts` | `resolvePlanId(token)` reutilizado por `getSharedPlan`, `getMyRsvp(token, userId)` y `respond(token, userId, response)` (transacción: `lockById` → `assertOpen` → `participationService.respond`) |
| `modules/share-links/share-links.controller.ts` / `routes.ts` | `getMyRsvp`, `putMyRsvp` con el límite de R-08 |
| `shared/http/problem.ts` | Error `CREATOR_CANNOT_DECLINE` (409, "No puedes declinar") |

**Orden de comprobación en `PUT`:** `401` → `403` → `422` (body) → `429` → `404` (token) → transacción: `409` (plan cerrado) → `409` (creador `no voy`) → `200 MyRsvp`.

`MyRsvp` = `{ response: 'going' | 'not_going' | null, respondedAt: string | null, isCreator: boolean }`. `GET …/rsvp` funciona con el plan en cualquier estado (R-08 de la spec: se muestra sin botones).

### 4.2 Frontend

| Archivo | Contenido |
|---|---|
| `package.json` (`gen:api`) | Genera `src/api/generated/std-22.ts`; tipos `MyRsvp`, `RsvpResponse`, `ParticipantsPage` en `api/types.ts` |
| `features/plans/plansApi.ts`, `usePlans.ts` | `getMyRsvp`, `putMyRsvp`, `listParticipants`; `useMyRsvp(token)` (solo con sesión), `useRespond(token)` (actualiza `['my-rsvp', token]`; ante `409` invalida también `['shared-plan', token, …]`), `useParticipants(planId, response)` con `useInfiniteQuery` |
| `features/plans/RsvpSection.tsx` (nuevo) | En `SharedPlanPage`, para sesión verificada (sustituye el "nada" de STD-21 R-06). Creador: "Organizas este plan.". Plan activo: grupo de dos botones "Voy" / "No voy" con `aria-pressed` y la respuesta actual marcada; al guardar, "Respuesta guardada: Voy." en `role="status"`. Con `no voy`: "No irás. Puedes cambiar a «Voy» mientras el enlace siga vigente y antes de la hora del plan.". Plan cerrado: "Tu respuesta: Voy/No voy" o "No respondiste.", sin botones. Errores (`409`, `403`, `429`) en `Alert` |
| `features/plans/SharedPlanPage.tsx` | Usa `RsvpSection`; sin sesión y sin verificar se mantienen los avisos de STD-21 |
| `features/plans/AttendeesSection.tsx` (nuevo) | En `PlanDetailPage`, debajo de "Compartir": encabezado "Respuestas", resumen "N van · M no van", listas "Van" y "No van" (nombre o "Sin nombre", "organizas" para el creador, fecha de respuesta en la zona del perfil), "Ver más" si hay `nextCursor`. Vacía: "Nadie ha respondido que no va." |
| `features/plans/PlanDetailPage.tsx` | Incluye `AttendeesSection` |

**Accesibilidad:** botones nativos con `aria-pressed` dentro de un `role="group"` con etiqueta "Tu respuesta", foco visible, mensajes con `role="status"` / `role="alert"`, listas semánticas (`ul`), texto además del color, 360 px.

## 5. Datos

Sin cambios de esquema ni de `sh2do-model.json`: `plan_participants` (STD-19) ya tiene `rsvp_status`, `responded_at` y la única `uq_plan_user`.

## 6. API

Contrato completo en `contracts/openapi.yaml`.

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `GET /share-links/{token}/rsvp` | Mi respuesta en el plan del enlace | `200` `MyRsvp` | 401, 404, 429 |
| `PUT /share-links/{token}/rsvp` | Responder o cambiar la respuesta | `200` `MyRsvp` | 400, 401, 403, 404, 409, 422, 429 |
| `GET /plans/{planId}/participants` | Respuestas del plan (solo el creador) | `200` `ParticipantsPage` | 401, 404, 422 |

## 7. Dependencias

Ninguna nueva.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend | Frontend |
|---|---|---|
| CA-01 Solo con sesión y correo verificado | `PUT` sin sesión → `401`; sin verificar → `403` sin fila creada; enlace revocado / inexistente → `404` | Sin verificar: aviso y sin botones; sin sesión: invitación de STD-21 |
| CA-02 `voy` o `no voy`, con una respuesta vigente | `PUT going` crea la fila; `PUT not_going` la reemplaza (una sola fila, `responded_at` nuevo); repetir no cambia `responded_at`; body inválido → `422`; `GET` devuelve la vigente | Pulsar "Voy" marca `aria-pressed` y anuncia "Respuesta guardada: Voy."; cambiar a "No voy" |
| CA-03 Se puede cambiar antes de la hora del plan | Cancelado → `409 PLAN_CANCELLED`; pasado (reloj adelantado) → `409 PLAN_FINISHED`, sin cambios en la fila; `PUT` concurrente con la cancelación no deja respuesta en un plan cancelado (bloqueo) | Plan cerrado: respuesta en texto y sin botones; un `409` muestra el mensaje |
| CA-04 `no voy` según D-09 | `not_going` se guarda y se puede volver a `going` con enlace vigente; con el enlace revocado ya no (`404`); el creador no puede `not_going` (`409 CREATOR_CANNOT_DECLINE`), `going` → `200` sin cambios | Texto de `no voy`; el creador ve "Organizas este plan." |
| CA-05 El creador consulta las respuestas | `GET participants`: claves exactas sin correos ni ids, filtro por `response`, `counts`, paginación (`nextCursor`, `limit` > 100 → `422`, cursor inválido → `422`), ajeno → `404`, sin sesión → `401`, plan cerrado → `200` | `AttendeesSection`: resumen, listas "Van" / "No van", "Sin nombre", "organizas", "Ver más" |
| Seguridad (R-08) | 31.ª petición del mismo usuario en un minuto → `429` | — |

Cobertura ≥ 80 % en los dos workspaces.

## 9. Orden de ejecución

1. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
2. **Fase 2:** prueba de humo por el proxy de Vite.
3. **Fase 3:** `qa-reviewer`.
4. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-22 pasa a **Done** y se abre la pull request hacia `main`.

## 10. Ajustes tras la revisión de QA (10-12-2026)

Veredicto: **aprobado con observaciones** (0 mayores y 5 menores).

| Hallazgo | Decisión |
|---|---|
| m1 El texto de D-09 solo aparecía justo después de guardar y no se anunciaba | Corregido: se muestra siempre que la respuesta vigente es `no voy` (también al volver a la página) y es la descripción accesible del botón "No voy". Prueba nueva en `RsvpSection.test.tsx` |
| m4 Los botones "Voy" / "No voy" y "Ver más" se deshabilitaban al pulsarlos y podían perder el foco | Corregido: `aria-disabled` en lugar de `disabled`, ignorando clics mientras hay una petición en curso; `Button` estiliza `aria-disabled` igual que `disabled`. La prueba comprueba que el botón conserva el foco |
| m2 La prueba de concurrencia usa una espera fija de 300 ms (posible falso verde con el contenedor cargado) | Aceptado sin cambios por el responsable |
| m3 La prueba "sin verificar" no comprueba la ausencia de botones | Aceptado sin cambios por el responsable |
| m5 `nextCursor` es el id de `plan_participants` | Aceptado: convención del proyecto (tags, notifications, tasks); el contrato lo declara opaco |
