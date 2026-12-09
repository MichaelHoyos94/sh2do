# STD-20 — Compartir un plan mediante enlace · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Prisma:** modelo `PlanShareLink` (`plan_share_links`) según plan §5, relación inversa en `Plan`. Migración `add_plan_share_links`. | — | — |
| - [x] **T-B02** | **Error** `SHARE_LINK_EXISTS` (409) en `shared/http/problem.ts`. | — | CA-01 |
| - [x] **T-B03** | **`plans`:** `plansService.requireOwned(userId, planId, tx?)` con bloqueo `FOR UPDATE` cuando hay `tx` (repositorio de `plans`); `findOwnedOrThrow` lo reutiliza. | — | R-03, R-06 |
| - [x] **T-B04** | **`share-links.repository.ts`:** `findActive(planId, tx?)` y `create(tx, …)`. | T-B01 | — |
| - [x] **T-B05** | **`share-links.service.ts`:** `getStatus` y `create` (transacción, `assertOpen`, un vigente, `generateToken`/`hashToken`, URL con `env.APP_URL`). | T-B02–T-B04 | CA-01, CA-02 |
| - [x] **T-B06** | **Controller y routes:** `GET /` y `POST /` con `mergeParams`, montados en `plans.routes.ts` bajo `/:planId/share-link` tras `validatePlanId`. | T-B05 | R-06 |
| - [x] **T-B07** | **Pruebas de integración** (`test/share-links.test.ts`) según plan §8, incluida la concurrencia, con reloj controlado. Cobertura ≥ 80 %. | T-B06 | Todos |
| - [x] **T-B08** | **Verificación:** `lint`, `typecheck` y `test:coverage`; migración aplicada con `scripts/up.ps1`; prueba de humo con curl. | T-B07 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-20.ts`; tipos en `api/types.ts`; `getShareLink`/`createShareLink` en `plansApi.ts`; `useShareLink` y `useCreateShareLink` en `usePlans.ts`. | — | — |
| - [x] **T-F02** | **`ShareLinkSection.tsx`:** estados de plan §4.2, campo de solo lectura, "Copiar enlace" con aviso `role="status"` y fallo de copia. | T-F01 | CA-01 |
| - [x] **T-F03** | **`PlanDetailPage`:** incluir la sección. | T-F02 | CA-01 |
| - [x] **T-F04** | **Pruebas** con Testing Library según plan §8 (clipboard simulado). Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F02, T-F03 | CA-01, R-07 |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: generar enlace (URL con token de 43 caracteres), segundo intento → `409`, `GET` sin token, plan ajeno → `404`, plan cancelado → `409`; token guardado solo como hash. *(08-12: OK por el proxy de Vite: GET null → POST 201 con token de 43 caracteres → segundo POST 409 SHARE_LINK_EXISTS; GET sin token; ajeno 404; sin sesión 401; id no numérico 404; cancelado 409 PLAN_CANCELLED; en la BD una fila con sha256(token) y sin el token en claro. Hubo que reiniciar el worker, caído al regenerar Prisma.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(08-12: aprobado con observaciones, 1 mayor (M-1) y 5 menores (m-1 a m-5).)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-20 a **Done** o a **Returned**. *(Aprobado por el responsable el 08-12-2026; se corrigieron M-1, m-1, m-2 y m-3.)*
- [x] **T-V02** Commit en `feature/STD-20-compartir-plan-enlace` y pull request hacia `main`.
