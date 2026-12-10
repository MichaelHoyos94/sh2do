# STD-21 — Ver un plan desde el enlace sin cuenta · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **`optionalAuth`** en `modules/auth/optional-auth.middleware.ts` (R-08). | — | R-08 |
| - [x] **T-B02** | **`plans`:** `toSharedPlanDto(plan, now, withDetails)` (lista blanca R-02/R-03) y `plansService.getSharedView(planId, { withDetails })`. | — | CA-01, CA-03 |
| - [x] **T-B03** | **`share-links`:** `shareTokenSchema`, `findActiveByHash`, `shareLinksService.getSharedPlan(token, viewerId?)` (R-05). | T-B02 | CA-01, CA-04 |
| - [x] **T-B04** | **Controller y routes:** `publicShareLinksRoutes` `GET /:token` con `optionalAuth`, límite de intentos (R-09) y `Cache-Control: no-store` (R-11); montar en `app.ts` en `/api/v1/share-links`. | T-B01, T-B03 | R-09, R-11 |
| - [x] **T-B05** | **Logs:** enmascarar el token en el serializador de `pino-http` (R-10), con prueba unitaria. | — | R-10 |
| - [x] **T-B06** | **Pruebas de integración** (`test/shared-plan.test.ts`) según plan §8, con reloj controlado. Cobertura ≥ 80 %. | T-B04 | Todos |
| - [x] **T-B07** | **Verificación:** `lint`, `typecheck` y `test:coverage` (en Docker); prueba de humo con curl. | T-B06 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-21.ts`; `SharedPlan` en `api/types.ts`; `getSharedPlan` y `useSharedPlan` (espera a la sesión, clave con el estado de sesión). | — | — |
| - [x] **T-F02** | **`SharedPlanPage`** y **`SharedPlanUnavailable`**: datos según R-02/R-03, zona horaria R-07, invitación R-06, estados de carga y error. | T-F01 | CA-01, CA-02, CA-04 |
| - [x] **T-F03** | **Router:** `/p/:token` pública, fuera de las guardas; ajustar `router.test.tsx`. | T-F02 | R-01 |
| - [x] **T-F04** | **Pruebas** con Testing Library según plan §8. Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F02, T-F03 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: enlace vigente sin sesión (solo básicos) y con sesión (con detalles), revocado/inexistente/mal formado → `404`, `Cache-Control: no-store`, token ausente en los logs del `api`. *(09-12: OK por el proxy de Vite: sin sesión 200 con las 8 claves, `details: null` y `no-store`; con sesión, descripción y notas; Bearer inválido 401; mal formado, inexistente y revocado → mismo 404; cancelado → `state: cancelled`; 0 apariciones del token en los logs del `api`.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(09-12: aprobado con observaciones, 0 mayores y 6 menores: M1–M6.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-21 a **Done** o a **Returned**. *(Aprobado por el responsable el 09-12-2026; se corrigieron M1 a M4.)*
- [x] **T-V02** Commit en `feature/STD-21-ver-plan-enlace` y pull request hacia `main`.
