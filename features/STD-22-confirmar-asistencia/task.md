# STD-22 — Confirmar o rechazar asistencia · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Error** `CREATOR_CANNOT_DECLINE` (409) en `shared/http/problem.ts`. | — | CA-04 |
| - [x] **T-B02** | **`participation`:** `participation.schemas.ts` (body y query), repositorio (`findByPlanAndUser`, `upsert`, `listPage`, `countByResponse`) y servicio (`getResponse`, `respond` con R-03 y R-05, `listPage`). | T-B01 | CA-02, CA-04 |
| - [x] **T-B03** | **`users`:** `usersService.getDisplayNames(userIds)`. | — | CA-05 |
| - [x] **T-B04** | **`plans`:** `lockById(planId, tx)` (`FOR UPDATE`) y `listParticipants(userId, planId, query)`; ruta `GET /:planId/participants` con validación de query. | T-B02, T-B03 | CA-05 |
| - [x] **T-B05** | **`share-links`:** `resolvePlanId`, `getMyRsvp`, `respond` (transacción con bloqueo y `assertOpen`); rutas `GET`/`PUT /:token/rsvp` con `requireAuth`, `requireVerifiedEmail` (solo `PUT`) y límite por usuario (R-08). | T-B02, T-B04 | CA-01–CA-04 |
| - [x] **T-B06** | **Pruebas de integración** (`test/rsvp.test.ts`, `test/participants.test.ts`) según plan §8, incluida la concurrencia con la cancelación, con reloj controlado. Cobertura ≥ 80 %. | T-B05 | Todos |
| - [x] **T-B07** | **Verificación:** `lint`, `typecheck` y `test:coverage` (en Docker); prueba de humo con curl. | T-B06 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-22.ts`; tipos en `api/types.ts`; `getMyRsvp`, `putMyRsvp`, `listParticipants`; `useMyRsvp`, `useRespond`, `useParticipants`. | — | — |
| - [x] **T-F02** | **`RsvpSection`** en `SharedPlanPage` (creador, activo, cerrado, errores). | T-F01 | CA-01–CA-04 |
| - [x] **T-F03** | **`AttendeesSection`** en `PlanDetailPage` (resumen, listas, "Ver más"). | T-F01 | CA-05 |
| - [x] **T-F04** | **Pruebas** con Testing Library según plan §8. Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F02, T-F03 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: invitado verificado responde `voy`, cambia a `no voy` y vuelve; sin verificar → `403`; creador `no voy` → `409`; plan cancelado → `409`; creador lista respuestas sin correos; ajeno → `404`. *(10-12: OK por el proxy de Vite: invitado `going` → repetir no cambia `respondedAt` → `not_going` → `going`; sin verificar 403, sin sesión 401, body inválido 422, token inexistente 404; creador `isCreator: true` y `not_going` → 409 CREATOR_CANNOT_DECLINE; lista del creador con nombres, sin correos ni ids, `counts` correctos, filtro y `limit=101` → 422; invitado lista → 404; plan cancelado → 409 PLAN_CANCELLED y `GET` sigue mostrando la respuesta.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(10-12: aprobado con observaciones, 0 mayores y 5 menores: m1–m5.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-22 a **Done** o a **Returned**. *(Aprobado por el responsable el 10-12-2026; se corrigieron m1 y m4.)*
- [x] **T-V02** Commit en `feature/STD-22-confirmar-asistencia` y pull request hacia `main`.
