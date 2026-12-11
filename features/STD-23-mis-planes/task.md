# STD-23 — Consultar Mis planes · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **`participation`:** `listPlanIdsByUser` en el repositorio; `goingPlanIds(userId)` e `isGoing(planId, userId)` en el servicio. | — | CA-01, CA-02 |
| - [x] **T-B02** | **`plans` — detalle:** `toPlanDto(plan, now, isCreator)`; `getVisible(userId, planId)` (creador o `going`, si no `404`) en `GET /:planId`; `create`/`update`/`cancel` con `isCreator: true` (R-05, R-08). | T-B01 | CA-02, CA-03 |
| - [x] **T-B03** | **`plans` — lista:** `listMyPlansQuerySchema`, `toMyPlanItemDto`, `plansRepository.listUpcoming` (keyset), `plansService.listMine` y ruta `GET /` (R-01–R-04). | T-B01 | CA-01, CA-03 |
| - [x] **T-B04** | **Pruebas de integración** (`test/my-plans.test.ts`) según plan §8, con reloj controlado; ajustar las pruebas existentes que comparan la respuesta `Plan` completa. Cobertura ≥ 80 %. | T-B02, T-B03 | Todos |
| - [x] **T-B05** | **Verificación:** `lint`, `typecheck` y `test:coverage` (en Docker); prueba de humo con curl. | T-B04 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-23.ts` y regenerar `std-19.ts`; tipos en `api/types.ts`; `listMyPlans`, `useMyPlans`; invalidar `['plans', 'list']` al crear, editar, cancelar y responder. | — | — |
| - [x] **T-F02** | **`PlansPage`** (`/plans`): chips con `?role=`, lista, insignias, vacíos, "Ver más", carga y error. Ruta en `router.tsx`; "Planes" en `AppLayout`. | T-F01 | CA-01 |
| - [x] **T-F03** | **Solo lectura para asistentes:** `PlanDetailPage` sin acciones del creador y con "Vas a este plan."; `EditPlanPage` → `PlanNotFound` si `!isCreator`. | T-F01 | CA-02, CA-03 |
| - [x] **T-F04** | **Pruebas** con Testing Library según plan §8, y ajuste de `router.test.tsx`. Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F02, T-F03 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: el creador ve su plan con `isCreator: true`; el invitado `going` lo ve con `isCreator: false` en la lista y en el detalle; tras revocar el enlace sigue viéndolo; con `not_going` desaparece y el detalle da `404`; filtros `created` / `attending`; plan cancelado fuera de la lista; otro usuario → `404`. *(10-12: OK. Lista del invitado con su plan (`isCreator: true`) y el del creador (`false`); `created` / `attending` filtran; orden por fecha; claves exactas; tras revocar el enlace: detalle `200`, sigue en la lista y la vista por enlace da `404`; el invitado recibe `404` en PATCH, cancel, share-link y participants; `not_going` → fuera de la lista y detalle `404`; plan cancelado fuera de la lista pero su detalle `200` para el creador; paginación `limit=1` en dos páginas; `limit=101`, `role=x` y cursor ajeno → `422`; sin sesión → `401`.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(10-12: aprobado con observaciones, 0 mayores y 9 menores: m1–m9.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-23 a **Done** o a **Returned**. *(Aprobado por el responsable el 10-12-2026; se corrigieron m8 y m9.)*
- [x] **T-V02** Commit en `feature/STD-23-mis-planes` y pull request hacia `main`.
