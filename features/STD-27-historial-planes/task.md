# STD-27 — Consultar el historial de planes · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | `listPlanHistoryQuerySchema`, `toPlanHistoryItemDto`, `plansRepository.listHistory` (filtro de R-01, keyset descendente de R-03). | — | CA-01 |
| - [x] **T-B02** | `plansService.listHistory` (ids `going`, validación del cursor), controlador y ruta `GET /plans/history` antes de `/:planId`. | T-B01 | CA-01 |
| - [x] **T-B03** | **Pruebas** (`test/plan-history.test.ts`) según plan §8, con reloj controlado; sin regresiones. **Verificación:** `lint`, `typecheck` y `test:coverage` en Docker. | T-B02 | CA-01, CA-02 |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-27.ts`; tipos; `listPlanHistory` y `usePlanHistory` (clave `['plans', 'list', 'history']`). | — | CA-01 |
| - [x] **T-F02** | `PlanHistoryPage` en `/plans/history` y enlace "Historial" en `PlansPage` (R-06). | T-F01 | CA-01 |
| - [x] **T-F03** | **Pruebas** con Testing Library según plan §8. Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F02 | CA-01 |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: creador con un plan activo, uno cancelado y uno pasado; invitado `going` en los tres y otro `no voy`. El historial del creador y del `going` tiene el cancelado y el pasado, con su estado; el activo solo está en `Mis planes`. El `no voy` y un ajeno no los ven. Dos páginas con `limit=1`. Responder a un plan pasado → `409`. *(12-12: OK por el proxy de Vite. Historial del creador y del `going`: cancelado (fecha futura) y pasado, con `state` e `isCreator`; el activo solo en `Mis planes`. `no voy` y ajeno: 0. `limit=1`: dos páginas y `nextCursor` null. Cursor ajeno, `limit=0` y `role` → `422`; sin sesión → `401`. Detalle del pasado con el enlace revocado → `200` `finished`. Responder tras la hora → `409 PLAN_FINISHED`; a un cancelado → `409 PLAN_CANCELLED`. El plan "pasado" se movió al pasado en la BD, porque la API no admite fechas pasadas.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(12-12: aprobado con observaciones, 0 mayores y 7 menores: m1–m7.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-27 a **Done** o a **Returned**. *(Aprobado por el responsable el 12-12-2026; se corrigieron m1, m4 y m7.)*
- [x] **T-V02** Commit en `feature/STD-27-historial-planes` y pull request hacia `main`.
